//! One file with all projects, models, services, the library and the settings, to keep or to move to another computer.

use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use crate::{
    error::{AppError, Result},
    library::{self, Item, Library},
    models::{Model, Models},
    projects::{self, CoverImage, Project, Projects},
    services::{self, Service, Services},
    settings::Settings,
    storage,
    tools::ToolPaths,
};

const KIND: &str = "uop-export";
const SCHEMA_VERSION: u64 = 1;
const MAX_FILE_BYTES: u64 = 1024 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bundle {
    kind: String,
    schema_version: u64,
    #[serde(default)]
    projects: Vec<BundledProject>,
    #[serde(default)]
    models: Vec<Model>,
    /// Without the values of their variables, which are often passwords.
    #[serde(default)]
    services: Vec<Service>,
    /// Missing in files from before UOP had it.
    #[serde(default)]
    library: Vec<Item>,
    /// As it is, because a newer version can have settings that this one cannot read.
    #[serde(default)]
    settings: Option<Value>,
}

impl Bundle {
    fn len(&self) -> usize {
        self.projects.len() + self.models.len() + self.services.len() + self.library.len()
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BundledProject {
    #[serde(flatten)]
    pub project: Project,
    #[serde(default)]
    pub cover_image: Option<CoverImage>,
}

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Counts {
    pub projects: usize,
    pub models: usize,
    pub services: usize,
    pub library: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Exported {
    counts: Counts,
    /// Projects whose cover could not be read, so that it is not in the file.
    without_cover: Vec<String>,
}

#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    added: Counts,
    /// Entries that UOP has already. They stay as they are.
    skipped: usize,
    needs_values: Vec<NeedsValues>,
    /// Not used by the import itself, because it changes nothing that is here.
    settings: Option<Settings>,
}

/// A service that was added with empty variables.
#[derive(Debug, PartialEq, Serialize)]
pub struct NeedsValues {
    service: String,
    variables: Vec<String>,
}

pub fn export(
    path: &Path,
    projects: &Projects,
    models: &Models,
    services: &Services,
    library: &Library,
    settings: &Settings,
) -> Result<Exported> {
    let mut services = services.list()?;
    for launch in services.iter_mut().filter_map(|s| s.input.launch.as_mut()) {
        for variable in &mut launch.env {
            variable.value.clear();
        }
    }
    let mut library = library.list()?;
    for item in &mut library {
        item.task = None;
        item.sending = None;
    }
    let settings = Settings {
        // Programs are in other places on another computer, and UOP finds most by itself.
        tool_paths: ToolPaths::new(),
        ..settings.clone()
    };
    let saved = projects.list()?;
    let bundle = Bundle {
        kind: KIND.into(),
        schema_version: SCHEMA_VERSION,
        projects: projects.bundle()?,
        models: models.list()?,
        services,
        library,
        settings: serde_json::to_value(settings).ok(),
    };
    storage::write_json(path, &bundle)?;
    let without_cover = saved
        .into_iter()
        .zip(&bundle.projects)
        .filter(|(project, bundled)| project.cover.is_some() && bundled.cover_image.is_none())
        .map(|(project, _)| project.name)
        .collect();
    Ok(Exported {
        counts: Counts {
            projects: bundle.projects.len(),
            models: bundle.models.len(),
            services: bundle.services.len(),
            library: bundle.library.len(),
        },
        without_cover,
    })
}

/// Where the entries to import come from.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Source {
    File {
        path: PathBuf,
    },
    /// Pasted, such as the answer of an AI.
    Text {
        text: String,
    },
}

/// What an import would add.
#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Preview {
    projects: Vec<Place>,
    models: Vec<Place>,
    /// With their commands, because those come from somewhere else.
    services: Vec<Service>,
    library: Vec<Item>,
    /// Entries that UOP has already.
    skipped: usize,
    /// Whether it has settings to offer.
    settings: bool,
}

/// What the user has seen a preview of. It is kept, so that exactly this gets added,
/// also when the file has changed since.
#[derive(Default)]
pub struct Pending {
    /// The number of the last preview that was asked for.
    last: u64,
    shown: Option<Bundle>,
}

impl Pending {
    /// Forgets the earlier one and gives the number of the new one.
    pub fn start(&mut self) -> u64 {
        self.shown = None;
        self.last += 1;
        self.last
    }

    /// A large file can take so long that another one was chosen meanwhile.
    pub fn keep(&mut self, number: u64, bundle: Bundle) {
        if number == self.last {
            self.shown = Some(bundle);
        }
    }

    pub fn take(&mut self, number: u64) -> Option<Bundle> {
        self.shown.take_if(|_| number == self.last)
    }
}

/// An entry that stands for something on disk.
#[derive(Debug, PartialEq, Serialize)]
pub struct Place {
    name: String,
    path: PathBuf,
    /// Whether it is on this computer.
    found: bool,
}

pub fn preview(
    bundle: &Bundle,
    projects: &Projects,
    models: &Models,
    services: &Services,
    library: &Library,
) -> Result<Preview> {
    let place = |name: String, path: PathBuf| {
        let found = path.exists();
        Place { name, path, found }
    };
    let (new_projects, ids) = projects.to_import(bundle.projects.clone())?;
    let mut incoming = bundle.services.clone();
    link(&mut incoming, &ids);
    let mut preview = Preview {
        projects: (new_projects.into_iter())
            .map(|p| place(p.project.name, p.project.path))
            .collect(),
        models: (models.to_import(bundle.models.clone())?.into_iter())
            .map(|m| place(m.input.name, m.input.path))
            .collect(),
        services: services.to_import(incoming)?,
        library: library.to_import(bundle.library.clone())?,
        skipped: 0,
        settings: bundle.settings.is_some(),
    };
    let new = [
        preview.projects.len(),
        preview.models.len(),
        preview.services.len(),
        preview.library.len(),
    ];
    preview.skipped = bundle.len() - new.iter().sum::<usize>();
    Ok(preview)
}

/// Adds what is missing. Nothing that UOP has already is changed or removed, so
/// an import that failed halfway can simply be repeated.
pub fn import(
    bundle: Bundle,
    projects: &Projects,
    models: &Models,
    services: &Services,
    library: &Library,
) -> Result<Imported> {
    // Unreadable lists are found before the first change.
    models.list()?;
    services.list()?;
    library.list()?;

    let total = bundle.len();
    let mut incoming = bundle.services;
    let (added_projects, ids) = projects.import(bundle.projects)?;
    let added_models = models.import(bundle.models)?;
    link(&mut incoming, &ids);
    let added = services.import(incoming)?;
    let added_library = library.import(bundle.library, &ids)?;
    Ok(Imported {
        skipped: total - added_projects - added_models - added.len() - added_library,
        added: Counts {
            projects: added_projects,
            models: added_models,
            services: added.len(),
            library: added_library,
        },
        needs_values: added.into_iter().filter_map(needs_values).collect(),
        settings: (bundle.settings).and_then(|s| serde_json::from_value(s).ok()),
    })
}

/// Points services to the projects as they are called here.
fn link(services: &mut [Service], ids: &HashMap<Uuid, Uuid>) {
    for service in services {
        let project = service.input.project_id;
        service.input.project_id = project.and_then(|id| ids.get(&id).copied());
    }
}

fn needs_values(service: Service) -> Option<NeedsValues> {
    let env = service.input.launch?.env;
    let empty = env.into_iter().filter(|v| v.value.is_empty());
    let variables: Vec<String> = empty.map(|v| v.name).collect();
    (!variables.is_empty()).then_some(NeedsValues {
        service: service.input.name,
        variables,
    })
}

/// Reads and checks everything, so that an import does not stop halfway because of an entry.
pub fn read(source: &Source) -> Result<Bundle> {
    match source {
        Source::File { path } => {
            let failed = |e: std::io::Error| AppError::io(format!("Could not read this file: {e}"));
            if fs::metadata(path).map_err(failed)?.len() > MAX_FILE_BYTES {
                return Err(AppError::invalid("This file is too large."));
            }
            let bytes = fs::read(path).map_err(failed)?;
            // Some Windows programs put this mark in front of a text.
            let text = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes);
            parse(serde_json::from_slice(text))
        }
        Source::Text { text } => {
            // An AI often writes a sentence or a code fence around it.
            let object = &text[text.find('{').unwrap_or(0)..];
            let mut values = serde_json::Deserializer::from_str(object).into_iter();
            parse(values.next().unwrap_or(Ok(Value::Null)))
        }
    }
}

fn parse(json: serde_json::Result<Value>) -> Result<Bundle> {
    let mut root = json.map_err(|e| AppError::invalid(format!("This is not valid JSON: {e}.")))?;
    if root.get("kind").and_then(Value::as_str) != Some(KIND) {
        return Err(AppError::invalid(format!(
            "This is nothing that UOP can import. It has to start with \"kind\": \"{KIND}\"."
        )));
    }
    match root.get("schemaVersion").and_then(Value::as_u64) {
        Some(SCHEMA_VERSION) => {}
        Some(newer) if newer > SCHEMA_VERSION => {
            return Err(AppError::invalid(
                "This was exported by a newer version of UOP.",
            ))
        }
        _ => {
            return Err(AppError::invalid(format!(
                "\"schemaVersion\": {SCHEMA_VERSION} is missing."
            )))
        }
    }
    if LISTS.iter().all(|(list, _)| root.get(list).is_none()) {
        return Err(AppError::invalid("There are no entries in this."));
    }
    complete_ids(&mut root)?;
    let mut bundle = Bundle {
        kind: KIND.into(),
        schema_version: SCHEMA_VERSION,
        projects: entries(&mut root, 0)?,
        models: entries(&mut root, 1)?,
        services: entries(&mut root, 2)?,
        library: entries(&mut root, 3)?,
        settings: root.get_mut("settings").map(Value::take),
    };
    check(&mut bundle)?;
    Ok(bundle)
}

const LISTS: [(&str, &str); 4] = [
    ("projects", "Project"),
    ("models", "Model"),
    ("services", "Service"),
    ("library", "Library entry"),
];

/// How an error names an entry, such as `Project 2 (Shop)`.
fn label(noun: &str, index: usize, entry: &Value) -> String {
    let name = ["name", "title"]
        .iter()
        .find_map(|k| entry.get(k)?.as_str());
    let name = name.map_or(String::new(), |n| format!(" ({n})"));
    format!("{noun} {}{name}", index + 1)
}

fn entries<T: DeserializeOwned>(root: &mut Value, list: usize) -> Result<Vec<T>> {
    let (key, noun) = LISTS[list];
    let values = match root.get_mut(key).map(Value::take) {
        None | Some(Value::Null) => return Ok(vec![]),
        Some(Value::Array(values)) => values,
        Some(_) => return Err(AppError::invalid(format!("\"{key}\" has to be a list."))),
    };
    let read = |(i, value): (usize, Value)| {
        let label = label(noun, i, &value);
        serde_json::from_value(value).map_err(|e| AppError::invalid(format!("{label}: {e}.")))
    };
    values.into_iter().enumerate().map(read).collect()
}

/// UOP writes ids that are unique everywhere. People and an AI may leave them out, or call
/// a project by a short name that its services and library entries use as well.
fn complete_ids(root: &mut Value) -> Result<()> {
    let mut projects: HashMap<String, Uuid> = HashMap::new();
    for (key, noun) in LISTS {
        let values = root.get_mut(key).and_then(Value::as_array_mut);
        for (i, entry) in values.into_iter().flatten().enumerate() {
            let label = label(noun, i, entry);
            let project = entry.get("projectId").and_then(short_name);
            if let Some(name) = project {
                let id = projects.get(&name).ok_or_else(|| {
                    AppError::invalid(format!(
                        "{label}: there is no project with the id “{name}” in this."
                    ))
                })?;
                entry["projectId"] = id.to_string().into();
            }
            let given = entry.get("id").and_then(short_name);
            if !entry.is_object() || (given.is_none() && entry["id"].is_string()) {
                continue;
            }
            // The same entry gets the same id, so that it is not added twice.
            let id = Uuid::new_v5(&Uuid::NAMESPACE_OID, format!("{key} {entry}").as_bytes());
            entry["id"] = id.to_string().into();
            if let Some(name) = given.filter(|_| key == "projects") {
                if projects.insert(name.clone(), id).is_some() {
                    return Err(AppError::invalid(format!(
                        "{label}: another project has the id “{name}” too."
                    )));
                }
            }
        }
    }
    Ok(())
}

/// An id that is not one of those that UOP makes.
fn short_name(id: &Value) -> Option<String> {
    let text = match id {
        Value::String(text) => text.clone(),
        Value::Number(number) => number.to_string(),
        _ => return None,
    };
    Uuid::parse_str(&text).is_err().then_some(text)
}

fn check(bundle: &mut Bundle) -> Result<()> {
    let within = |noun: &str, name: &str, e: AppError| {
        AppError::invalid(format!("{noun} “{}”: {}", name.trim(), e.message))
    };
    for BundledProject { project, .. } in &mut bundle.projects {
        project.links = projects::clean_links(std::mem::take(&mut project.links))
            .map_err(|e| within("Project", &project.name, e))?;
    }
    let names = (bundle.projects.iter().map(|p| &p.project.name))
        .chain(bundle.models.iter().map(|m| &m.input.name));
    if names.into_iter().any(|name| name.trim().is_empty()) {
        return Err(AppError::invalid("An entry in this has no name."));
    }
    for service in &mut bundle.services {
        service.input = services::clean(service.input.clone())
            .map_err(|e| within("Service", &service.input.name, e))?;
    }
    for item in &mut bundle.library {
        item.input = library::clean(item.input.clone())
            .map_err(|e| within("Library entry", &item.input.title, e))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        models::ModelInput,
        projects::{CoverChange, ProjectInput},
        services::{LaunchSettings, ServiceInput, Variable},
    };

    struct Uop(Projects, Models, Services, Library);

    impl Uop {
        fn new(dir: &Path) -> Self {
            Self(
                Projects::new(dir),
                Models::new(dir),
                Services::new(dir),
                Library::new(dir),
            )
        }
        fn import(&self, file: &Path) -> Result<Imported> {
            let path = file.into();
            let bundle = read(&Source::File { path })?;
            let before = preview(&bundle, &self.0, &self.1, &self.2, &self.3)?;
            let done = import(bundle, &self.0, &self.1, &self.2, &self.3)?;
            // It does what it said before.
            assert_eq!(before.skipped, done.skipped);
            assert_eq!(before.projects.len(), done.added.projects);
            assert_eq!(before.services.len(), done.added.services);
            Ok(done)
        }
        fn add_project(&self, path: &Path, cover: CoverChange) -> Project {
            let input = ProjectInput {
                name: "Web".into(),
                path: path.into(),
                launch_guide: "Run it".into(),
                links: vec![],
                commands: vec![],
                cover,
            };
            self.0.save(None, input).unwrap()
        }
    }

    #[test]
    fn a_workspace_moves_without_secrets_and_changes_nothing_twice() {
        let dir = tempfile::tempdir().unwrap();
        let at = |name: &str| dir.path().join(name);
        fs::create_dir(at("web")).unwrap();
        fs::write(at("cover.png"), "image").unwrap();
        fs::write(at("m.gguf"), "x").unwrap();
        let old = Uop::new(&at("old"));
        let source = at("cover.png");
        let project = old.add_project(&at("web"), CoverChange::Replace { source });
        let model = ModelInput {
            name: "Qwen".into(),
            path: at("m.gguf"),
            types: vec![],
            quantization: String::new(),
            format: "GGUF".into(),
        };
        old.1.save(None, model).unwrap();
        let service = ServiceInput {
            name: "API".into(),
            project_id: Some(project.id),
            address: Some("localhost:3000".into()),
            launch: Some(LaunchSettings {
                program: "node".into(),
                args: vec![],
                stop_args: vec![],
                working_directory: None,
                env: vec![Variable {
                    name: "KEY".into(),
                    value: "s3cret".into(),
                }],
            }),
        };
        old.2.save(None, service).unwrap();
        let entry = library::ItemInput {
            kind: library::Kind::Note,
            title: "Read".into(),
            link: Some("example.com".into()),
            note: String::new(),
            minutes: None,
            project_id: Some(project.id),
        };
        old.3.save(None, entry).unwrap();
        let file = at("export.json");
        let settings = Settings {
            theme: "quiet".into(),
            tool_paths: ToolPaths::from([(crate::tools::Tool::Git, at("git"))]),
            ..Settings::default()
        };
        let done = export(&file, &old.0, &old.1, &old.2, &old.3, &settings).unwrap();
        assert!(done.without_cover.is_empty());
        let counts = done.counts;
        assert_eq!((counts.projects, counts.models), (1, 1));
        assert_eq!((counts.services, counts.library), (1, 1));
        assert!(!fs::read_to_string(&file).unwrap().contains("s3cret"));

        // The other computer has the same folder under an entry of its own, and no model file.
        fs::remove_file(at("m.gguf")).unwrap();
        let new = Uop::new(&at("new"));
        let own = new.add_project(&at("web"), CoverChange::Keep);
        let result = new.import(&file).unwrap();
        assert_eq!(result.skipped, 1);
        assert_eq!(result.added.models, 1);
        assert_eq!(result.needs_values[0].variables, ["KEY"]);
        let expected = Settings {
            tool_paths: ToolPaths::new(),
            ..settings.clone()
        };
        assert_eq!(result.settings, Some(expected));
        assert_eq!(new.0.list().unwrap(), std::slice::from_ref(&own));
        assert_eq!(new.2.list().unwrap()[0].input.project_id, Some(own.id));
        assert_eq!(new.3.list().unwrap()[0].input.project_id, Some(own.id));

        let again = new.import(&file).unwrap();
        assert_eq!((again.skipped, again.added), (4, Counts::default()));

        // The same entries under other ids, written in other letters.
        let mut root: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
        for list in ["projects", "models"] {
            let entry = &mut root[list][0];
            entry["id"] = Uuid::new_v4().to_string().into();
            entry["path"] = entry["path"].as_str().unwrap().to_uppercase().into();
        }
        let upper = at("upper.json");
        fs::write(&upper, root.to_string()).unwrap();
        let expected = if cfg!(windows) { 0 } else { 1 };
        let added = new.import(&upper).unwrap().added;
        assert_eq!((added.projects, added.models), (expected, expected));

        // Into an empty one the cover comes along.
        let empty = Uop::new(&at("empty"));
        empty.import(&file).unwrap();
        let cover = empty.0.list().unwrap()[0].cover.clone().unwrap();
        assert_eq!(fs::read(at("empty/covers").join(cover)).unwrap(), b"image");

        // A cover that is gone does not stop the export, but it is named.
        fs::remove_dir_all(at("old/covers")).unwrap();
        let done = export(&file, &old.0, &old.1, &old.2, &old.3, &settings).unwrap();
        assert_eq!(done.without_cover, ["Web"]);
    }

    #[test]
    fn a_wrong_file_changes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("x.json");
        let uop = Uop::new(&dir.path().join("data"));
        let entry = |address: &str| {
            format!(
                r#"{{"kind":"uop-export","schemaVersion":1,"models":[],
                "projects":[{{"id":"{0}","name":"A","path":"/a"}}],
                "services":[{{"id":"{0}","name":"B","address":"{address}"}}]}}"#,
                Uuid::new_v4()
            )
        };
        for bad in [
            "no json".into(),
            r#"{"schemaVersion":1,"data":[]}"#.into(),
            r#"{"kind":"uop-export","schemaVersion":2}"#.into(),
            r#"{"kind":"uop-export","schemaVersion":1}"#.into(),
            entry("file:///etc/passwd"),
        ] {
            fs::write(&file, bad).unwrap();
            assert_eq!(uop.import(&file).unwrap_err().code, "invalid");
            assert!(uop.0.list().unwrap().is_empty());
        }
        fs::write(&file, entry("localhost:80")).unwrap();
        assert_eq!(uop.import(&file).unwrap().added.projects, 1);
    }

    #[test]
    fn the_guide_for_an_ai_works() {
        let guide = include_str!("../../docs/ai-guide.md");
        let mut examples = guide.split("```json\n").skip(1);
        let example = examples.next().unwrap().split("```").next().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let uop = Uop::new(dir.path());
        // As an AI gives it, with words around it.
        let text = format!("Here you are:\n```json\n{example}\n```\nPress {{Add}} next.");
        let source = Source::Text { text };
        let import = || import(read(&source).unwrap(), &uop.0, &uop.1, &uop.2, &uop.3).unwrap();
        let done = import();
        assert_eq!((done.added.projects, done.added.models), (1, 1));
        assert_eq!((done.added.services, done.added.library), (2, 2));
        assert_eq!(done.needs_values.len(), 1);
        let project = uop.0.list().unwrap().remove(0);
        assert!(!project.launch_guide.is_empty());
        assert!(!project.links.is_empty() && !project.commands.is_empty());
        let services = uop.2.list().unwrap();
        assert_eq!(services[0].input.project_id, Some(project.id));
        assert!(uop.3.list().unwrap().iter().all(|i| i.added_at > 0));
        // Every field in it is one that UOP knows.
        let root: Value = serde_json::from_str(example).unwrap();
        for (list, saved) in [
            (
                "projects",
                serde_json::to_value(uop.0.list().unwrap()).unwrap(),
            ),
            (
                "models",
                serde_json::to_value(uop.1.list().unwrap()).unwrap(),
            ),
            ("services", serde_json::to_value(services).unwrap()),
            (
                "library",
                serde_json::to_value(uop.3.list().unwrap()).unwrap(),
            ),
        ] {
            for (given, saved) in root[list]
                .as_array()
                .unwrap()
                .iter()
                .zip(saved.as_array().unwrap())
            {
                for key in given.as_object().unwrap().keys() {
                    assert!(saved.get(key).is_some(), "{key}");
                }
            }
        }
        assert_eq!(import().added, Counts::default());
    }

    #[test]
    fn only_what_was_shown_last_is_added() {
        let bundle = |title: &str| {
            let text = format!(
                r#"{{"kind":"uop-export","schemaVersion":1,"library":[{{"title":"{title}"}}]}}"#
            );
            read(&Source::Text { text }).unwrap()
        };
        let mut pending = Pending::default();
        let slow = pending.start();
        let quick = pending.start();
        pending.keep(quick, bundle("B"));
        pending.keep(slow, bundle("A"));
        assert!(pending.take(slow).is_none());
        let added = pending.take(quick).unwrap();
        assert_eq!(added.library[0].input.title, "B");
        assert!(pending.take(quick).is_none());
    }

    #[test]
    fn a_mistake_is_named_with_its_entry() {
        let message = |lists: &str| {
            let text = format!(r#"{{"kind":"uop-export","schemaVersion":1,{lists}}}"#);
            read(&Source::Text { text }).err().unwrap().message
        };
        let found = message(r#""projects":[{"name":"A","path":"/a"},{"name":"Shop"}]"#);
        assert_eq!(found, "Project 2 (Shop): missing field `path`.");
        let found = message(r#""projects":[],"services":[{"name":"Web","projectId":"shop"}]"#);
        assert_eq!(
            found,
            "Service 1 (Web): there is no project with the id “shop” in this."
        );
        let found = message(r#""services":[{"name":"Web"}]"#);
        assert!(
            found.starts_with("Service “Web”: Enter an address"),
            "{found}"
        );
        assert_eq!(message(r#""models":{}"#), "\"models\" has to be a list.");
        let bad =
            r#""projects":[{"name":"A","path":"/a","links":[{"name":"x","url":"file:///a"}]}]"#;
        assert!(message(bad).starts_with("Project “A”: Enter a link"));
        let twice =
            r#""projects":[{"id":1,"name":"A","path":"/a"},{"id":1,"name":"B","path":"/b"}]"#;
        assert!(message(twice).contains("another project has the id “1” too"));
    }
}
