use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    entries::{Entries, Entry},
    error::{AppError, Result},
    paths,
};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    pub id: Uuid,
    #[serde(flatten)]
    pub input: ModelInput,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInput {
    pub name: String,
    /// A model file, or a folder that holds one model.
    pub path: PathBuf,
    /// What the model is for, such as chat or code.
    #[serde(default)]
    pub types: Vec<String>,
    /// Empty when unknown.
    #[serde(default)]
    pub quantization: String,
    #[serde(default)]
    pub format: String,
}

impl Entry for Model {
    const NOUN: &'static str = "model";
    fn id(&self) -> Uuid {
        self.id
    }
}

pub struct Models(Entries<Model>);

impl std::ops::Deref for Models {
    type Target = Entries<Model>;
    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl Models {
    pub fn new(data_dir: &Path) -> Self {
        Self(Entries::new(data_dir.join("models.json")))
    }

    /// Adds a model when `id` is `None`, otherwise changes that model.
    pub fn save(&self, id: Option<Uuid>, mut input: ModelInput) -> Result<Model> {
        for text in [&mut input.name, &mut input.quantization, &mut input.format] {
            *text = text.trim().to_owned();
        }
        if input.name.is_empty() {
            return Err(AppError::invalid("Enter a name for the model."));
        }
        self.put(id, |id, before, others| {
            // An entry whose file has gone can still be edited.
            if before.is_none_or(|m| m.input.path != input.path) {
                if !input.path.is_absolute() {
                    return Err(AppError::invalid(
                        "Choose a file or folder with its full path.",
                    ));
                }
                if !input.path.exists() {
                    return Err(AppError::invalid(
                        "This file or folder does not exist or cannot be opened.",
                    ));
                }
                if let Some(m) = others
                    .iter()
                    .find(|m| paths::same(&m.input.path, &input.path))
                {
                    return Err(AppError::invalid(format!(
                        "This path is already added as “{}”.",
                        m.input.name
                    )));
                }
            }
            Ok(Model { id, input })
        })
    }

    /// Adds the models that are not here yet, also when their files are missing.
    pub fn import(&self, incoming: Vec<Model>) -> Result<usize> {
        Ok(self.merge(incoming, is_same)?.len())
    }

    /// Those of the models that an import would add.
    pub fn to_import(&self, incoming: Vec<Model>) -> Result<Vec<Model>> {
        self.missing(incoming, is_same)
    }
}

fn is_same(a: &Model, b: &Model) -> bool {
    paths::same(&a.input.path, &b.input.path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn a_missing_model_can_be_edited_and_corrected() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("môj model.gguf");
        fs::write(&file, "x").unwrap();
        let models = Models::new(&dir.path().join("data"));
        let input = ModelInput {
            name: " Qwen ".into(),
            path: file.clone(),
            types: vec!["chat".into(), "code".into()],
            quantization: "Q4_K_M".into(),
            format: "GGUF".into(),
        };
        let saved = models.save(None, input.clone()).unwrap();
        assert_eq!(saved.input.name, "Qwen");
        assert_eq!(models.list().unwrap(), std::slice::from_ref(&saved));
        assert_eq!(
            models.save(None, input.clone()).unwrap_err().code,
            "invalid"
        );

        let moved = dir.path().join("moved.gguf");
        fs::rename(&file, &moved).unwrap();
        let renamed = ModelInput {
            name: "Renamed".into(),
            ..input.clone()
        };
        models.save(Some(saved.id), renamed).unwrap();
        let gone = ModelInput {
            path: dir.path().join("gone"),
            ..input.clone()
        };
        assert_eq!(
            models.save(Some(saved.id), gone).unwrap_err().code,
            "invalid"
        );
        let corrected = ModelInput {
            path: moved.clone(),
            ..input
        };
        models.save(Some(saved.id), corrected).unwrap();
        models.remove(saved.id).unwrap();
        assert!(models.list().unwrap().is_empty());
        assert!(moved.exists());
    }
}
