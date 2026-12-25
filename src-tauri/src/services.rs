use std::{
    collections::HashSet,
    net::{TcpStream, ToSocketAddrs},
    path::{Path, PathBuf},
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::Url;
use uuid::Uuid;

use crate::{
    entries::{Entries, Entry},
    error::{AppError, Result},
    paths,
    projects::Project,
};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Service {
    pub id: Uuid,
    #[serde(flatten)]
    pub input: ServiceInput,
}

/// Has an address, a command, or both.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceInput {
    pub name: String,
    #[serde(default)]
    pub project_id: Option<Uuid>,
    #[serde(default)]
    pub address: Option<String>,
    #[serde(default)]
    pub launch: Option<LaunchSettings>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchSettings {
    /// A name to look up like a terminal does, or a path.
    pub program: String,
    #[serde(default)]
    pub args: Vec<String>,
    /// Arguments for the same program that end what it leaves running elsewhere, such
    /// as the containers of `docker compose up`. Empty when ending the process is enough.
    #[serde(default)]
    pub stop_args: Vec<String>,
    /// The project's folder when empty, or the home folder without a project.
    #[serde(default)]
    pub working_directory: Option<PathBuf>,
    /// Added to the variables that UOP itself has.
    #[serde(default)]
    pub env: Vec<Variable>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Variable {
    pub name: String,
    #[serde(default)]
    pub value: String,
}

impl Entry for Service {
    const NOUN: &'static str = "service";
    fn id(&self) -> Uuid {
        self.id
    }
}

pub struct Services(Entries<Service>);

impl std::ops::Deref for Services {
    type Target = Entries<Service>;
    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl Services {
    pub fn new(data_dir: &Path) -> Self {
        Self(Entries::new(data_dir.join("services.json")))
    }

    /// Adds a service when `id` is `None`, otherwise changes that service.
    pub fn save(&self, id: Option<Uuid>, input: ServiceInput) -> Result<Service> {
        let input = clean(input)?;
        self.put(id, |id, before, _| {
            let folder = |i: &ServiceInput| i.launch.as_ref()?.working_directory.clone();
            let before = before.and_then(|s| folder(&s.input));
            // A folder that went missing later must not block other edits.
            if let Some(dir) = folder(&input).filter(|dir| before.as_ref() != Some(dir)) {
                if !dir.is_absolute() || !dir.is_dir() {
                    return Err(AppError::invalid(
                        "The working folder does not exist or is not a full path.",
                    ));
                }
            }
            Ok(Service { id, input })
        })
    }

    /// Adds the services that are not here yet and returns them.
    pub fn import(&self, incoming: Vec<Service>) -> Result<Vec<Service>> {
        self.merge(incoming, is_same)
    }

    /// Those of the services that an import would add.
    pub fn to_import(&self, incoming: Vec<Service>) -> Result<Vec<Service>> {
        self.missing(incoming, is_same)
    }

    pub fn of_project(&self, project: Uuid) -> Result<Vec<Service>> {
        let mut services = self.list()?;
        services.retain(|s| s.input.project_id == Some(project));
        Ok(services)
    }

    /// Removes the services of a project that is about to go, or keeps them as
    /// standalone ones. If `then` fails, they are back as they were.
    pub fn release(
        &self,
        project: &Project,
        remove: bool,
        then: impl FnOnce() -> Result<()>,
    ) -> Result<()> {
        let before = self.list()?;
        let linked = |s: &Service| s.input.project_id == Some(project.id);
        if !before.iter().any(linked) {
            return then();
        }
        self.file().update(|services| {
            if remove {
                services.retain(|s| !linked(s));
            }
            for service in services.iter_mut().filter(|s| linked(s)) {
                service.input.project_id = None;
                // It started in the folder of the project, and has to go on doing so.
                if let Some(launch) = &mut service.input.launch {
                    let folder = &mut launch.working_directory;
                    folder.get_or_insert_with(|| project.path.clone());
                }
            }
            Ok(())
        })?;
        then().map_err(|error| {
            let restored = self.file().update(|services| {
                *services = before;
                Ok(())
            });
            match restored {
                Ok(()) => error,
                Err(e) => AppError::io(format!(
                    "{} Its services could not be put back either: {}",
                    error.message, e.message
                )),
            }
        })
    }
}

fn is_same(a: &Service, b: &Service) -> bool {
    // Imported variables have no values, so those cannot tell two services apart.
    let shape = |s: &Service| {
        let mut input = s.input.clone();
        if let Some(launch) = &mut input.launch {
            for variable in &mut launch.env {
                variable.value.clear();
            }
            if let Some(folder) = &mut launch.working_directory {
                *folder = paths::key(folder);
            }
        }
        input
    };
    shape(a) == shape(b)
}

/// Trims and checks everything that does not depend on this computer.
pub fn clean(mut input: ServiceInput) -> Result<ServiceInput> {
    input.name = input.name.trim().to_owned();
    if input.name.is_empty() {
        return Err(AppError::invalid("Enter a name for the service."));
    }
    input.address = match input.address.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(text) => Some(parse_address(text)?.to_string()),
    };
    if let Some(launch) = &mut input.launch {
        launch.program = launch.program.trim().trim_matches('"').to_owned();
        if launch.program.is_empty() {
            return Err(AppError::invalid("Enter the program to start."));
        }
        launch.working_directory = launch
            .working_directory
            .take()
            .filter(|d| !d.as_os_str().is_empty());
        check_variables(&mut launch.env)?;
    }
    if input.address.is_none() && input.launch.is_none() {
        return Err(AppError::invalid(
            "Enter an address, a program to start, or both.",
        ));
    }
    Ok(input)
}

fn check_variables(env: &mut [Variable]) -> Result<()> {
    let mut seen = HashSet::new();
    for variable in env {
        variable.name = variable.name.trim().to_owned();
        let name = &variable.name;
        if name.is_empty() || name.contains(['=', '\0']) || variable.value.contains('\0') {
            return Err(AppError::invalid(format!(
                "“{name}” is not a valid name for a variable."
            )));
        }
        // Windows takes `Port` and `PORT` for the same variable.
        let key = if cfg!(windows) {
            name.to_uppercase()
        } else {
            name.clone()
        };
        if !seen.insert(key) {
            return Err(AppError::invalid(format!(
                "The variable {name} is there twice."
            )));
        }
    }
    Ok(())
}

/// Accepts `localhost:3000` too, which is what people usually have at hand.
pub fn parse_address(text: &str) -> Result<Url> {
    let full = if text.contains("://") {
        text.to_owned()
    } else {
        format!("http://{text}")
    };
    Url::parse(&full)
        .ok()
        .filter(|u| match u.scheme() {
            "http" | "https" => u.has_host(),
            // Without a web page there is no usual port to assume.
            "tcp" => u.host_str().is_some_and(|h| !h.is_empty()) && u.port().is_some(),
            _ => false,
        })
        .ok_or_else(|| AppError::invalid("Enter an address such as http://localhost:3000."))
}

/// Whether something accepts connections there, which says nothing about what.
/// `None` when that could not be checked.
pub fn is_reachable(address: &str) -> Option<bool> {
    let url = parse_address(address).ok()?;
    let host = url.host_str()?.trim_matches(['[', ']']);
    let targets = (host, url.port_or_known_default()?)
        .to_socket_addrs()
        .ok()?;
    let mut checked = false;
    for target in targets {
        checked = true;
        // Windows keeps retrying a closed local port, so do not wait for its answer.
        let limit = if target.ip().is_loopback() { 400 } else { 1500 };
        if TcpStream::connect_timeout(&target, Duration::from_millis(limit)).is_ok() {
            return Some(true);
        }
    }
    checked.then_some(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(address: &str, program: &str) -> ServiceInput {
        ServiceInput {
            name: "Web".into(),
            project_id: None,
            address: Some(address.into()),
            launch: (!program.is_empty()).then(|| LaunchSettings {
                program: program.into(),
                args: vec!["run".into(), "with space".into()],
                stop_args: vec![],
                working_directory: None,
                env: vec![],
            }),
        }
    }

    #[test]
    fn an_address_is_for_the_web_or_a_named_port() {
        let text = |a: &str| parse_address(a).map(|u| u.to_string()).ok();
        assert_eq!(
            text("tcp://localhost:5432").as_deref(),
            Some("tcp://localhost:5432")
        );
        for bad in [
            "tcp://localhost",
            "tcp://:5432",
            "file:///etc/hosts",
            "javascript:alert(1)",
        ] {
            assert_eq!(text(bad), None, "{bad}");
        }
        let socket = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("tcp://{}", socket.local_addr().unwrap());
        assert_eq!(is_reachable(&address), Some(true));
    }

    #[test]
    fn needs_an_address_or_a_command() {
        let dir = tempfile::tempdir().unwrap();
        let services = Services::new(dir.path());
        assert_eq!(
            services.save(None, input(" ", "")).unwrap_err().code,
            "invalid"
        );
        for bad in [
            "ftp://x",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "http://",
        ] {
            assert_eq!(
                services.save(None, input(bad, "")).unwrap_err().code,
                "invalid"
            );
        }
        let saved = services.save(None, input("localhost:3000", "")).unwrap();
        assert_eq!(
            saved.input.address.as_deref(),
            Some("http://localhost:3000/")
        );
        services.save(None, input("", "npm")).unwrap();
        assert_eq!(services.list().unwrap().len(), 2);
    }

    #[test]
    fn variables_need_a_name_and_appear_once() {
        let dir = tempfile::tempdir().unwrap();
        let services = Services::new(dir.path());
        let save = |names: &[&str]| {
            let mut input = input("", "npm");
            input.launch.as_mut().unwrap().env = names
                .iter()
                .map(|n| Variable {
                    name: n.to_string(),
                    value: "a=b c".into(),
                })
                .collect();
            services.save(None, input)
        };
        for bad in [&[""][..], &["A=B"], &["PORT", " PORT "]] {
            assert_eq!(save(bad).unwrap_err().code, "invalid");
        }
        let env = save(&[" PORT ", "HOST"]).unwrap().input.launch.unwrap().env;
        assert_eq!(
            (env[0].name.as_str(), env[0].value.as_str()),
            ("PORT", "a=b c")
        );
    }

    #[test]
    fn services_of_a_removed_project_keep_working_or_go_with_it() {
        let dir = tempfile::tempdir().unwrap();
        let services = Services::new(dir.path());
        let project = Project {
            id: Uuid::new_v4(),
            name: "Shop".into(),
            path: dir.path().join("shop"),
            cover: None,
            launch_guide: String::new(),
            links: vec![],
            commands: vec![],
        };
        let linked = ServiceInput {
            project_id: Some(project.id),
            ..input("", "npm")
        };
        let other = services.save(None, input("", "node")).unwrap();
        services.save(None, linked.clone()).unwrap();
        let before = services.list().unwrap();

        // A project that could not be removed still has them, whatever was chosen.
        for remove in [true, false] {
            let failed =
                services.release(&project, remove, || Err(AppError::io("The disk is full.")));
            assert_eq!(failed.unwrap_err().message, "The disk is full.");
            assert_eq!(services.list().unwrap(), before);
        }

        services.release(&project, false, || Ok(())).unwrap();
        let kept = services.list().unwrap();
        assert_eq!(kept[0], other);
        assert_eq!(kept[1].input.project_id, None);
        let launch = kept[1].input.launch.as_ref().unwrap();
        assert_eq!(launch.working_directory.as_ref(), Some(&project.path));

        services.save(None, linked).unwrap();
        services.release(&project, true, || Ok(())).unwrap();
        assert_eq!(services.list().unwrap(), kept);
    }

    #[test]
    fn reachability_follows_the_listener() {
        let socket = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", socket.local_addr().unwrap());
        assert_eq!(is_reachable(&address), Some(true));
        drop(socket);
        assert_eq!(is_reachable(&address), Some(false));
    }
}
