use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};

use base64::{prelude::BASE64_STANDARD, Engine};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    entries::{Entries, Entry},
    error::{AppError, Result},
    library, paths,
    transfer::BundledProject,
};

const COVER_TYPES: &[&str] = &["png", "jpg", "jpeg", "webp", "gif"];
const MAX_COVER_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: Uuid,
    pub name: String,
    pub path: PathBuf,
    /// File name inside the covers folder.
    #[serde(default)]
    pub cover: Option<String>,
    #[serde(default)]
    pub launch_guide: String,
    /// Pages that belong to it, such as its repository or documentation.
    #[serde(default)]
    pub links: Vec<Link>,
    /// To copy into a terminal. UOP does not run them.
    #[serde(default)]
    pub commands: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Link {
    pub name: String,
    pub url: String,
}

impl Entry for Project {
    const NOUN: &'static str = "project";
    fn id(&self) -> Uuid {
        self.id
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInput {
    pub name: String,
    pub path: PathBuf,
    pub launch_guide: String,
    #[serde(default)]
    pub links: Vec<Link>,
    #[serde(default)]
    pub commands: Vec<String>,
    pub cover: CoverChange,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum CoverChange {
    Keep,
    Remove,
    Replace { source: PathBuf },
}

/// A cover inside an exported file.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoverImage {
    extension: String,
    /// The image as Base64.
    data: String,
}

pub struct Projects {
    entries: Entries<Project>,
    covers: PathBuf,
}

impl std::ops::Deref for Projects {
    type Target = Entries<Project>;
    fn deref(&self) -> &Self::Target {
        &self.entries
    }
}

impl Projects {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            entries: Entries::new(data_dir.join("projects.json")),
            covers: data_dir.join("covers"),
        }
    }

    /// Adds a project when `id` is `None`, otherwise changes that project.
    pub fn save(&self, id: Option<Uuid>, input: ProjectInput) -> Result<Project> {
        let name = input.name.trim().to_owned();
        if name.is_empty() {
            return Err(AppError::invalid("Enter a name for the project."));
        }
        let links = clean_links(input.links)?;
        let mut old_cover = None;
        let mut new_cover = None;
        let saved = self.put(id, |id, current, others| {
            // An entry whose folder has gone can still be renamed or given a guide.
            if current.is_none_or(|p| p.path != input.path) {
                check_folder(&input.path)?;
                if let Some(p) = others.iter().find(|p| paths::same(&p.path, &input.path)) {
                    return Err(AppError::invalid(format!(
                        "This folder is already added as “{}”.",
                        p.name
                    )));
                }
            }
            let before = current.and_then(|p| p.cover.clone());
            let cover = match &input.cover {
                CoverChange::Keep => before,
                CoverChange::Remove => {
                    old_cover = before;
                    None
                }
                CoverChange::Replace { source } => {
                    let copy = self.copy_cover(source)?;
                    new_cover = Some(copy.clone());
                    old_cover = before;
                    Some(copy)
                }
            };
            Ok(Project {
                id,
                name,
                path: input.path.clone(),
                cover,
                launch_guide: input.launch_guide.trim().to_owned(),
                links,
                commands: input.commands,
            })
        });
        // Only now is it certain which of the two images is unused.
        self.delete_cover(if saved.is_ok() { old_cover } else { new_cover });
        saved
    }

    /// Forgets the project. Its folder is not touched.
    pub fn remove(&self, id: Uuid) -> Result<()> {
        let removed = self.entries.remove(id)?;
        self.delete_cover(removed.cover);
        Ok(())
    }

    /// All projects with their covers. An image that cannot be read is left out.
    pub fn bundle(&self) -> Result<Vec<BundledProject>> {
        let bundled = self.list()?.into_iter().map(|mut project| {
            let cover = project.cover.take();
            let cover_image = cover.and_then(|name| self.read_cover(&name));
            BundledProject {
                project,
                cover_image,
            }
        });
        Ok(bundled.collect())
    }

    fn read_cover(&self, name: &str) -> Option<CoverImage> {
        let path = self.covers.join(Path::new(name).file_name()?);
        Some(CoverImage {
            extension: path.extension()?.to_str()?.to_owned(),
            data: BASE64_STANDARD.encode(fs::read(path).ok()?),
        })
    }

    /// Adds the projects that are not here yet, also when their folders are missing.
    /// Returns how many, and the id that each of the incoming projects has here.
    pub fn import(&self, incoming: Vec<BundledProject>) -> Result<(usize, HashMap<Uuid, Uuid>)> {
        let mut covers = vec![];
        let result = self.file().update(|projects| {
            let (new, ids) = sort_out(projects, incoming);
            let count = new.len();
            for item in new {
                let mut project = item.project;
                project.cover = match item.cover_image {
                    Some(image) => Some(self.write_cover(&image)?),
                    None => None,
                };
                covers.extend(project.cover.clone());
                projects.push(project);
            }
            Ok((count, ids))
        });
        if result.is_err() {
            for cover in covers {
                self.delete_cover(Some(cover));
            }
        }
        result
    }

    /// Those of the projects that an import would add, and the ids as `import` returns them.
    pub fn to_import(
        &self,
        incoming: Vec<BundledProject>,
    ) -> Result<(Vec<BundledProject>, HashMap<Uuid, Uuid>)> {
        Ok(sort_out(&self.list()?, incoming))
    }

    fn write_cover(&self, image: &CoverImage) -> Result<String> {
        let damaged = || AppError::invalid("A cover image in this file is damaged.");
        let bytes = BASE64_STANDARD.decode(&image.data).map_err(|_| damaged())?;
        if !COVER_TYPES.contains(&image.extension.as_str()) || bytes.len() as u64 > MAX_COVER_BYTES
        {
            return Err(damaged());
        }
        let name = format!("{}.{}", Uuid::new_v4(), image.extension);
        fs::create_dir_all(&self.covers)
            .and_then(|()| fs::write(self.covers.join(&name), bytes))
            .map_err(|e| AppError::io(format!("Could not save a cover image: {e}")))?;
        Ok(name)
    }

    fn copy_cover(&self, source: &Path) -> Result<String> {
        let ext = source
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        if !COVER_TYPES.contains(&ext.as_str()) {
            return Err(AppError::invalid("Choose a PNG, JPEG, WebP or GIF image."));
        }
        let failed =
            |e: std::io::Error| AppError::io(format!("Could not copy the cover image: {e}"));
        if fs::metadata(source).map_err(failed)?.len() > MAX_COVER_BYTES {
            return Err(AppError::invalid("Choose an image smaller than 20 MB."));
        }
        fs::create_dir_all(&self.covers).map_err(failed)?;
        let name = format!("{}.{ext}", Uuid::new_v4());
        fs::copy(source, self.covers.join(&name)).map_err(failed)?;
        Ok(name)
    }

    /// A leftover image is harmless, so a failure here is not reported.
    fn delete_cover(&self, cover: Option<String>) {
        // The name comes from a file people can edit: never leave the covers folder.
        if let Some(name) = cover.as_deref().and_then(|c| Path::new(c).file_name()) {
            let _ = fs::remove_file(self.covers.join(name));
        }
    }
}

/// The projects that are not among those here, and the id that each one has here.
fn sort_out(
    here: &[Project],
    incoming: Vec<BundledProject>,
) -> (Vec<BundledProject>, HashMap<Uuid, Uuid>) {
    let mut new: Vec<BundledProject> = vec![];
    let mut ids = HashMap::new();
    for item in incoming {
        let project = &item.project;
        let known = |p: &&Project| p.id == project.id || paths::same(&p.path, &project.path);
        let mut all = here.iter().chain(new.iter().map(|b| &b.project));
        if let Some(p) = all.find(known) {
            ids.insert(project.id, p.id);
        } else {
            ids.insert(project.id, project.id);
            new.push(item);
        }
    }
    (new, ids)
}

pub fn clean_links(links: Vec<Link>) -> Result<Vec<Link>> {
    let clean = |link: Link| {
        Ok(Link {
            name: link.name.trim().to_owned(),
            url: library::parse_link(link.url.trim())?.to_string(),
        })
    };
    links.into_iter().map(clean).collect()
}

fn check_folder(path: &Path) -> Result<()> {
    if !path.is_absolute() {
        return Err(AppError::invalid("Choose a folder with its full path."));
    }
    if !path.is_dir() {
        return Err(AppError::invalid(
            "This folder does not exist or cannot be opened.",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture {
        dir: tempfile::TempDir,
        projects: Projects,
    }

    fn fixture() -> Fixture {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("Môj projekt")).unwrap();
        fs::create_dir(dir.path().join("other")).unwrap();
        fs::write(dir.path().join("a.png"), "a").unwrap();
        fs::write(dir.path().join("b.JPG"), "b").unwrap();
        let projects = Projects::new(&dir.path().join("data"));
        Fixture { dir, projects }
    }

    impl Fixture {
        fn input(&self, folder: &str, cover: CoverChange) -> ProjectInput {
            ProjectInput {
                name: " Demo ".into(),
                path: self.dir.path().join(folder),
                launch_guide: String::new(),
                links: vec![],
                commands: vec![],
                cover,
            }
        }
        fn image(&self, name: &str) -> CoverChange {
            CoverChange::Replace {
                source: self.dir.path().join(name),
            }
        }
        fn covers(&self) -> Vec<String> {
            fs::read_dir(&self.projects.covers).map_or(vec![], |d| {
                d.map(|e| e.unwrap().file_name().into_string().unwrap())
                    .collect()
            })
        }
    }

    #[test]
    fn add_edit_and_remove_keep_the_folder_and_one_cover() {
        let f = fixture();
        let p = f
            .projects
            .save(None, f.input("Môj projekt", f.image("a.png")))
            .unwrap();
        assert_eq!(p.name, "Demo");
        assert_eq!(f.covers(), [p.cover.clone().unwrap()]);

        let edited = f
            .projects
            .save(Some(p.id), f.input("Môj projekt", f.image("b.JPG")))
            .unwrap();
        assert_eq!(edited.id, p.id);
        assert_eq!(f.covers(), [edited.cover.clone().unwrap()]);
        assert_eq!(f.projects.list().unwrap(), [edited]);

        f.projects.remove(p.id).unwrap();
        assert!(f.projects.list().unwrap().is_empty());
        assert!(f.covers().is_empty());
        assert!(f.dir.path().join("Môj projekt").is_dir());
    }

    #[test]
    fn links_lead_to_pages_and_survive_an_older_file() {
        let f = fixture();
        let with = |url: &str| ProjectInput {
            links: vec![Link {
                name: "Docs".into(),
                url: url.into(),
            }],
            commands: vec!["npm test".into()],
            ..f.input("other", CoverChange::Keep)
        };
        assert!(f.projects.save(None, with("file:///etc/passwd")).is_err());
        let saved = f.projects.save(None, with("example.com")).unwrap();
        assert_eq!(saved.links[0].url, "https://example.com/");
        assert_eq!(saved.commands, ["npm test"]);
        let older = format!(r#"{{"id":"{}","name":"A","path":"/a"}}"#, Uuid::new_v4());
        let older: Project = serde_json::from_str(&older).unwrap();
        assert!(older.links.is_empty() && older.commands.is_empty());
    }

    #[test]
    fn rejects_bad_input_without_leaving_files() {
        let f = fixture();
        let code = |r: Result<Project>| r.unwrap_err().code;
        assert_eq!(
            code(f.projects.save(None, f.input("gone", CoverChange::Keep))),
            "invalid"
        );
        assert_eq!(
            code(f.projects.save(
                None,
                ProjectInput {
                    path: "other".into(),
                    ..f.input("other", CoverChange::Keep)
                }
            )),
            "invalid"
        );
        assert_eq!(
            code(f.projects.save(
                None,
                ProjectInput {
                    name: "  ".into(),
                    ..f.input("other", f.image("a.png"))
                }
            )),
            "invalid"
        );
        f.projects
            .save(None, f.input("other", CoverChange::Keep))
            .unwrap();
        assert_eq!(
            code(f.projects.save(None, f.input("other", f.image("a.png")))),
            "invalid"
        );
        assert_eq!(
            code(
                f.projects
                    .save(Some(Uuid::new_v4()), f.input("other", f.image("a.png")))
            ),
            "not_found"
        );
        assert!(f.covers().is_empty());
    }

    #[test]
    fn the_order_is_kept_and_an_old_list_of_ids_loses_nothing() {
        let f = fixture();
        let add = |folder| {
            f.projects
                .save(None, f.input(folder, CoverChange::Keep))
                .unwrap()
                .id
        };
        let (a, b) = (add("Môj projekt"), add("other"));
        let ids = || -> Vec<Uuid> { f.projects.list().unwrap().iter().map(|p| p.id).collect() };
        f.projects.arrange(&[b, a]).unwrap();
        assert_eq!(ids(), [b, a]);
        // One that was removed meanwhile, and one that was added.
        f.projects.arrange(&[Uuid::new_v4(), a]).unwrap();
        assert_eq!(ids(), [a, b]);
    }

    #[test]
    fn an_entry_with_a_missing_folder_can_be_edited_and_corrected() {
        let f = fixture();
        let p = f
            .projects
            .save(None, f.input("other", CoverChange::Keep))
            .unwrap();
        fs::remove_dir(&p.path).unwrap();
        let renamed = ProjectInput {
            name: "Renamed".into(),
            ..f.input("other", CoverChange::Keep)
        };
        assert_eq!(
            f.projects.save(Some(p.id), renamed).unwrap().name,
            "Renamed"
        );
        let moved = f
            .projects
            .save(Some(p.id), f.input("Môj projekt", CoverChange::Keep))
            .unwrap();
        assert!(moved.path.is_dir());
    }

    #[test]
    fn an_edited_cover_name_cannot_delete_outside_covers() {
        let f = fixture();
        fs::create_dir_all(&f.projects.covers).unwrap();
        f.projects.delete_cover(Some("../../a.png".into()));
        assert!(f.dir.path().join("a.png").exists());
    }
}
