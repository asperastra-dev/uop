//! A saved list of entries. What projects, models and services have in common.

use std::path::PathBuf;

use serde::{de::DeserializeOwned, Serialize};
use uuid::Uuid;

use crate::{
    error::{AppError, Result},
    storage::JsonFile,
};

pub trait Entry: Clone + Serialize + DeserializeOwned {
    /// How messages call it, such as “project”.
    const NOUN: &'static str;
    fn id(&self) -> Uuid;
}

pub struct Entries<T> {
    file: JsonFile<Vec<T>>,
}

fn add_missing<T: Entry>(
    all: &mut Vec<T>,
    incoming: Vec<T>,
    same: impl Fn(&T, &T) -> bool,
) -> Vec<T> {
    let mut added = vec![];
    for entry in incoming {
        if !all.iter().any(|e| e.id() == entry.id() || same(e, &entry)) {
            all.push(entry.clone());
            added.push(entry);
        }
    }
    added
}

impl<T: Entry> Entries<T> {
    pub fn new(path: PathBuf) -> Self {
        Self {
            file: JsonFile::new(path),
        }
    }

    pub fn file(&self) -> &JsonFile<Vec<T>> {
        &self.file
    }

    pub fn list(&self) -> Result<Vec<T>> {
        self.file.load()
    }

    pub fn get(&self, id: Uuid) -> Result<T> {
        self.list()?
            .into_iter()
            .find(|e| e.id() == id)
            .ok_or_else(Self::gone)
    }

    /// Adds an entry when `id` is `None`, otherwise replaces that entry. `make` gets
    /// the id to use, the entry as it was and all the others, and can still refuse.
    pub fn put(
        &self,
        id: Option<Uuid>,
        make: impl FnOnce(Uuid, Option<&T>, &[&T]) -> Result<T>,
    ) -> Result<T> {
        self.file.update(|all| {
            let index = match id {
                Some(id) => Some(Self::position(all, id)?),
                None => None,
            };
            let others: Vec<&T> = all.iter().filter(|e| Some(e.id()) != id).collect();
            let entry = make(
                id.unwrap_or_else(Uuid::new_v4),
                index.map(|i| &all[i]),
                &others,
            )?;
            match index {
                Some(i) => all[i] = entry.clone(),
                None => all.push(entry.clone()),
            }
            Ok(entry)
        })
    }

    pub fn remove(&self, id: Uuid) -> Result<T> {
        self.file.update(|all| {
            let index = Self::position(all, id)?;
            Ok(all.remove(index))
        })
    }

    /// Puts the entries in the order of `ids`. One that is not named goes to the end,
    /// so that a list that is out of date loses nothing.
    pub fn arrange(&self, ids: &[Uuid]) -> Result<()> {
        self.file.update(|all| {
            all.sort_by_key(|e| ids.iter().position(|&id| id == e.id()).unwrap_or(ids.len()));
            Ok(())
        })
    }

    /// Adds those that are not here yet and returns them. `same` finds an entry
    /// again that was added here under another id.
    pub fn merge(&self, incoming: Vec<T>, same: impl Fn(&T, &T) -> bool) -> Result<Vec<T>> {
        self.file.update(|all| Ok(add_missing(all, incoming, same)))
    }

    /// What `merge` would add. Changes nothing.
    pub fn missing(&self, incoming: Vec<T>, same: impl Fn(&T, &T) -> bool) -> Result<Vec<T>> {
        Ok(add_missing(&mut self.list()?, incoming, same))
    }

    fn position(all: &[T], id: Uuid) -> Result<usize> {
        all.iter().position(|e| e.id() == id).ok_or_else(Self::gone)
    }

    fn gone() -> AppError {
        AppError::not_found(format!("This {} is no longer in UOP.", T::NOUN))
    }
}
