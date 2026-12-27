//! Starts and stops services, and remembers the last launch of each.
//!
//! That record is what lets UOP recognise its services after a restart: a launch
//! without an end holds the identity of the process it started.

use std::{
    collections::HashSet,
    fs::{self, File},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex, MutexGuard},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    error::{AppError, Result},
    process::{self, ProcessId},
    programs,
    progress::{self, Progress},
    projects::Project,
    services::{LaunchSettings, Service},
    storage::JsonFile,
};

const LOG_TAIL_BYTES: u64 = 64 * 1024;
/// A log that grows past the first size is cut to the end of it, of the second size.
const LOG_LIMIT_BYTES: u64 = 10 * 1024 * 1024;
const LOG_KEPT_BYTES: u64 = 1024 * 1024;
const STOP_GRACE: Duration = Duration::from_secs(5);
/// Containers get 10 seconds each before Docker ends them, and there can be many.
const STOP_COMMAND_LIMIT: Duration = Duration::from_secs(90);

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    /// The program could not be started at all.
    StartFailed,
    Running,
    Succeeded,
    Failed,
    /// Stopped from UOP.
    Stopped,
    /// It ended while UOP could not see how.
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Launch {
    pub id: Uuid,
    pub service_id: Uuid,
    /// Milliseconds since the Unix epoch, like every time in UOP.
    pub started_at: u64,
    /// When the address of the service answered for the first time since then.
    #[serde(default)]
    pub ready_at: Option<u64>,
    #[serde(default)]
    pub ended_at: Option<u64>,
    pub outcome: Outcome,
    #[serde(default)]
    pub exit_code: Option<i32>,
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub process: Option<ProcessId>,
}

/// What a launch would use. Nothing here says that it exists.
pub struct Located {
    pub folder: PathBuf,
    /// `None` when it was not found.
    pub program: Option<PathBuf>,
}

struct End {
    outcome: Outcome,
    exit_code: Option<i32>,
}

impl End {
    fn with_code(code: Option<i32>) -> Self {
        Self {
            outcome: match code {
                Some(0) => Outcome::Succeeded,
                Some(_) => Outcome::Failed,
                None => Outcome::Unknown,
            },
            exit_code: code,
        }
    }
}

struct Launches {
    file: JsonFile<Vec<Launch>>,
    /// Whether the launches of earlier sessions have been looked up yet.
    recovered: bool,
}

type Changed = Box<dyn Fn(Option<&Launch>) + Send + Sync>;

struct Inner {
    launches: Mutex<Launches>,
    /// Launches being stopped, so their end is not taken for a failure.
    stopping: Mutex<HashSet<Uuid>>,
    logs: PathBuf,
    home: PathBuf,
    changed: Changed,
}

#[derive(Clone)]
pub struct Launcher(Arc<Inner>);

impl Launcher {
    /// `changed` is called whenever a launch begins or ends, with the one that ended.
    pub fn new(
        data_dir: PathBuf,
        home: PathBuf,
        changed: impl Fn(Option<&Launch>) + Send + Sync + 'static,
    ) -> Self {
        Self(Arc::new(Inner {
            launches: Mutex::new(Launches {
                file: JsonFile::new(data_dir.join("launch-history.json")),
                recovered: false,
            }),
            stopping: Mutex::default(),
            logs: data_dir.join("logs"),
            home,
            changed: Box::new(changed),
        }))
    }

    /// The last launch of every service that was ever launched.
    pub fn list(&self) -> Result<Vec<Launch>> {
        self.launches()?.file.load()
    }

    pub fn set_aside_if_unreadable(&self) -> Result<Option<PathBuf>> {
        lock(&self.0.launches).file.set_aside_if_unreadable()
    }

    /// The verified running launch of a service, if there is one.
    pub fn running(&self, service: Uuid) -> Result<Option<Launch>> {
        Ok(find_running(&self.launches()?.file.load()?, service))
    }

    /// Refuses when one of them runs. Without its entry UOP could not stop it any more.
    pub fn check_stopped(&self, services: &[Service]) -> Result<()> {
        for service in services {
            if self.running(service.id)?.is_some() {
                return Err(AppError::invalid(format!(
                    "Stop “{}” first. Without its entry UOP could not stop it any more.",
                    service.input.name
                )));
            }
        }
        Ok(())
    }

    pub fn launch(&self, service: &Service, project: Option<&Project>) -> Result<Launch> {
        // Held to the end, so that two clicks cannot start two processes.
        let saved = self.launches()?;
        if find_running(&saved.file.load()?, service.id).is_some() {
            return Err(AppError::invalid("This service is already running."));
        }
        let mut launch = Launch {
            id: Uuid::new_v4(),
            service_id: service.id,
            started_at: now(),
            ready_at: None,
            ended_at: None,
            outcome: Outcome::Running,
            exit_code: None,
            error: None,
            process: None,
        };
        let started = self.start(service, project);
        let mut child = match started {
            Ok(child) => {
                // Without an identity it has already ended, which the wait below reports.
                launch.process = ProcessId::of(child.id());
                Some(child)
            }
            Err(e) => {
                launch.outcome = Outcome::StartFailed;
                launch.ended_at = Some(launch.started_at);
                launch.error = Some(e.message);
                None
            }
        };
        let result = saved.file.update(|launches| {
            launches.retain(|l| l.service_id != service.id);
            launches.push(launch.clone());
            Ok(())
        });
        drop(saved);
        if let Err(e) = result {
            // A process UOP could not remember could never be stopped from UOP.
            if let (Some(child), Some(process)) = (&mut child, &launch.process) {
                let process = process.clone();
                let stop = thread::spawn(move || process::stop_tree(&process, STOP_GRACE));
                let _ = child.wait();
                let _ = stop.join();
            }
            return Err(e);
        }
        (self.0.changed)(None);
        if let Some(mut child) = child {
            let (this, id) = (self.clone(), launch.id);
            thread::spawn(move || {
                let end = match child.wait() {
                    // Unix has no code for a process that a signal ended.
                    Ok(status) if status.code().is_none() => End {
                        outcome: Outcome::Failed,
                        exit_code: None,
                    },
                    Ok(status) => End::with_code(status.code()),
                    Err(_) => End::with_code(None),
                };
                this.finish(id, end);
            });
        }
        Ok(launch)
    }

    fn start(&self, service: &Service, project: Option<&Project>) -> Result<Child> {
        fs::create_dir_all(&self.0.logs).map_err(log_error)?;
        let args = |launch: &LaunchSettings| launch.args.clone();
        let mut command = self.command(service, project, args)?;
        let log = self.log_path(service.id);
        // An empty one says less than the one that was kept before.
        if fs::metadata(&log).is_ok_and(|m| m.len() > 0) {
            // If this fails, only the older output is lost.
            let _ = fs::rename(&log, self.previous_log_path(service.id));
        }
        File::create(log).map_err(log_error)?;
        self.log_output(&mut command, service.id)?;
        process::spawn(&mut command).map_err(|e| start_error(&command, e))
    }

    /// Where a launch would start and which program it would take.
    pub fn locate(&self, launch: &LaunchSettings, project: Option<&Project>) -> Located {
        let folder = (launch.working_directory.as_ref())
            .or(project.map(|p| &p.path))
            .unwrap_or(&self.0.home)
            .clone();
        let program = programs::find_all(&launch.program, &folder)
            .into_iter()
            .next();
        Located { folder, program }
    }

    /// The program of a service with the arguments that `args` picks.
    fn command(
        &self,
        service: &Service,
        project: Option<&Project>,
        args: impl Fn(&LaunchSettings) -> Vec<String>,
    ) -> Result<Command> {
        let settings = service
            .input
            .launch
            .as_ref()
            .ok_or_else(|| AppError::invalid("This service has no program to start."))?;
        let Located { folder, program } = self.locate(settings, project);
        if !folder.is_dir() {
            return Err(AppError::not_found(format!(
                "The working folder {} does not exist or cannot be opened.",
                folder.display()
            )));
        }
        let program = program.ok_or_else(|| {
            AppError::not_found(format!(
                "“{}” was not found. Check the name, or choose the program file.",
                settings.program
            ))
        })?;
        let mut command = Command::new(&program);
        command
            .args(args(settings))
            .current_dir(folder)
            .env("PATH", programs::search_path());
        remove_bundle_variables(&mut command);
        command.envs(settings.env.iter().map(|v| (&v.name, &v.value)));
        Ok(command)
    }

    fn log_output(&self, command: &mut Command, service: Uuid) -> Result<()> {
        // Appending, the service goes on at the new end after its log was cut.
        let output = File::options()
            .append(true)
            .create(true)
            .open(self.log_path(service))
            .map_err(log_error)?;
        command
            .stdout(output.try_clone().map_err(log_error)?)
            .stderr(output);
        Ok(())
    }

    /// Ends what the service runs outside its own process, which then often ends too.
    fn run_stop_command(&self, service: &Service, project: Option<&Project>) -> Result<()> {
        fs::create_dir_all(&self.0.logs).map_err(log_error)?;
        let args = |launch: &LaunchSettings| launch.stop_args.clone();
        let mut command = self.command(service, project, args)?;
        self.log_output(&mut command, service.id)?;
        process::hide_window(&mut command);
        let mut child = command
            .stdin(Stdio::null())
            .spawn()
            .map_err(|e| start_error(&command, e))?;
        let deadline = Instant::now() + STOP_COMMAND_LIMIT;
        loop {
            match child.try_wait() {
                Ok(Some(status)) if status.success() => return Ok(()),
                Ok(Some(status)) => {
                    return Err(AppError::io(format!(
                        "The stop command failed, so the service may still run. Its output has the reason ({status})."
                    )))
                }
                Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(50)),
                _ => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(AppError::io("The stop command did not finish, so the service may still run."));
                }
            }
        }
    }

    /// Stops the service and everything it started. One with a stop command can also be
    /// stopped without a process of UOP, because what the command ends may outlive that.
    pub fn stop(&self, service: &Service, project: Option<&Project>) -> Result<()> {
        let has_command = (service.input.launch.as_ref()).is_some_and(|l| !l.stop_args.is_empty());
        let Some(launch) = self.running(service.id)? else {
            if has_command {
                return self.run_stop_command(service, project);
            }
            return Err(AppError::not_found(
                "UOP has no running process for this service.",
            ));
        };
        let Some(process) = launch.process else {
            return Ok(());
        };
        lock(&self.0.stopping).insert(launch.id);
        let result = self.stop_process(&process, || {
            if has_command {
                self.run_stop_command(service, project)?;
                let deadline = Instant::now() + STOP_GRACE;
                while process.is_alive() && Instant::now() < deadline {
                    thread::sleep(Duration::from_millis(50));
                }
            }
            Ok(())
        });
        if result.is_ok() {
            self.finish(launch.id, End::with_code(None));
        }
        lock(&self.0.stopping).remove(&launch.id);
        result
    }

    /// Ends nothing if `first` fails, so that stopping can be tried again.
    fn stop_process(&self, process: &ProcessId, first: impl FnOnce() -> Result<()>) -> Result<()> {
        first()?;
        if !process::stop_tree(process, STOP_GRACE) {
            return Err(AppError::io(
                "The service did not stop. It may need more rights than UOP has.",
            ));
        }
        Ok(())
    }

    /// The end of what the last launch printed.
    pub fn log(&self, service: Uuid) -> Result<String> {
        read_log(&self.log_path(service))
    }

    /// The same for the launch before. Empty when there was none.
    pub fn previous_log(&self, service: Uuid) -> Result<String> {
        read_log(&self.previous_log_path(service))
    }

    /// What each running service is busy with.
    pub fn progress(&self) -> Result<Vec<(Launch, Progress)>> {
        let mut launches = self.list()?;
        launches.retain(|l| l.outcome == Outcome::Running);
        let read = |l: Launch| {
            // Without its log there is nothing to tell.
            let log = self.log(l.service_id).unwrap_or_default();
            let progress = progress::read(&log);
            (l, progress)
        };
        Ok(launches.into_iter().map(read).collect())
    }

    /// Remembers that the addresses of these launches answer. Only the first time counts.
    pub fn mark_ready(&self, ready: &[Uuid]) -> Result<()> {
        if ready.is_empty() {
            return Ok(());
        }
        self.launches()?.file.update(|launches| {
            for launch in launches.iter_mut().filter(|l| ready.contains(&l.id)) {
                launch.ready_at.get_or_insert_with(now);
            }
            Ok(())
        })?;
        (self.0.changed)(None);
        Ok(())
    }

    /// Keeps logs from filling the disk. Services write to them directly, also while
    /// UOP is closed, so this has to be repeated.
    pub fn trim_logs(&self) {
        for entry in fs::read_dir(&self.0.logs).into_iter().flatten().flatten() {
            // A log that cannot be cut now is tried again the next time.
            let _ = trim(&entry.path(), LOG_LIMIT_BYTES, LOG_KEPT_BYTES);
        }
    }

    /// Leftovers of a removed service are harmless, so a failure here is not reported.
    pub fn forget(&self, service: Uuid) {
        let _ = fs::remove_file(self.log_path(service));
        let _ = fs::remove_file(self.previous_log_path(service));
        let _ = lock(&self.0.launches).file.update(|launches| {
            launches.retain(|l| l.service_id != service);
            Ok(())
        });
    }

    fn log_path(&self, service: Uuid) -> PathBuf {
        self.0.logs.join(format!("{service}.log"))
    }

    fn previous_log_path(&self, service: Uuid) -> PathBuf {
        self.0.logs.join(format!("{service}.previous.log"))
    }

    /// Records the end of a launch. Only the first report of an end counts.
    fn finish(&self, id: Uuid, end: End) {
        let stopped = lock(&self.0.stopping).contains(&id);
        let mut ended = None;
        let result = lock(&self.0.launches).file.update(|launches| {
            let running = launches
                .iter_mut()
                .find(|l| l.id == id && l.outcome == Outcome::Running);
            if let Some(launch) = running {
                launch.ended_at = Some(now());
                launch.exit_code = end.exit_code.filter(|_| !stopped);
                launch.outcome = if stopped {
                    Outcome::Stopped
                } else {
                    end.outcome
                };
                ended = Some(launch.clone());
            }
            Ok(())
        });
        // If this fails, the entry is settled at the next start instead.
        if result.is_ok() {
            (self.0.changed)(ended.as_ref());
        }
    }

    /// Opens the record, after matching it once with what is still running.
    fn launches(&self) -> Result<MutexGuard<'_, Launches>> {
        let mut saved = lock(&self.0.launches);
        if !saved.recovered {
            let before = saved.file.load()?;
            let mut launches = before.clone();
            // Earlier versions kept every launch. The newest one is the last in the file.
            let mut seen = HashSet::new();
            launches.reverse();
            launches.retain(|l| seen.insert(l.service_id));
            launches.reverse();
            let mut alive = vec![];
            for launch in &mut launches {
                if launch.outcome != Outcome::Running {
                    continue;
                }
                if is_alive(launch) {
                    alive.push(launch.clone());
                } else {
                    launch.outcome = Outcome::Unknown;
                }
            }
            if launches != before {
                saved.file.update(|all| {
                    *all = launches;
                    Ok(())
                })?;
            }
            for launch in alive {
                let this = self.clone();
                thread::spawn(move || {
                    let code = launch.process.as_ref().and_then(process::wait);
                    this.finish(launch.id, End::with_code(code));
                });
            }
            saved.recovered = true;
        }
        Ok(saved)
    }
}

fn log_error(e: std::io::Error) -> AppError {
    AppError::io(format!("Could not create the log file: {e}"))
}

fn start_error(command: &Command, e: std::io::Error) -> AppError {
    let program = Path::new(command.get_program()).display();
    AppError::io(format!("{program} could not be started: {e}"))
}

/// The end of a log. Empty when it does not exist.
fn read_log(path: &Path) -> Result<String> {
    let read = || tail(&mut File::open(path)?, LOG_TAIL_BYTES);
    match read() {
        Ok(bytes) => Ok(String::from_utf8_lossy(&bytes).into_owned()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(AppError::io(format!("Could not read the log: {e}"))),
    }
}

/// The last bytes of a file.
fn tail(file: &mut File, limit: u64) -> std::io::Result<Vec<u8>> {
    let length = file.metadata()?.len();
    file.seek(SeekFrom::Start(length.saturating_sub(limit)))?;
    let mut bytes = Vec::new();
    file.take(limit).read_to_end(&mut bytes)?;
    Ok(bytes)
}

/// Cuts a file in place, because a running service holds it open. The few lines it
/// writes in that moment can be lost.
fn trim(path: &Path, limit: u64, kept: u64) -> std::io::Result<()> {
    if fs::metadata(path)?.len() <= limit {
        return Ok(());
    }
    let bytes = tail(&mut File::open(path)?, kept)?;
    // From the start of a line.
    let start = bytes.iter().position(|b| *b == b'\n').map_or(0, |i| i + 1);
    File::options().write(true).open(path)?.set_len(0)?;
    File::options()
        .append(true)
        .open(path)?
        .write_all(&bytes[start..])
}

fn find_running(launches: &[Launch], service: Uuid) -> Option<Launch> {
    launches
        .iter()
        .rev()
        .find(|l| l.service_id == service && l.outcome == Outcome::Running && is_alive(l))
        .cloned()
}

fn is_alive(launch: &Launch) -> bool {
    launch.process.as_ref().is_some_and(ProcessId::is_alive)
}

/// An AppImage points these at its own libraries, which would break other programs.
fn remove_bundle_variables(command: &mut Command) {
    if std::env::var_os("APPIMAGE").is_none() {
        return;
    }
    for (name, _) in std::env::vars_os() {
        let name = name.to_string_lossy().into_owned();
        let bundled = [
            "LD_LIBRARY_PATH",
            "LD_PRELOAD",
            "APPIMAGE",
            "APPDIR",
            "ARGV0",
            "OWD",
        ]
        .contains(&name.as_str())
            || [
                "GTK_",
                "GDK_",
                "GIO_",
                "GST_",
                "GSETTINGS_",
                "PYTHON",
                "PERLLIB",
                "QT_PLUGIN",
            ]
            .iter()
            .any(|prefix| name.starts_with(prefix));
        if bundled {
            command.env_remove(&name);
        }
    }
}

/// Every save is all or nothing, so data is sound even after a panic.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::{ServiceInput, Variable};

    fn launcher(dir: &tempfile::TempDir) -> Launcher {
        let path = dir.path().to_path_buf();
        Launcher::new(path.clone(), path, |_| {})
    }

    /// A service that runs one line of shell.
    fn service(script: &str) -> Service {
        let (program, flag) = if cfg!(windows) {
            ("cmd", "/c")
        } else {
            ("sh", "-c")
        };
        Service {
            id: Uuid::new_v4(),
            input: ServiceInput {
                name: "Demo".into(),
                project_id: None,
                address: None,
                launch: Some(LaunchSettings {
                    program: program.into(),
                    args: vec![flag.into(), script.into()],
                    stop_args: vec![],
                    working_directory: None,
                    env: vec![],
                }),
            },
        }
    }

    fn long_running() -> Service {
        service(if cfg!(windows) {
            "ping -n 60 127.0.0.1"
        } else {
            "sleep 60; true"
        })
    }

    #[test]
    fn a_running_service_goes_on_after_its_log_was_cut() {
        let dir = tempfile::tempdir().unwrap();
        let launcher = launcher(&dir);
        let service = service(if cfg!(windows) {
            "echo first& ping -n 4 127.0.0.1 >nul& echo second"
        } else {
            "echo first; sleep 2; echo second"
        });
        let launch = launcher.launch(&service, None).unwrap();
        let path = launcher.log_path(service.id);
        while fs::metadata(&path).unwrap().len() == 0 {
            thread::sleep(Duration::from_millis(20));
        }
        trim(&path, 1000, 10).unwrap();
        assert!(launcher.log(service.id).unwrap().contains("first"));
        trim(&path, 0, 0).unwrap();
        wait_for_end(&launcher, launch.id);
        assert_eq!(launcher.log(service.id).unwrap().trim(), "second");
    }

    #[test]
    fn a_cut_log_keeps_whole_lines_from_its_end() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("x.log");
        fs::write(&path, "one\ntwo\nthree\n").unwrap();
        trim(&path, 5, 8).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "three\n");
    }

    fn wait_for_end(launcher: &Launcher, id: Uuid) -> Launch {
        for _ in 0..200 {
            let launch = launcher
                .list()
                .unwrap()
                .into_iter()
                .find(|l| l.id == id)
                .unwrap();
            if launch.outcome != Outcome::Running {
                return launch;
            }
            thread::sleep(Duration::from_millis(50));
        }
        panic!("the launch did not end");
    }

    #[test]
    fn exits_are_recorded_with_code_and_output() {
        let dir = tempfile::tempdir().unwrap();
        let l = launcher(&dir);
        let good = service("echo hello");
        let end = wait_for_end(&l, l.launch(&good, None).unwrap().id);
        assert_eq!((end.outcome, end.exit_code), (Outcome::Succeeded, Some(0)));
        assert_eq!(l.log(good.id).unwrap().trim(), "hello");
        assert!(end.ended_at.is_some());
        let bad = service("exit 3");
        let end = wait_for_end(&l, l.launch(&bad, None).unwrap().id);
        assert_eq!((end.outcome, end.exit_code), (Outcome::Failed, Some(3)));
    }

    #[test]
    fn an_end_is_told_once_and_a_stop_is_told_as_one() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        let (send, told) = std::sync::mpsc::channel();
        let l = Launcher::new(path.clone(), path, move |ended| {
            if let Some(launch) = ended {
                let _ = send.send((launch.service_id, launch.outcome));
            }
        });
        let bad = service("exit 3");
        l.launch(&bad, None).unwrap();
        let limit = Duration::from_secs(10);
        assert_eq!(told.recv_timeout(limit), Ok((bad.id, Outcome::Failed)));
        let long = long_running();
        l.launch(&long, None).unwrap();
        l.stop(&long, None).unwrap();
        assert_eq!(told.recv_timeout(limit), Ok((long.id, Outcome::Stopped)));
        assert!(told.recv_timeout(Duration::from_millis(300)).is_err());
    }

    #[test]
    fn variables_reach_the_program() {
        let dir = tempfile::tempdir().unwrap();
        let l = launcher(&dir);
        let mut s = service(if cfg!(windows) {
            "echo %UOP_TEST%"
        } else {
            "echo $UOP_TEST"
        });
        s.input.launch.as_mut().unwrap().env = vec![Variable {
            name: "UOP_TEST".into(),
            value: "Žltá = 1".into(),
        }];
        wait_for_end(&l, l.launch(&s, None).unwrap().id);
        assert!(l.log(s.id).unwrap().contains("= 1"));
    }

    #[test]
    fn only_the_last_launch_of_a_service_is_kept() {
        let dir = tempfile::tempdir().unwrap();
        let l = launcher(&dir);
        let (a, b) = (service("exit 0"), service("exit 0"));
        for s in [&a, &b, &a] {
            wait_for_end(&l, l.launch(s, None).unwrap().id);
        }
        assert_eq!(l.list().unwrap().len(), 2);
        l.forget(a.id);
        assert_eq!(l.list().unwrap()[0].service_id, b.id);
    }

    #[test]
    fn the_output_of_the_launch_before_is_kept() {
        let dir = tempfile::tempdir().unwrap();
        let l = launcher(&dir);
        let mut s = service("");
        let mut run = |script: &str| {
            s.input.launch.as_mut().unwrap().args[1] = script.into();
            wait_for_end(&l, l.launch(&s, None).unwrap().id);
            let trimmed = |log: Result<String>| log.unwrap().trim().to_string();
            (trimmed(l.log(s.id)), trimmed(l.previous_log(s.id)))
        };
        let pair = |a: &str, b: &str| (a.to_string(), b.to_string());
        assert_eq!(run("echo one"), pair("one", ""));
        assert_eq!(run("echo two"), pair("two", "one"));
        assert_eq!(run("exit 0"), pair("", "two"));
        // A launch that said nothing does not push out one that did.
        assert_eq!(run("echo four"), pair("four", "two"));
        l.forget(s.id);
        assert_eq!(l.previous_log(s.id).unwrap(), "");
    }

    #[test]
    fn a_launch_is_ready_once() {
        let dir = tempfile::tempdir().unwrap();
        let l = launcher(&dir);
        let s = long_running();
        let id = l.launch(&s, None).unwrap().id;
        assert_eq!(l.progress().unwrap()[0].0.ready_at, None);
        l.mark_ready(&[id]).unwrap();
        let ready = l.progress().unwrap()[0].0.ready_at;
        assert!(ready.is_some());
        thread::sleep(Duration::from_millis(5));
        l.mark_ready(&[id]).unwrap();
        assert_eq!(l.progress().unwrap()[0].0.ready_at, ready);
        l.stop(&s, None).unwrap();
        assert!(l.progress().unwrap().is_empty());
    }

    #[test]
    fn a_launch_is_located_in_the_folder_it_would_start_in() {
        let dir = tempfile::tempdir().unwrap();
        let l = launcher(&dir);
        let mut launch = service("").input.launch.unwrap();
        let found = l.locate(&launch, None);
        assert_eq!(found.folder, dir.path());
        assert!(found.program.unwrap().is_file());
        launch.program = "no-such-program-here".into();
        launch.working_directory = Some(dir.path().join("gone"));
        let missing = l.locate(&launch, None);
        assert_eq!(Some(missing.folder), launch.working_directory);
        assert_eq!(missing.program, None);
    }

    #[test]
    fn a_failed_start_is_recorded_with_its_reason() {
        let dir = tempfile::tempdir().unwrap();
        let l = launcher(&dir);
        let mut s = service("");
        s.input.launch.as_mut().unwrap().program = "no-such-program-here".into();
        let launch = l.launch(&s, None).unwrap();
        assert_eq!(launch.outcome, Outcome::StartFailed);
        assert!(launch.error.unwrap().contains("no-such-program-here"));
        assert_eq!(l.list().unwrap().len(), 1);
    }

    #[test]
    fn a_running_service_is_recognised_after_a_restart_and_stopped() {
        let dir = tempfile::tempdir().unwrap();
        let first = launcher(&dir);
        let s = long_running();
        let launch = first.launch(&s, None).unwrap();
        assert_eq!(first.launch(&s, None).unwrap_err().code, "invalid");

        // A second launcher on the same data stands for UOP opened again.
        let second = launcher(&dir);
        assert_eq!(second.running(s.id).unwrap().unwrap().id, launch.id);
        assert_eq!(second.launch(&s, None).unwrap_err().code, "invalid");
        // Refused with its name, also among others that do not run.
        let error = second.check_stopped(&[service(""), s.clone()]).unwrap_err();
        assert!(error.message.contains("“Demo”"));
        second.stop(&s, None).unwrap();
        second.check_stopped(&[s.clone()]).unwrap();
        assert!(second.running(s.id).unwrap().is_none());
        assert!(!launch.process.unwrap().is_alive());
        assert_eq!(second.stop(&s, None).unwrap_err().code, "not_found");
    }

    #[test]
    fn stopping_is_not_recorded_as_a_failure() {
        let dir = tempfile::tempdir().unwrap();
        let l = launcher(&dir);
        let s = long_running();
        let id = l.launch(&s, None).unwrap().id;
        l.stop(&s, None).unwrap();
        let end = wait_for_end(&l, id);
        assert_eq!((end.outcome, end.exit_code), (Outcome::Stopped, None));
    }

    #[test]
    fn a_stop_command_runs_before_the_process_is_ended() {
        let dir = tempfile::tempdir().unwrap();
        let l = launcher(&dir);
        let with_stop = |mut s: Service, script: &str| {
            let launch = s.input.launch.as_mut().unwrap();
            launch.stop_args = vec![launch.args[0].clone(), script.into()];
            s
        };
        let s = with_stop(long_running(), "exit 4");
        let id = l.launch(&s, None).unwrap().id;
        // After a failure it runs on, so that it can be tried again.
        assert!(l
            .stop(&s, None)
            .unwrap_err()
            .message
            .contains("may still run"));
        assert_eq!(l.running(s.id).unwrap().unwrap().id, id);

        let s = with_stop(s, "echo containers stopped");
        l.stop(&s, None).unwrap();
        assert_eq!(wait_for_end(&l, id).outcome, Outcome::Stopped);
        assert!(l.log(s.id).unwrap().contains("containers stopped"));
        // Also without a process, which may have ended before its containers.
        l.stop(&s, None).unwrap();
        l.stop(&with_stop(long_running(), "exit 0"), None).unwrap();
    }

    #[test]
    fn a_process_that_ended_unseen_is_unknown() {
        let dir = tempfile::tempdir().unwrap();
        let l = launcher(&dir);
        let s = long_running();
        let mut launch = l.launch(&s, None).unwrap();
        l.stop(&s, None).unwrap();
        // The entry as it would look if UOP had been closed before the end.
        launch.outcome = Outcome::Running;
        let file: JsonFile<Vec<Launch>> = JsonFile::new(dir.path().join("launch-history.json"));
        file.update(|all| {
            let earlier = Launch {
                id: Uuid::new_v4(),
                outcome: Outcome::Failed,
                ..launch.clone()
            };
            *all = vec![earlier, launch];
            Ok(())
        })
        .unwrap();
        let all = launcher(&dir).list().unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].outcome, Outcome::Unknown);
    }
}
