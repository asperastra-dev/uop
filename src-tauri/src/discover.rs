//! Looks through a folder for projects or models that could be added.

use std::{
    collections::HashSet,
    ffi::OsStr,
    fs,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

use serde::Serialize;
use serde_json::Value;

use crate::{
    error::{AppError, Result},
    scan::NOT_DATED,
};

const TIME_LIMIT: Duration = Duration::from_secs(20);
const PROJECT_DEPTH: usize = 3;
const MODEL_DEPTH: usize = 7;

/// Files that mark the root of a project, the most telling first.
const PROJECT_FILES: &[(&str, &str)] = &[
    ("Cargo.toml", "Rust"),
    ("package.json", "Node.js"),
    ("deno.json", "Deno"),
    ("pyproject.toml", "Python"),
    ("requirements.txt", "Python"),
    ("setup.py", "Python"),
    ("go.mod", "Go"),
    ("pom.xml", "Java"),
    ("build.gradle", "Gradle"),
    ("build.gradle.kts", "Gradle"),
    ("composer.json", "PHP"),
    ("Gemfile", "Ruby"),
    ("pubspec.yaml", "Flutter"),
    ("project.godot", "Godot"),
    ("CMakeLists.txt", "C++"),
    (".git", "Git"),
];
const PROJECT_EXTENSIONS: &[(&str, &str)] = &[
    ("sln", ".NET"),
    ("slnx", ".NET"),
    ("csproj", ".NET"),
    ("uproject", "Unreal"),
    ("ipynb", "Jupyter"),
];
const COMPOSE_FILES: &[&str] = &[
    "compose.yaml",
    "compose.yml",
    "docker-compose.yaml",
    "docker-compose.yml",
];
/// The lock file tells which one a project uses.
const PACKAGE_MANAGERS: &[(&str, &str)] = &[
    ("pnpm-lock.yaml", "pnpm"),
    ("yarn.lock", "yarn"),
    ("bun.lock", "bun"),
    ("bun.lockb", "bun"),
];
const MODEL_EXTENSIONS: &[&str] = &["gguf", "ggml", "safetensors", "onnx", "pt", "pth"];

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found<T> {
    pub items: Vec<T>,
    /// The search ran out of time, so there may be more.
    pub stopped_early: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundProject {
    pub path: PathBuf,
    /// What it is made with. `None` for a plain folder that might be a project.
    pub kind: Option<&'static str>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundService {
    /// `None` for the folder of the project itself.
    pub folder: Option<PathBuf>,
    pub program: String,
    pub args: Vec<String>,
    pub stop_args: Vec<String>,
    /// Where it probably answers, when its command or framework tells.
    pub port: Option<u16>,
    pub kind: &'static str,
    /// False while its packages are not installed, so it could not start.
    pub ready: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundModel {
    pub path: PathBuf,
    /// Empty where only the file name could tell, which the interface reads.
    pub name: String,
    pub quantization: String,
    pub format: String,
    /// `None` for a folder.
    pub size_bytes: Option<u64>,
}

struct Entry {
    path: PathBuf,
    name: String,
    is_dir: bool,
}

/// Links are left out, so a search cannot leave the folder or run in circles.
fn entries(dir: &Path) -> Vec<Entry> {
    let mut all: Vec<Entry> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let kind = e.file_type().ok().filter(|k| !k.is_symlink())?;
            Some(Entry {
                path: e.path(),
                name: e.file_name().to_string_lossy().into_owned(),
                is_dir: kind.is_dir(),
            })
        })
        .collect();
    all.sort_by_key(|e| e.name.to_lowercase());
    all
}

fn check_root(root: &Path) -> Result<()> {
    if !root.is_absolute() || !root.is_dir() {
        return Err(AppError::invalid(
            "This folder does not exist or is not a full path.",
        ));
    }
    Ok(())
}

pub fn projects(root: &Path) -> Result<Found<FoundProject>> {
    check_root(root)?;
    let deadline = Instant::now() + TIME_LIMIT;
    let mut items = vec![];
    let children = entries(root);
    if let Some(kind) = project_kind(&children) {
        items.push(FoundProject {
            path: root.to_path_buf(),
            kind: Some(kind),
        });
    }
    for child in children.iter().filter(|e| may_hold_projects(e)) {
        let before = items.len();
        find_projects(&child.path, PROJECT_DEPTH - 1, deadline, &mut items);
        if items.len() == before {
            items.push(FoundProject {
                path: child.path.clone(),
                kind: None,
            });
        }
    }
    Ok(Found {
        items,
        stopped_early: Instant::now() >= deadline,
    })
}

fn find_projects(dir: &Path, depth: usize, deadline: Instant, items: &mut Vec<FoundProject>) {
    if Instant::now() >= deadline {
        return;
    }
    let children = entries(dir);
    // Folders inside a project belong to it.
    if let Some(kind) = project_kind(&children) {
        items.push(FoundProject {
            path: dir.to_path_buf(),
            kind: Some(kind),
        });
    } else if depth > 0 {
        for child in children.iter().filter(|e| may_hold_projects(e)) {
            find_projects(&child.path, depth - 1, deadline, items);
        }
    }
}

fn may_hold_projects(entry: &Entry) -> bool {
    entry.is_dir
        && !entry.name.starts_with(['.', '$'])
        && !NOT_DATED.iter().any(|n| entry.name.eq_ignore_ascii_case(n))
}

fn project_kind(children: &[Entry]) -> Option<&'static str> {
    let named = |name: &str| children.iter().any(|e| e.name == name);
    let ending = |ext: &str| children.iter().any(|e| !e.is_dir && has_extension(e, ext));
    let by_name = PROJECT_FILES.iter().filter(|(n, _)| *n != ".git");
    by_name
        .filter(|(n, _)| named(n))
        .chain(PROJECT_EXTENSIONS.iter().filter(|(x, _)| ending(x)))
        .chain(
            PROJECT_FILES
                .iter()
                .filter(|(n, _)| *n == ".git" && named(n)),
        )
        .map(|(_, kind)| *kind)
        .next()
}

fn has_extension(entry: &Entry, extension: &str) -> bool {
    entry
        .path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case(extension))
}

/// Services that the files of a project tell how to start. Looks in its folder and
/// one level below, where the parts of a project usually are.
pub fn services(project: &Path) -> Vec<FoundService> {
    let children = entries(project);
    let mut found = services_in(project, &children, None);
    for child in children.iter().filter(|e| may_hold_projects(e)) {
        found.extend(services_in(&child.path, &entries(&child.path), Some(child)));
    }
    found
}

fn services_in(dir: &Path, children: &[Entry], part: Option<&Entry>) -> Vec<FoundService> {
    let has = |name: &str| children.iter().any(|e| e.name == name);
    let service = |program: &str, args: &[&str], kind| FoundService {
        folder: part.map(|p| p.path.clone()),
        program: program.into(),
        args: args.iter().map(|a| a.to_string()).collect(),
        stop_args: vec![],
        port: None,
        kind,
        ready: true,
    };
    let mut found = vec![];
    if COMPOSE_FILES.iter().any(|name| has(name)) {
        found.push(FoundService {
            // The containers belong to Docker, so ending the command would leave them running.
            stop_args: vec!["compose".into(), "stop".into()],
            ..service("docker", &["compose", "up", "--build"], "Docker Compose")
        });
    }
    let package = has("package.json").then(|| read_json(&dir.join("package.json")));
    if let Some(package) = package.flatten() {
        let script = |name: &str| package["scripts"][name].as_str();
        let manager = PACKAGE_MANAGERS.iter().find(|(lock, _)| has(lock));
        let manager = manager.map_or("npm", |(_, name)| name);
        let ready = has("node_modules");
        if script("tauri").is_some() {
            found.push(FoundService {
                ready,
                ..service(manager, &["run", "tauri", "dev"], "Tauri app")
            });
        } else if let Some((name, command)) =
            ["dev", "start"].iter().find_map(|n| Some((*n, script(n)?)))
        {
            found.push(FoundService {
                port: port_of(command),
                ready,
                ..service(manager, &["run", name], "Node.js")
            });
        }
    }
    found
}

fn read_json(path: &Path) -> Option<Value> {
    // Both kinds of file are short. Anything large is not one of them.
    let small = fs::metadata(path).ok()?.len() < 1024 * 1024;
    serde_json::from_slice(&small.then(|| fs::read(path).ok())??).ok()
}

/// The port a development server listens on, from its command or its usual one.
fn port_of(command: &str) -> Option<u16> {
    let words: Vec<&str> = command.split([' ', '=']).collect();
    let named = words
        .windows(2)
        .find(|w| ["--port", "-p"].contains(&w[0]))
        .and_then(|w| w[1].parse().ok());
    named.or_else(|| {
        let usual = |name: &str, port| words.contains(&name).then_some(port);
        usual("next", 3000)
            .or(usual("vinext", 3000))
            .or(usual("vite", 5173))
            .or(usual("astro", 4321))
    })
}

pub fn models(root: &Path) -> Result<Found<FoundModel>> {
    check_root(root)?;
    let deadline = Instant::now() + TIME_LIMIT;
    let mut items = vec![];
    find_models(root, MODEL_DEPTH, deadline, &mut items);
    Ok(Found {
        items,
        stopped_early: Instant::now() >= deadline,
    })
}

fn find_models(dir: &Path, depth: usize, deadline: Instant, items: &mut Vec<FoundModel>) {
    if Instant::now() >= deadline {
        return;
    }
    // The Hugging Face cache keeps one model in several folders joined by links.
    if let Some(name) = file_name(dir).strip_prefix("models--") {
        items.push(FoundModel {
            path: dir.to_path_buf(),
            name: name.rsplit("--").next().unwrap_or(name).to_owned(),
            ..FoundModel::default()
        });
        return;
    }
    let children = entries(dir);
    let has = |name: &str| children.iter().any(|e| e.name == name);
    if has("blobs") && OLLAMA_MANIFESTS.iter().any(|m| has(m)) {
        find_ollama_models(dir, items);
        return;
    }
    let files: Vec<&Entry> = children
        .iter()
        .filter(|e| !e.is_dir && MODEL_EXTENSIONS.iter().any(|x| has_extension(e, x)))
        // Picture input for the model next to it, not a model of its own.
        .filter(|e| !e.name.to_lowercase().starts_with("mmproj"))
        .collect();
    let weights = files.iter().any(|e| has_extension(e, "safetensors"));
    if weights && has("config.json") {
        items.push(FoundModel {
            path: dir.to_path_buf(),
            format: "Safetensors".into(),
            ..FoundModel::default()
        });
        return;
    }
    // A model split into parts is the folder that holds them.
    if let Some(part) = files.iter().find(|e| is_part(&e.name)) {
        items.push(FoundModel {
            path: dir.to_path_buf(),
            format: extension_of(&part.path).to_uppercase(),
            ..FoundModel::default()
        });
    }
    for file in files.iter().filter(|e| !is_part(&e.name)) {
        items.push(FoundModel {
            path: file.path.clone(),
            size_bytes: fs::metadata(&file.path).ok().map(|m| m.len()),
            ..FoundModel::default()
        });
    }
    if depth > 0 {
        for child in children.iter().filter(|e| {
            e.is_dir
                && !NOT_DATED.iter().any(|n| {
                    // People do keep models in .cache, unlike in the other tool folders.
                    *n != ".cache" && e.name.eq_ignore_ascii_case(n)
                })
        }) {
            find_models(&child.path, depth - 1, deadline, items);
        }
    }
}

fn file_name(path: &Path) -> String {
    let name = path.file_name().unwrap_or(OsStr::new(""));
    name.to_string_lossy().into_owned()
}

fn extension_of(path: &Path) -> String {
    let extension = path.extension().unwrap_or(OsStr::new(""));
    extension.to_string_lossy().into_owned()
}

/// Whether a name says it is one of several parts, as in `x-00001-of-00003.gguf`.
pub fn is_part(name: &str) -> bool {
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    stem.rsplit_once("-of-").is_some_and(|(start, total)| {
        digits(total) && start.rsplit_once('-').is_some_and(|(_, n)| digits(n))
    })
}

/// Newer versions of Ollama use the second folder, and leave older models in the first.
const OLLAMA_MANIFESTS: [&str; 2] = ["manifests", "manifests-v2"];

/// Ollama names its files by checksum. The manifests say which model is which.
fn find_ollama_models(store: &Path, items: &mut Vec<FoundModel>) {
    let mut seen: HashSet<PathBuf> = HashSet::new();
    let mut pending = OLLAMA_MANIFESTS.map(|m| store.join(m)).to_vec();
    while let Some(dir) = pending.pop() {
        for entry in entries(&dir).into_iter().chain(links_to_blobs(store, &dir)) {
            if entry.is_dir {
                pending.push(entry.path);
            } else if let Some(model) = read_ollama_manifest(store, &dir, &entry) {
                // Two tags can stand for the same file.
                if seen.insert(model.path.clone()) {
                    items.push(model);
                }
            }
        }
    }
    items.sort_by(|a, b| a.name.cmp(&b.name));
}

/// Outside Windows, the newer manifests are links into the folder with the blobs.
fn links_to_blobs(store: &Path, dir: &Path) -> Vec<Entry> {
    let Ok(blobs) = store.join("blobs").canonicalize() else {
        return vec![];
    };
    let mut links: Vec<Entry> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|k| k.is_symlink()))
        .filter(|e| {
            let target = e.path().canonicalize();
            target.is_ok_and(|t| t.starts_with(&blobs) && t.is_file())
        })
        .map(|e| Entry {
            path: e.path(),
            name: e.file_name().to_string_lossy().into_owned(),
            is_dir: false,
        })
        .collect();
    links.sort_by_key(|e| e.name.to_lowercase());
    links
}

fn read_ollama_manifest(store: &Path, dir: &Path, entry: &Entry) -> Option<FoundModel> {
    let blob = |layer: &Value| -> Option<PathBuf> {
        let digest = layer.get("digest")?.as_str()?;
        let hash = digest.strip_prefix("sha256:")?;
        // It becomes a path, so it must be nothing but a checksum.
        let valid = hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit());
        valid.then(|| store.join("blobs").join(format!("sha256-{hash}")))
    };
    let model_layer = |manifest: &Value| -> Option<Value> {
        let layers = manifest.get("layers")?.as_array()?;
        let is_model = |l: &&Value| {
            l.get("mediaType").and_then(Value::as_str) == Some("application/vnd.ollama.image.model")
        };
        layers.iter().find(is_model).cloned()
    };
    let named = read_json(&entry.path)?;
    // One name can stand for several builds of a model, each with its own manifest.
    let builds = named.get("manifests").and_then(Value::as_array);
    let (manifest, layer) = match builds {
        Some(builds) => builds.iter().find_map(|b| {
            let manifest = read_json(&blob(b)?)?;
            let layer = model_layer(&manifest)?;
            Some((manifest, layer))
        })?,
        None => {
            let layer = model_layer(&named)?;
            (named, layer)
        }
    };
    let path = blob(&layer)?;
    let size = fs::metadata(&path).ok()?.len();
    let config = manifest
        .get("config")
        .and_then(blob)
        .and_then(|p| read_json(&p));
    let text = |key: &str| {
        let value = config.as_ref().and_then(|c| c.get(key)?.as_str());
        value.unwrap_or_default().to_owned()
    };
    Some(FoundModel {
        path,
        name: format!("{}:{}", file_name(dir), entry.name),
        quantization: text("file_type"),
        format: text("model_format").to_uppercase(),
        size_bytes: Some(size),
    })
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Place {
    pub name: &'static str,
    pub path: PathBuf,
}

/// Where common programs keep their models, as far as the folders exist.
pub fn model_places(home: &Path) -> Vec<Place> {
    // Joined piece by piece, so Windows gets its own separators.
    let in_home = |place: &str| place.split('/').fold(home.to_path_buf(), |p, s| p.join(s));
    // The path of the last one is where the Linux installer of Ollama puts models.
    let ollama = std::env::var_os("OLLAMA_MODELS").map(PathBuf::from);
    let mut places: Vec<Place> = [
        (
            "Ollama",
            ollama.unwrap_or_else(|| in_home(".ollama/models")),
        ),
        ("LM Studio", in_home(".lmstudio/models")),
        ("LM Studio", in_home(".cache/lm-studio/models")),
        ("Hugging Face", in_home(".cache/huggingface/hub")),
        ("Ollama", PathBuf::from("/usr/share/ollama/.ollama/models")),
    ]
    .into_iter()
    .map(|(name, path)| Place { name, path })
    .collect();
    places.retain(|p| p.path.is_absolute() && p.path.is_dir());
    places
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(root: &Path, files: &[&str]) {
        for file in files {
            let path = root.join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, "data").unwrap();
        }
    }

    #[test]
    fn finds_services_in_a_project_and_its_parts() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        write(
            root,
            &[
                "compose.yml",
                "web/node_modules/x/index.js",
                "web/pnpm-lock.yaml",
            ],
        );
        write(
            root,
            &[
                "node_modules/y/package.json",
                "docs/readme.md",
                "bad/package.json",
            ],
        );
        let dev = r#"{"scripts":{"dev":"vite --port 4000","start":"node ."}}"#;
        fs::write(root.join("web/package.json"), dev).unwrap();
        fs::write(
            root.join("package.json"),
            r#"{"scripts":{"start":"next start"}}"#,
        )
        .unwrap();
        let found = services(root);
        let lines: Vec<_> = found
            .iter()
            .map(|s| {
                (
                    format!("{} {}", s.program, s.args.join(" ")),
                    s.port,
                    s.ready,
                )
            })
            .collect();
        assert_eq!(
            lines,
            [
                ("docker compose up --build".to_string(), None, true),
                ("npm run start".to_string(), Some(3000), true),
                ("pnpm run dev".to_string(), Some(4000), true),
            ]
        );
        assert_eq!(found[0].stop_args, ["compose", "stop"]);
        assert_eq!(found[2].folder, Some(root.join("web")));
        assert!(services(&root.join("gone")).is_empty());
    }

    #[test]
    fn finds_projects_but_not_what_is_inside_them() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            &[
                "môj web/package.json",
                "môj web/.git/HEAD",
                "môj web/packages/ui/package.json",
                "môj web/node_modules/x/package.json",
                "clients/acme/api/pyproject.toml",
                "tool/.git/HEAD",
                "photos/a.jpg",
                "node_modules/y/package.json",
                ".hidden/package.json",
            ],
        );
        let found = projects(dir.path()).unwrap();
        let list: Vec<_> = found
            .items
            .iter()
            .map(|p| (p.path.strip_prefix(dir.path()).unwrap().to_owned(), p.kind))
            .collect();
        assert_eq!(
            list,
            [
                (
                    Path::new("clients").join("acme").join("api"),
                    Some("Python")
                ),
                ("môj web".into(), Some("Node.js")),
                ("photos".into(), None),
                ("tool".into(), Some("Git")),
            ]
        );
        assert!(!found.stopped_early);
        assert_eq!(
            projects(&dir.path().join("gone")).unwrap_err().code,
            "invalid"
        );
    }

    #[test]
    fn finds_single_split_and_folder_models() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            &[
                "one/qwen-Q4_K_M.gguf",
                "one/mmproj-qwen.gguf",
                "split/big-00001-of-00002.gguf",
                "split/big-00002-of-00002.gguf",
                "hf/config.json",
                "hf/model-00001-of-00002.safetensors",
                "hub/models--org--tiny-llm/blobs/abc",
                "notes.txt",
            ],
        );
        let found = models(dir.path()).unwrap().items;
        let paths: Vec<_> = found
            .iter()
            .map(|m| m.path.strip_prefix(dir.path()).unwrap().to_owned())
            .collect();
        let hub = Path::new("hub").join("models--org--tiny-llm");
        let one = Path::new("one").join("qwen-Q4_K_M.gguf");
        assert_eq!(paths, ["hf".into(), hub, one, PathBuf::from("split")]);
        assert_eq!(found[1].name, "tiny-llm");
        assert_eq!(found[2].size_bytes, Some(4));
        assert_eq!(found[3].format, "GGUF");
    }

    #[test]
    fn reads_the_names_ollama_gives() {
        let dir = tempfile::tempdir().unwrap();
        let (model, config) = ("a".repeat(64), "b".repeat(64));
        write(dir.path(), &[&format!("blobs/sha256-{model}")]);
        fs::write(
            dir.path().join(format!("blobs/sha256-{config}")),
            r#"{"model_format":"gguf","file_type":"Q4_K_M"}"#,
        )
        .unwrap();
        let manifests = dir
            .path()
            .join("manifests/registry.ollama.ai/library/qwen3");
        fs::create_dir_all(&manifests).unwrap();
        let manifest = |digest: &str| {
            format!(
                r#"{{"config":{{"digest":"sha256:{config}"}},"layers":[
                {{"mediaType":"application/vnd.ollama.image.model","digest":"sha256:{digest}"}}]}}"#
            )
        };
        fs::write(manifests.join("8b"), manifest(&model)).unwrap();
        fs::write(manifests.join("latest"), manifest(&model)).unwrap();
        fs::write(manifests.join("odd"), manifest("../../secret")).unwrap();
        let found = models(dir.path()).unwrap().items;
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, "qwen3:8b");
        assert_eq!(found[0].quantization, "Q4_K_M");
        assert_eq!(found[0].format, "GGUF");
        assert_eq!(found[0].size_bytes, Some(4));
    }

    #[test]
    fn reads_the_newer_ollama_folder() {
        let dir = tempfile::tempdir().unwrap();
        let blob = |c: &str| format!("blobs/sha256-{}", c.repeat(64));
        write(dir.path(), &[&blob("a"), &blob("b")]);
        let manifest = |c: &str| {
            let digest = c.repeat(64);
            format!(
                r#"{{"layers":[{{"mediaType":"application/vnd.ollama.image.model","digest":"sha256:{digest}"}}]}}"#
            )
        };
        let list = format!(
            r#"{{"manifests":[{{"digest":"sha256:{}"}},{{"digest":"sha256:{}"}}]}}"#,
            "e".repeat(64),
            "c".repeat(64)
        );
        fs::write(dir.path().join(blob("c")), manifest("b")).unwrap();
        let old = dir
            .path()
            .join("manifests/registry.ollama.ai/library/qwen3.5");
        let new = dir.path().join("manifests-v2/ollama.com/library/qwen3.5");
        fs::create_dir_all(&old).unwrap();
        fs::create_dir_all(&new).unwrap();
        // The same model in both folders counts once.
        fs::write(old.join("4b"), manifest("a")).unwrap();
        fs::write(new.join("4b"), manifest("a")).unwrap();
        fs::write(new.join("9b"), list).unwrap();
        let names =
            |found: Vec<FoundModel>| -> Vec<String> { found.into_iter().map(|m| m.name).collect() };
        assert_eq!(
            names(models(dir.path()).unwrap().items),
            ["qwen3.5:4b", "qwen3.5:9b"]
        );

        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            write(dir.path(), &[&blob("d")]);
            fs::write(dir.path().join(blob("f")), manifest("d")).unwrap();
            symlink(dir.path().join(blob("f")), new.join("linked")).unwrap();
            let outside = tempfile::NamedTempFile::new().unwrap();
            fs::write(outside.path(), manifest("d")).unwrap();
            symlink(outside.path(), new.join("outside")).unwrap();
            let found = names(models(dir.path()).unwrap().items);
            assert_eq!(found, ["qwen3.5:4b", "qwen3.5:9b", "qwen3.5:linked"]);
        }
    }
}
