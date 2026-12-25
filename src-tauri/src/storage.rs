//! JSON files with a schema version, replaced safely on every save.

use std::{
    fs,
    io::{BufWriter, ErrorKind, Write},
    marker::PhantomData,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{de::DeserializeOwned, Serialize};
use serde_json::{json, Value};

use crate::error::{AppError, Result};

/// Brings data from one schema version to the next.
///
/// A new optional field needs none: give it a serde default, and older builds of
/// UOP keep what they do not know. Changing or moving a field does need one.
pub type Migration = fn(Value) -> Value;

pub struct JsonFile<T> {
    path: PathBuf,
    /// The first one leads from version 1 to 2, and so on.
    migrations: &'static [Migration],
    _data: PhantomData<fn() -> T>,
}

impl<T: Serialize + DeserializeOwned + Default> JsonFile<T> {
    pub fn new(path: PathBuf) -> Self {
        Self::with_migrations(path, &[])
    }

    pub fn with_migrations(path: PathBuf, migrations: &'static [Migration]) -> Self {
        Self {
            path,
            migrations,
            _data: PhantomData,
        }
    }

    /// A missing file is an empty one. A malformed file is an error, so that
    /// a later save cannot replace data that might still be recovered.
    pub fn load(&self) -> Result<T> {
        Ok(self.read()?.map(|(data, _)| data).unwrap_or_default())
    }

    fn version(&self) -> u64 {
        1 + self.migrations.len() as u64
    }

    /// The data with its JSON in the current version, or `None` without a file.
    fn read(&self) -> Result<Option<(T, Saved)>> {
        let text = match fs::read_to_string(&self.path) {
            Ok(text) => text,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
            Err(e) if e.kind() == ErrorKind::InvalidData => {
                return Err(self.unreadable("it is not text"))
            }
            Err(e) => {
                return Err(AppError::io(format!(
                    "Could not read {}: {e}",
                    self.path.display()
                )))
            }
        };
        let mut root: Value =
            serde_json::from_str(&text).map_err(|e| self.unreadable(&e.to_string()))?;
        let version = match root.get("schemaVersion").and_then(Value::as_u64) {
            Some(v) if v > self.version() => {
                return Err(self.unreadable("it was saved by a newer version of UOP"))
            }
            Some(v) if v > 0 => v,
            _ => return Err(self.unreadable("its schema version is missing or unknown")),
        };
        let json = self.migrations[version as usize - 1..]
            .iter()
            .fold(root["data"].take(), |data, migrate| migrate(data));
        let data = T::deserialize(&json).map_err(|e| self.unreadable(&e.to_string()))?;
        Ok(Some((data, Saved { version, json })))
    }

    /// Loads, changes and saves. Nothing is written if any step fails.
    pub fn update<R>(&self, change: impl FnOnce(&mut T) -> Result<R>) -> Result<R> {
        let (mut data, saved) = match self.read()? {
            Some((data, saved)) => (data, Some(saved)),
            None => (T::default(), None),
        };
        let result = change(&mut data)?;
        let failed = |e| AppError::io(format!("Could not save {}: {e}", self.path.display()));
        let mut json = serde_json::to_value(&data).map_err(|e| failed(e.to_string()))?;
        if let Some(saved) = saved {
            keep_unknown_fields(&mut json, &saved.json);
            if saved.version < self.version() {
                // The way back for someone who returns to the older build.
                let copy = format!("v{}.json", saved.version);
                fs::copy(&self.path, self.path.with_extension(copy))
                    .map_err(|e| failed(e.to_string()))?;
            }
        }
        write_json(
            &self.path,
            &json!({ "schemaVersion": self.version(), "data": json }),
        )?;
        Ok(result)
    }

    /// Moves an unreadable file aside, so UOP can start with an empty one.
    /// Returns where the old file went. A readable file is left alone.
    pub fn set_aside_if_unreadable(&self) -> Result<Option<PathBuf>> {
        match self.load() {
            Err(e) if e.code == "unreadable_data" => {}
            Err(e) => return Err(e),
            Ok(_) => return Ok(None),
        }
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let backup = self.path.with_extension(format!("unreadable-{stamp}.json"));
        fs::rename(&self.path, &backup)
            .map_err(|e| AppError::io(format!("Could not move {}: {e}", self.path.display())))?;
        Ok(Some(backup))
    }

    fn unreadable(&self, reason: &str) -> AppError {
        AppError::unreadable(format!(
            "{} could not be read: {reason}",
            self.path.display()
        ))
    }
}

/// What a file held before a change.
struct Saved {
    version: u64,
    json: Value,
}

/// Puts back the fields that this build did not understand, so that an older one
/// does no harm. Only for the object itself or for list entries with an id: deeper
/// down, a missing key can also mean that someone removed it.
fn keep_unknown_fields(new: &mut Value, old: &Value) {
    match (new, old) {
        (Value::Object(new), Value::Object(old)) => {
            for (key, value) in old {
                if !new.contains_key(key) {
                    new.insert(key.clone(), value.clone());
                }
            }
        }
        (Value::Array(new), Value::Array(old)) => {
            for entry in new.iter_mut().filter(|e| e.get("id").is_some()) {
                if let Some(before) = old.iter().find(|o| o.get("id") == entry.get("id")) {
                    keep_unknown_fields(entry, before);
                }
            }
        }
        _ => {}
    }
}

/// Writes a whole file or leaves the old one as it was.
pub fn write_json(path: &Path, data: &impl Serialize) -> Result<()> {
    let write = || -> std::io::Result<()> {
        let dir = path.parent().unwrap_or(Path::new("."));
        fs::create_dir_all(dir)?;
        // The temporary file is in the same folder, so the final rename is atomic.
        let mut file = BufWriter::new(tempfile::NamedTempFile::new_in(dir)?);
        serde_json::to_writer_pretty(&mut file, data)?;
        file.write_all(b"\n")?;
        let file = file.into_inner().map_err(|e| e.into_error())?;
        file.as_file().sync_all()?;
        file.persist(path)?;
        Ok(())
    };
    write().map_err(|e| AppError::io(format!("Could not save {}: {e}", path.display())))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    fn file(dir: &Path) -> JsonFile<Vec<String>> {
        JsonFile::new(dir.join("list.json"))
    }

    #[test]
    fn missing_file_is_empty_and_saves_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let f = file(dir.path());
        assert!(f.load().unwrap().is_empty());
        f.update(|list| {
            list.push("Žluťoučký проект".into());
            Ok(())
        })
        .unwrap();
        assert_eq!(f.load().unwrap(), ["Žluťoučký проект"]);
        // No temporary file stays behind.
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn unreadable_files_are_never_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        let f = file(dir.path());
        for bad in [
            "{ half",
            r#"{"schemaVersion":2,"data":[]}"#,
            "[]",
            r#"{"schemaVersion":1,"data":5}"#,
        ] {
            fs::write(&f.path, bad).unwrap();
            let e = f
                .update(|list| {
                    list.push("x".into());
                    Ok(())
                })
                .unwrap_err();
            assert_eq!(e.code, "unreadable_data");
            assert_eq!(fs::read_to_string(&f.path).unwrap(), bad);
        }
    }

    #[test]
    fn setting_aside_keeps_the_old_content() {
        let dir = tempfile::tempdir().unwrap();
        let f = file(dir.path());
        fs::write(&f.path, "{ half").unwrap();
        let backup = f.set_aside_if_unreadable().unwrap().unwrap();
        assert_eq!(fs::read_to_string(backup).unwrap(), "{ half");
        assert!(f.load().unwrap().is_empty());
        assert_eq!(f.set_aside_if_unreadable().unwrap(), None);
    }

    #[test]
    fn a_failed_change_saves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let f = file(dir.path());
        let r: Result<()> = f.update(|list| {
            list.push("x".into());
            Err(AppError::invalid("no"))
        });
        assert!(r.is_err());
        assert!(!f.path.exists());
    }

    #[test]
    fn fields_of_a_newer_build_survive_a_change() {
        let dir = tempfile::tempdir().unwrap();
        let f = JsonFile::<Vec<BTreeMap<String, u8>>>::new(dir.path().join("x.json"));
        fs::write(
            &f.path,
            r#"{"schemaVersion":1,"data":[{"id":1,"later":7},{"id":2,"later":8}]}"#,
        )
        .unwrap();
        f.update(|list| {
            list.remove(0);
            list[0].remove("later");
            list.push(BTreeMap::from([("id".into(), 3)]));
            Ok(())
        })
        .unwrap();
        let root: Value = serde_json::from_slice(&fs::read(&f.path).unwrap()).unwrap();
        assert_eq!(root["data"], json!([{"id": 2, "later": 8}, {"id": 3}]));
    }

    #[test]
    fn older_data_is_migrated_and_a_copy_kept() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("x.json");
        let old = r#"{"schemaVersion":1,"data":"a b"}"#;
        fs::write(&path, old).unwrap();
        let split: &[Migration] = &[
            |text| {
                json!(text
                    .as_str()
                    .unwrap_or_default()
                    .split(' ')
                    .collect::<Vec<_>>())
            },
            |list| json!({ "list": list }),
        ];
        let f = JsonFile::<BTreeMap<String, Vec<String>>>::with_migrations(path.clone(), split);
        assert_eq!(f.load().unwrap()["list"], ["a", "b"]);
        // Reading alone writes nothing.
        assert_eq!(fs::read_to_string(&path).unwrap(), old);
        f.update(|_| Ok(())).unwrap();
        assert_eq!(f.load().unwrap()["list"], ["a", "b"]);
        assert!(fs::read_to_string(&path)
            .unwrap()
            .contains(r#""schemaVersion": 3"#));
        assert_eq!(
            fs::read_to_string(dir.path().join("x.v1.json")).unwrap(),
            old
        );
    }
}
