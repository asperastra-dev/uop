//! Measures a folder or file: its size, and when its own files last changed.

use std::{fs, path::Path, time::UNIX_EPOCH};

use serde::Serialize;

/// Folders whose files count towards the size but not towards the date,
/// because tools rewrite them without the project itself changing.
pub const NOT_DATED: &[&str] = &[
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    "bower_components",
    ".venv",
    "venv",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".tox",
    "target",
    "dist",
    "build",
    "out",
    "bin",
    "obj",
    ".next",
    ".nuxt",
    ".svelte-kit",
    ".turbo",
    ".gradle",
    ".cache",
    "coverage",
];

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ScanStatus {
    Complete,
    /// Some entries could not be read, so the size is a lower bound.
    Incomplete,
    Missing,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Measurement {
    pub status: ScanStatus,
    pub size_bytes: u64,
    /// Milliseconds since the Unix epoch.
    pub modified_at: Option<u64>,
}

/// Symbolic links and directory junctions inside `root` are not followed.
/// `root` itself may be a link, because the user chose it.
pub fn measure(root: &Path) -> Measurement {
    let mut result = Measurement {
        status: ScanStatus::Complete,
        size_bytes: 0,
        modified_at: None,
    };
    match fs::metadata(root) {
        Ok(m) if m.is_dir() => {}
        Ok(m) if m.is_file() => {
            result.size_bytes = m.len();
            result.modified_at = modified_at(&m);
            return result;
        }
        _ => {
            result.status = ScanStatus::Missing;
            return result;
        }
    }
    let mut pending = vec![(root.to_path_buf(), true)];
    while let Some((dir, dated)) = pending.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            result.status = ScanStatus::Incomplete;
            continue;
        };
        for entry in entries {
            // `file_type` and `DirEntry::metadata` describe the link, not its target.
            let Some((entry, kind)) = entry.ok().and_then(|e| e.file_type().ok().map(|k| (e, k)))
            else {
                result.status = ScanStatus::Incomplete;
                continue;
            };
            if kind.is_symlink() {
                continue;
            }
            if kind.is_dir() {
                let name = entry.file_name();
                let dated = dated && !NOT_DATED.iter().any(|n| name.eq_ignore_ascii_case(n));
                pending.push((entry.path(), dated));
            } else if let Ok(meta) = entry.metadata() {
                result.size_bytes += meta.len();
                if dated && kind.is_file() {
                    result.modified_at = result.modified_at.max(modified_at(&meta));
                }
            } else {
                result.status = ScanStatus::Incomplete;
            }
        }
    }
    result
}

fn modified_at(meta: &fs::Metadata) -> Option<u64> {
    let since = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
    Some(since.as_millis() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, SystemTime};

    fn write(path: &Path, bytes: usize, at: u64) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let f = fs::File::create(path).unwrap();
        f.set_len(bytes as u64).unwrap();
        f.set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(at))
            .unwrap();
    }

    #[test]
    fn size_counts_everything_but_date_skips_tool_folders() {
        let dir = tempfile::tempdir().unwrap();
        write(&dir.path().join("src/hlavný súbor.ts"), 100, 1_000);
        write(
            &dir.path().join("node_modules/lib/deep/index.js"),
            2_000,
            9_000,
        );
        write(&dir.path().join(".git/index"), 30, 8_000);
        let m = measure(dir.path());
        assert_eq!(
            m,
            Measurement {
                status: ScanStatus::Complete,
                size_bytes: 2_130,
                modified_at: Some(1_000_000)
            }
        );
    }

    #[test]
    fn a_file_is_measured_and_a_missing_path_reported() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(
            measure(&dir.path().join("gone")).status,
            ScanStatus::Missing
        );
        write(&dir.path().join("model.gguf"), 70, 2);
        assert_eq!(
            measure(&dir.path().join("model.gguf")),
            Measurement {
                status: ScanStatus::Complete,
                size_bytes: 70,
                modified_at: Some(2_000)
            }
        );
    }

    #[cfg(unix)]
    #[test]
    fn links_inside_are_not_followed() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        write(&outside.path().join("big"), 5_000, 9_000);
        write(&dir.path().join("a"), 10, 1_000);
        std::os::unix::fs::symlink(outside.path(), dir.path().join("link")).unwrap();
        std::os::unix::fs::symlink(dir.path(), dir.path().join("loop")).unwrap();
        assert_eq!(measure(dir.path()).size_bytes, 10);
    }
}
