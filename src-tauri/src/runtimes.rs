//! Which models are loaded right now. Only the servers that run them know, so each one
//! is asked. Nothing is started, and only this computer is asked.

use std::{
    collections::{HashMap, HashSet},
    fs,
    io::ErrorKind,
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr},
    path::PathBuf,
    sync::{Mutex, MutexGuard},
    thread,
    time::{Duration, Instant},
};

use serde::Serialize;
use serde_json::Value;
use uuid::Uuid;

use crate::{
    discover::is_part,
    models::Model,
    ports::{self, Listener},
    services::{self, Service},
};

/// Where the servers listen when nobody says otherwise: Ollama, LM Studio, llama.cpp,
/// vLLM and SGLang. One inside WSL can be missing from the list of ports of Windows.
const USUAL_PORTS: [u16; 5] = [11434, 1234, 8080, 8000, 30000];
/// Programs that can be such a server, or that pass on a port from WSL or a container.
const PROGRAMS: [&str; 9] = [
    "ollama",
    "lm studio",
    "lms",
    "llama",
    "vllm",
    "sglang",
    "python",
    "docker",
    "wsl",
];
/// Windows keeps retrying a closed local port, so do not wait for its answer.
const CONNECT_LIMIT: Duration = Duration::from_millis(400);
const ANSWER_LIMIT: Duration = Duration::from_secs(2);
/// Other servers write each question into their log, so they are left alone for a while.
const ASK_AGAIN: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub enum Runtime {
    Ollama,
    #[serde(rename = "LM Studio")]
    LmStudio,
    #[serde(rename = "llama.cpp")]
    LlamaCpp,
    #[serde(rename = "vLLM")]
    Vllm,
    #[serde(rename = "SGLang")]
    Sglang,
}

impl Runtime {
    fn takes(self, model: &Model) -> bool {
        let gguf = model.input.format.eq_ignore_ascii_case("gguf");
        match self {
            Self::Ollama | Self::LlamaCpp => gguf,
            Self::Vllm | Self::Sglang => !gguf,
            Self::LmStudio => true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Loaded {
    pub runtime: Runtime,
    pub port: u16,
    /// What the server calls it.
    pub name: String,
    /// The entry in UOP that it is, if that is certain.
    pub model_id: Option<Uuid>,
    /// Memory that it takes, and the part of it on the GPU. Only Ollama tells.
    pub memory_bytes: Option<u64>,
    pub gpu_bytes: Option<u64>,
    /// Such as `Q4_K_M`. Only Ollama and LM Studio tell.
    pub quantization: Option<String>,
    /// Where the server sees the file. Inside WSL or a container that is another path.
    #[serde(skip)]
    path: Option<String>,
}

/// An address and the process behind it, if the system tells.
type Place = (SocketAddr, Option<u32>);

/// What earlier questions showed.
#[derive(Default)]
struct Seen {
    /// Servers that run models.
    runtimes: HashSet<Place>,
    /// Something else, and when it was asked.
    others: HashMap<Place, Instant>,
}

#[derive(Debug, PartialEq)]
enum Answer {
    Models(Vec<Loaded>),
    SomethingElse,
    /// Nobody is there, or it is still starting.
    NotReady,
}

pub struct Runtimes {
    agent: ureq::Agent,
    seen: Mutex<Seen>,
}

impl Runtimes {
    pub fn new() -> Self {
        let config = ureq::Agent::config_builder()
            .timeout_connect(Some(CONNECT_LIMIT))
            .timeout_global(Some(ANSWER_LIMIT))
            .max_redirects(0)
            // A proxy would look for the address on its own computer.
            .proxy(None)
            .build();
        Self {
            agent: config.into(),
            seen: Mutex::default(),
        }
    }

    pub fn loaded(&self, models: &[Model], services: &[Service]) -> Vec<Loaded> {
        // Without the list, the usual ports are still worth a question.
        let listeners = ports::list().unwrap_or_default();
        let places = places(&listeners, &saved_ports(services));
        let mut all: Vec<Loaded> = thread::scope(|scope| {
            let asked: Vec<_> = places
                .into_iter()
                .filter(|place| self.is_worth_asking(place))
                .map(|place| (place, scope.spawn(move || self.ask(place.0))))
                .collect();
            asked
                .into_iter()
                .flat_map(|(place, answer)| {
                    let answer = answer.join().unwrap_or(Answer::SomethingElse);
                    self.remember(place, answer)
                })
                .collect()
        });
        for loaded in &mut all {
            loaded.model_id = entry_of(loaded, models).filter(|id| {
                let model = models.iter().find(|m| m.id == *id);
                model.is_some_and(|m| can_be(loaded, m))
            });
        }
        all
    }

    fn seen(&self) -> MutexGuard<'_, Seen> {
        self.seen.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn is_worth_asking(&self, place: &Place) -> bool {
        let others = &mut self.seen().others;
        others.retain(|_, asked| asked.elapsed() < ASK_AGAIN);
        !others.contains_key(place)
    }

    fn remember(&self, place: Place, answer: Answer) -> Vec<Loaded> {
        let mut seen = self.seen();
        match answer {
            Answer::Models(models) => {
                seen.runtimes.insert(place);
                return models;
            }
            // A server under load can fail to answer once.
            Answer::SomethingElse if !seen.runtimes.contains(&place) => {
                seen.others.insert(place, Instant::now());
            }
            _ => {}
        }
        vec![]
    }

    fn ask(&self, at: SocketAddr) -> Answer {
        let url = format!("http://{at}/v1/models");
        let listed = match self.agent.get(url).call() {
            Ok(mut answer) => answer.body_mut().read_json().ok(),
            // llama.cpp says so while it reads a model.
            Err(ureq::Error::StatusCode(503)) => return Answer::NotReady,
            Err(ureq::Error::Timeout(ureq::Timeout::Connect)) => return Answer::NotReady,
            Err(ureq::Error::Io(e)) if e.kind() == ErrorKind::ConnectionRefused => {
                return Answer::NotReady
            }
            Err(_) => None,
        };
        let models = listed.and_then(|listed| self.read(at, &listed));
        models.map_or(Answer::SomethingElse, Answer::Models)
    }

    /// `None` when it is no known server.
    fn read(&self, at: SocketAddr, listed: &Value) -> Option<Vec<Loaded>> {
        let get = |path: &str| -> Option<Value> {
            let mut answer = self.agent.get(format!("http://{at}{path}")).call().ok()?;
            answer.body_mut().read_json().ok()
        };
        // Ollama says `null` when it has no models at all.
        let listed = listed.get("data")?.as_array().cloned().unwrap_or_default();
        let owner = listed.first().and_then(|m| text(m, "owned_by"));
        let port = at.port();
        match owner.as_deref() {
            Some("llamacpp") => {
                let path = || text(&get("/props")?, "model_path");
                let several = listed.iter().any(|m| m.get("status").is_some());
                Some(read_llama_cpp(
                    port,
                    &listed,
                    if several { None } else { path() },
                ))
            }
            Some("vllm") => Some(read_vllm(port, &listed)),
            Some("sglang") => {
                let info = get("/model_info").or_else(|| get("/get_model_info"));
                let path = info.and_then(|i| text(&i, "model_path"));
                let first = listed.first().and_then(|m| text(m, "id"))?;
                Some(vec![loaded(Runtime::Sglang, port, first, path)])
            }
            // Asked for what it does not know, LM Studio writes an error into its log.
            Some("organization_owner") => get("/api/v1/models")
                .and_then(|answer| read_lm_studio(port, &answer))
                .or_else(|| read_older_lm_studio(port, &get("/api/v0/models")?)),
            _ => read_ollama(port, &get("/api/ps")?),
        }
    }
}

/// The ports of saved web addresses on this computer. A server can listen on any port.
fn saved_ports(services: &[Service]) -> Vec<u16> {
    let port = |service: &Service| {
        let url = services::parse_address(service.input.address.as_deref()?).ok()?;
        let host = url.host_str()?.trim_matches(['[', ']']);
        let is_local = host == "localhost" || host.parse::<IpAddr>().is_ok_and(|a| a.is_loopback());
        (is_local && url.scheme() == "http").then(|| url.port_or_known_default())?
    };
    services.iter().filter_map(port).collect()
}

/// Where to ask: the usual and the saved ports, and what the programs in question listen on.
fn places(listeners: &[Listener], saved: &[u16]) -> Vec<Place> {
    let ports = || USUAL_PORTS.iter().chain(saved).copied();
    let mut places: Vec<Place> = vec![];
    let relevant = listeners.iter().filter(|l| {
        let name = l.process_name.as_deref().unwrap_or_default().to_lowercase();
        ports().any(|p| p == l.port) || PROGRAMS.iter().any(|p| name.contains(p))
    });
    for listener in relevant {
        let address = match listener.address {
            IpAddr::V4(a) if a.is_unspecified() => Ipv4Addr::LOCALHOST.into(),
            IpAddr::V6(a) if a.is_unspecified() => Ipv6Addr::LOCALHOST.into(),
            other => other,
        };
        // One server often listens on several addresses. The list has IPv4 first.
        if places.iter().all(|(at, _)| at.port() != listener.port) {
            places.push(((address, listener.port).into(), listener.pid));
        }
    }
    for port in ports() {
        if places.iter().all(|(at, _)| at.port() != port) {
            places.push(((Ipv4Addr::LOCALHOST, port).into(), None));
        }
    }
    places
}

fn text(value: &Value, key: &str) -> Option<String> {
    let text = value.get(key)?.as_str()?.trim();
    (!text.is_empty()).then(|| text.to_owned())
}

fn loaded(runtime: Runtime, port: u16, name: String, path: Option<String>) -> Loaded {
    Loaded {
        runtime,
        port,
        name,
        model_id: None,
        memory_bytes: None,
        gpu_bytes: None,
        quantization: None,
        path,
    }
}

/// One server has one model, or a router lists many with the state of each.
fn read_llama_cpp(port: u16, listed: &[Value], path: Option<String>) -> Vec<Loaded> {
    let is_loaded = |m: &&Value| match m.pointer("/status/value").and_then(Value::as_str) {
        Some(state) => state == "loaded",
        None => true,
    };
    let names = listed.iter().filter(is_loaded);
    names
        .filter_map(|m| text(m, "id"))
        // Without a name of its own, a model is called by its path.
        .map(|id| {
            let path = path.clone().or_else(|| Some(id.clone()));
            loaded(Runtime::LlamaCpp, port, last_part(&id).to_owned(), path)
        })
        .filter(|m| !m.path.as_deref().is_some_and(is_of_ollama))
        .collect()
}

/// Ollama runs a llama.cpp server of its own for each model, and tells about them itself.
fn is_of_ollama(path: &str) -> bool {
    let mut parts = parts(path).rev();
    let file = parts.next().unwrap_or_default();
    file.starts_with("sha256-") && parts.next() == Some("blobs")
}

/// Adapters are listed too, with the model they belong to as their parent.
fn read_vllm(port: u16, listed: &[Value]) -> Vec<Loaded> {
    let models = listed.iter().filter(|m| text(m, "parent").is_none());
    models
        .filter_map(|m| {
            let id = text(m, "id")?;
            Some(loaded(
                Runtime::Vllm,
                port,
                last_part(&id).to_owned(),
                text(m, "root").or(Some(id)),
            ))
        })
        .collect()
}

fn read_ollama(port: u16, answer: &Value) -> Option<Vec<Loaded>> {
    let models = answer.get("models")?.as_array()?.iter();
    let read = models.filter_map(|m| {
        Some(Loaded {
            memory_bytes: m.get("size").and_then(Value::as_u64).filter(|n| *n > 0),
            gpu_bytes: m.get("size_vram").and_then(Value::as_u64),
            quantization: m.get("details").and_then(|d| text(d, "quantization_level")),
            ..loaded(Runtime::Ollama, port, text(m, "name")?, None)
        })
    });
    Some(read.collect())
}

fn read_lm_studio(port: u16, answer: &Value) -> Option<Vec<Loaded>> {
    let models = answer.get("models")?.as_array()?.iter();
    let in_memory = models.filter(|m| {
        let instances = m.get("loaded_instances").and_then(Value::as_array);
        instances.is_some_and(|i| !i.is_empty())
    });
    let read = in_memory.filter_map(|m| {
        let name = text(m, "display_name").or_else(|| text(m, "key"))?;
        Some(Loaded {
            quantization: m.get("quantization").and_then(|q| text(q, "name")),
            ..loaded(Runtime::LmStudio, port, name, text(m, "key"))
        })
    });
    Some(read.collect())
}

/// Before version 0.4.
fn read_older_lm_studio(port: u16, answer: &Value) -> Option<Vec<Loaded>> {
    let models = answer.get("data")?.as_array()?.iter();
    let in_memory = models.filter(|m| text(m, "state").as_deref() == Some("loaded"));
    let read = in_memory.filter_map(|m| {
        let id = text(m, "id")?;
        Some(Loaded {
            quantization: text(m, "quantization"),
            ..loaded(Runtime::LmStudio, port, id.clone(), Some(id))
        })
    });
    Some(read.collect())
}

fn parts(path: &str) -> impl DoubleEndedIterator<Item = &str> {
    path.split(['/', '\\']).filter(|p| !p.is_empty())
}

fn last_part(path: &str) -> &str {
    parts(path).next_back().unwrap_or(path)
}

/// The entry that a server means. The start of a path differs between Windows, WSL and
/// a container, so the end of it decides, and then the name. `None` if several fit.
fn entry_of(loaded: &Loaded, models: &[Model]) -> Option<Uuid> {
    let quantization = loaded
        .quantization
        .as_deref()
        .map(plain)
        .unwrap_or_default();
    let fitting = || {
        models.iter().filter(|m| {
            let own = plain(&m.input.quantization);
            let differs = !own.is_empty() && !quantization.is_empty() && own != quantization;
            loaded.runtime.takes(m) && !differs
        })
    };
    if let Some(path) = &loaded.path {
        // A model split into parts is saved as the folder that holds them.
        let in_parts = usize::from(is_part(last_part(path)));
        // WSL calls the drive `E:` just `e`, which tells copies on two drives apart.
        let same = |a: &str, b: &str| {
            a.trim_end_matches(':').to_lowercase() == b.trim_end_matches(':').to_lowercase()
        };
        let depth = |m: &Model| {
            let own = m.input.path.to_string_lossy().into_owned();
            let pairs = parts(path).rev().skip(in_parts).zip(parts(&own).rev());
            pairs.take_while(|(a, b)| same(a, b)).count()
        };
        let deepest = fitting().map(depth).max().unwrap_or(0);
        if deepest > 0 {
            return only(fitting().filter(|m| depth(m) == deepest));
        }
    }
    let names = [Some(loaded.name.as_str()), loaded.path.as_deref()];
    let names = names.into_iter().flatten().map(plain);
    // A file name often ends with the quantization.
    let wanted: Vec<String> = names
        .flat_map(|n| [format!("{n}{quantization}"), n])
        .collect();
    only(fitting().filter(|m| {
        let own = m.input.path.to_string_lossy();
        let stem = last_part(&own);
        wanted
            .iter()
            .any(|w| *w == plain(&m.input.name) || *w == plain(stem))
    }))
}

/// A path that exists on this computer is the very file, so another copy with the same
/// name is not meant. One from inside a container says nothing about that.
fn can_be(loaded: &Loaded, model: &Model) -> bool {
    let Some(file) = loaded.path.as_deref().and_then(here) else {
        return true;
    };
    // An entry can also be the folder that holds the file.
    fs::canonicalize(&model.input.path).is_ok_and(|entry| file.starts_with(entry))
}

/// The real path of what a server on this computer or in WSL has open.
fn here(path: &str) -> Option<PathBuf> {
    let path = if cfg!(windows) {
        windows_path(path).unwrap_or_else(|| path.into())
    } else {
        path.into()
    };
    path.is_absolute().then(|| fs::canonicalize(path).ok())?
}

/// WSL has the drives of Windows under `/mnt`.
fn windows_path(path: &str) -> Option<PathBuf> {
    let (drive, rest) = path.strip_prefix("/mnt/")?.split_once('/')?;
    let is_drive = drive.len() == 1 && drive.chars().all(|c| c.is_ascii_alphabetic());
    is_drive.then(|| format!("{drive}:\\{}", rest.replace('/', "\\")).into())
}

fn only<'a>(mut models: impl Iterator<Item = &'a Model>) -> Option<Uuid> {
    let first = models.next()?;
    models.next().is_none().then_some(first.id)
}

/// A name without what people and programs write differently.
fn plain(name: &str) -> String {
    let name = last_part(name).to_lowercase();
    let name = name.strip_suffix(":latest").unwrap_or(&name);
    let name = name.replace("gguf", "");
    name.chars().filter(|c| c.is_alphanumeric()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{models::ModelInput, services::ServiceInput};
    use serde_json::json;
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
        sync::{Arc, Mutex},
    };

    fn model(name: &str, path: &str, format: &str) -> Model {
        Model {
            id: Uuid::new_v4(),
            input: ModelInput {
                name: name.into(),
                path: path.into(),
                types: vec![],
                quantization: String::new(),
                format: format.into(),
            },
        }
    }

    /// A server that answers the given paths, and notes which were asked.
    fn server(answers: Vec<(&'static str, Value)>) -> (SocketAddr, Arc<Mutex<Vec<String>>>) {
        let socket = TcpListener::bind("127.0.0.1:0").unwrap();
        let at = socket.local_addr().unwrap();
        let asked = Arc::new(Mutex::new(vec![]));
        let log = asked.clone();
        thread::spawn(move || {
            for client in socket.incoming() {
                let mut client = client.unwrap();
                let mut lines = BufReader::new(client.try_clone().unwrap()).lines();
                let first = lines.next().unwrap().unwrap();
                while lines.next().is_some_and(|l| !l.unwrap().is_empty()) {}
                let path = first.split(' ').nth(1).unwrap().to_owned();
                let answer = answers.iter().find(|(p, _)| *p == path);
                let (status, body) = match answer {
                    Some((_, body)) => ("200 OK", body.to_string()),
                    None => ("404 Not Found", "{}".into()),
                };
                log.lock().unwrap().push(path);
                let length = body.len();
                let _ = write!(
                    client,
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n{body}"
                );
            }
        });
        (at, asked)
    }

    fn ask(answers: Vec<(&'static str, Value)>) -> Option<Vec<Loaded>> {
        match Runtimes::new().ask(server(answers).0) {
            Answer::Models(found) => Some(found),
            _ => None,
        }
    }

    fn names(answers: Vec<(&'static str, Value)>) -> Option<Vec<(Runtime, String)>> {
        Some(
            ask(answers)?
                .into_iter()
                .map(|l| (l.runtime, l.name))
                .collect(),
        )
    }

    #[test]
    fn each_server_tells_only_what_is_in_memory() {
        let ollama = |running: Value| {
            vec![
                (
                    "/v1/models",
                    json!({"data": [{"id": "a", "owned_by": "library"}]}),
                ),
                ("/api/ps", json!({ "models": running })),
            ]
        };
        assert_eq!(names(ollama(json!([]))), Some(vec![]));
        let running = json!([{"name": "qwen3:8b", "size": 6000, "size_vram": 4500}]);
        let found = ask(ollama(running)).unwrap().remove(0);
        assert_eq!(
            (found.runtime, found.name.as_str()),
            (Runtime::Ollama, "qwen3:8b")
        );
        assert_eq!(
            (found.memory_bytes, found.gpu_bytes),
            (Some(6000), Some(4500))
        );

        let of = |runtime, name: &str| Some(vec![(runtime, name.to_owned())]);
        let listed = json!({"data": [
            {"id": "x", "owned_by": "organization_owner"}, {"id": "y", "owned_by": "organization_owner"}
        ]});
        let newer = json!({"models": [
            {"key": "qwen/qwen3-8b", "display_name": "Qwen3 8B", "loaded_instances": [{"id": "1"}]},
            {"key": "other", "display_name": "Other", "loaded_instances": []}
        ]});
        // It answers every unknown path with an error, and not with a status.
        let unknown = json!({"error": "Unexpected endpoint"});
        assert_eq!(
            names(vec![
                ("/v1/models", listed.clone()),
                ("/api/v1/models", newer)
            ]),
            of(Runtime::LmStudio, "Qwen3 8B")
        );
        let older =
            json!({"data": [{"id": "x", "state": "loaded"}, {"id": "y", "state": "not-loaded"}]});
        assert_eq!(
            names(vec![
                ("/v1/models", listed),
                ("/api/v1/models", unknown),
                ("/api/v0/models", older)
            ]),
            of(Runtime::LmStudio, "x")
        );
        let router = json!({"data": [
            {"id": "a", "owned_by": "llamacpp", "status": {"value": "unloaded"}},
            {"id": "b", "owned_by": "llamacpp", "status": {"value": "loaded"}}
        ]});
        assert_eq!(
            names(vec![("/v1/models", router)]),
            of(Runtime::LlamaCpp, "b")
        );
        // The part of Ollama that runs the model, on a port of its own.
        let inner = json!({"data": [{"id": "sha256-aa", "owned_by": "llamacpp"}]});
        let props = json!({"model_path": r"C:\ollama\blobs\sha256-aa"});
        assert_eq!(
            names(vec![("/v1/models", inner), ("/props", props)]),
            Some(vec![])
        );
        // Another server with a list in the same form, such as a gateway to the internet.
        let gateway = json!({"data": [{"id": "gpt", "owned_by": "openai"}]});
        assert_eq!(names(vec![("/v1/models", gateway)]), None);
        assert_eq!(names(vec![]), None);
    }

    #[test]
    fn a_model_is_found_by_the_end_of_its_path() {
        let gguf = model(
            "Qwen3-8B",
            r"H:\Lab\models\gguf\qwen3-8b\Qwen3-8B-Q4_K_M.gguf",
            "GGUF",
        );
        let hf = model("Qwen3-8B", r"H:\Lab\models\hf\qwen3-8b-awq", "Safetensors");
        let small = model("qwen3:4b", r"C:\ollama\blobs\sha256-aa", "GGUF");
        let models = [gguf.clone(), hf.clone(), small.clone()];
        let find = |answers| {
            let found = ask(answers).unwrap().remove(0);
            entry_of(&found, &models)
        };
        let one = |owner: &str, root: Value| {
            (
                "/v1/models",
                json!({"data": [{"id": "qwen8b", "owned_by": owner, "root": root}]}),
            )
        };
        // Seen from WSL, from a container, and from Windows.
        for path in [
            "/mnt/h/lab/models/gguf/qwen3-8b/Qwen3-8B-Q4_K_M.gguf",
            "/weights/Qwen3-8B-Q4_K_M.gguf",
            r"H:\Lab\models\gguf\qwen3-8b\Qwen3-8B-Q4_K_M.gguf",
        ] {
            let props = ("/props", json!({ "model_path": path }));
            assert_eq!(
                find(vec![one("llamacpp", Value::Null), props]),
                Some(gguf.id)
            );
        }
        let path = json!("/mnt/h/Lab/models/hf/qwen3-8b-awq");
        assert_eq!(find(vec![one("vllm", path.clone())]), Some(hf.id));
        let info = ("/model_info", json!({ "model_path": path }));
        assert_eq!(find(vec![one("sglang", Value::Null), info]), Some(hf.id));
        // A container that says nothing about where its files come from.
        assert_eq!(find(vec![one("vllm", json!("/weights"))]), None);

        let running = |name: &str| loaded(Runtime::Ollama, 1, name.into(), None);
        assert_eq!(entry_of(&running("qwen3:4b"), &models), Some(small.id));
        assert_eq!(
            entry_of(&running("qwen3-8b:latest"), &models),
            Some(gguf.id)
        );
        let twice = [gguf.clone(), model("Qwen3 8B", "/b.gguf", "GGUF")];
        assert_eq!(entry_of(&running("qwen3-8b"), &twice), None);

        // The same file on two drives, and a model in parts.
        let on = |drive: &str| model("Big", &format!(r"{drive}:\Lab\big\Big-Q4.gguf"), "GGUF");
        let copies = [on("E"), on("H"), model("Huge", r"E:\Lab\huge\Q4", "GGUF")];
        let at = |path: &str| {
            let running = loaded(Runtime::LlamaCpp, 1, "a".into(), Some(path.into()));
            entry_of(&running, &copies)
        };
        assert_eq!(at("/mnt/h/Lab/big/Big-Q4.gguf"), Some(copies[1].id));
        assert_eq!(at(r"E:\Lab\big\Big-Q4.gguf"), Some(copies[0].id));
        assert_eq!(at("/weights/Big-Q4.gguf"), None);
        let part = "/mnt/e/Lab/huge/Q4/Huge-Q4-00001-of-00003.gguf";
        assert_eq!(at(part), Some(copies[2].id));

        let mut quantized = gguf.clone();
        quantized.input.name = "My favourite".into();
        quantized.input.quantization = "Q4_K_M".into();
        let find = |name: &str, quantization: &str| {
            let quantization = Some(quantization.to_owned());
            let running = Loaded {
                quantization,
                ..running(name)
            };
            entry_of(&running, std::slice::from_ref(&quantized))
        };
        assert_eq!(find("qwen3:8b", "Q4_K_M"), Some(gguf.id));
        assert_eq!(
            find("hf.co/someone/Qwen3-8B-GGUF:Q4_K_M", "Q4_K_M"),
            Some(gguf.id)
        );
        assert_eq!(find("my-favourite", "Q8_0"), None);
    }

    #[test]
    fn a_file_with_the_same_name_elsewhere_is_not_the_entry() {
        let dir = tempfile::tempdir().unwrap();
        let file = |folder: &str| {
            let folder = dir.path().join(folder);
            fs::create_dir(&folder).unwrap();
            let file = folder.join("model.gguf");
            fs::write(&file, "").unwrap();
            file.to_string_lossy().into_owned()
        };
        let (old, new) = (file("old"), file("new"));
        let entry = model("Model", &old, "GGUF");
        let running = |path: &str| {
            let name = "model.gguf".to_owned();
            loaded(Runtime::LlamaCpp, 8080, name, Some(path.into()))
        };
        assert!(can_be(&running(&old), &entry));
        assert!(!can_be(&running(&new), &entry));
        // The folder that holds the file, and a path inside a container.
        let folder = model("Model", &dir.path().join("new").to_string_lossy(), "GGUF");
        assert!(can_be(&running(&new), &folder));
        assert!(can_be(&running("/weights/model.gguf"), &entry));

        assert_eq!(
            windows_path("/mnt/e/LLM-Lab/a.gguf"),
            Some("e:\\LLM-Lab\\a.gguf".into())
        );
        assert_eq!(windows_path("/mnt/models/a.gguf"), None);
    }

    #[test]
    fn other_programs_are_not_asked_over_and_over() {
        let (at, asked) = server(vec![]);
        let runtimes = Runtimes::new();
        let place = (at, Some(1));
        assert!(runtimes.is_worth_asking(&place));
        assert_eq!(runtimes.ask(at), Answer::SomethingElse);
        runtimes.remember(place, Answer::SomethingElse);
        assert!(!runtimes.is_worth_asking(&place));
        // Another program on the same port is a new question.
        assert!(runtimes.is_worth_asking(&(at, Some(2))));
        assert_eq!(*asked.lock().unwrap(), ["/v1/models"]);

        // One that runs models is asked again after a missed answer, and so is a closed port.
        let server = (at, Some(3));
        runtimes.remember(server, Answer::Models(vec![]));
        runtimes.remember(server, Answer::SomethingElse);
        assert!(runtimes.is_worth_asking(&server));
        let free = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap();
        assert_eq!(runtimes.ask(free), Answer::NotReady);
        runtimes.remember((free, None), Answer::NotReady);
        assert!(runtimes.is_worth_asking(&(free, None)));
    }

    #[test]
    fn only_likely_programs_are_asked() {
        let listener = |port, address: &str, name: &str| Listener {
            port,
            address: address.parse().unwrap(),
            pid: Some(7),
            process_name: Some(name.into()),
        };
        let listeners = [
            listener(5432, "127.0.0.1", "postgres.exe"),
            listener(8081, "0.0.0.0", "llama-server.exe"),
            listener(8081, "::", "llama-server.exe"),
            listener(9000, "::1", "wslrelay.exe"),
        ];
        let found = places(&listeners, &[9100, 8081]);
        let text: Vec<String> = found.iter().map(|(at, _)| at.to_string()).collect();
        assert_eq!(text[..2], ["127.0.0.1:8081", "[::1]:9000"]);
        assert_eq!(text.len(), 3 + USUAL_PORTS.len());

        let service = |address: &str| Service {
            id: Uuid::new_v4(),
            input: ServiceInput {
                name: "a".into(),
                project_id: None,
                address: Some(address.into()),
                launch: None,
            },
        };
        let services = [
            "http://localhost:9100/",
            "http://[::1]:9200",
            "https://example.com",
            "tcp://127.0.0.1:27821",
        ];
        assert_eq!(saved_ports(&services.map(service)), [9100, 9200]);
    }
}
