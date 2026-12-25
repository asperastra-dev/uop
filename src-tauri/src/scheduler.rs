//! Hands tasks to LLM Scheduler, a planner that runs on the same computer.

use std::{path::Path, time::Duration};

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use time::{format_description::well_known::Iso8601, PrimitiveDateTime};
use ureq::typestate::WithBody;

use crate::{
    error::{AppError, Result},
    ports::{self, Listener},
};

/// LLM Scheduler uses this port. If another program was there first, it takes any free one.
const PORT: u16 = if cfg!(windows) { 27821 } else { 27822 };
/// Windows keeps retrying a closed local port, so do not wait for its answer.
const CONNECT_LIMIT: Duration = Duration::from_millis(400);
const ANSWER_LIMIT: Duration = Duration::from_secs(10);

/// The parts of a task that UOP needs.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Task {
    pub id: i64,
    pub title: String,
    pub description: Option<String>,
    pub status: String,
    pub start_time: Option<String>,
    pub created_at: String,
}

impl Task {
    pub fn is_done(&self) -> bool {
        self.status == "done"
    }

    /// Milliseconds since the Unix epoch. LLM Scheduler writes UTC such as `2026-12-24T19:08:23`.
    pub fn created_ms(&self) -> Option<u64> {
        let at = PrimitiveDateTime::parse(&self.created_at, &Iso8601::DEFAULT).ok()?;
        u64::try_from(at.assume_utc().unix_timestamp() * 1000).ok()
    }
}

/// A task without a time, which LLM Scheduler finds with its user.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NewTask {
    pub title: String,
    pub description: Option<String>,
    pub duration_minutes: u32,
    /// Days such as `2026-12-24`, both included.
    pub not_before: Option<String>,
    pub deadline: Option<String>,
}

#[derive(Deserialize)]
struct Health {
    app: String,
}

pub struct Scheduler {
    agent: ureq::Agent,
    /// Where it answered last.
    port: u16,
    /// Where else it may be.
    other_ports: fn() -> Vec<u16>,
}

impl Scheduler {
    pub fn new() -> Self {
        Self::at(PORT, other_ports)
    }

    fn at(port: u16, other_ports: fn() -> Vec<u16>) -> Self {
        let config = ureq::Agent::config_builder()
            .timeout_connect(Some(CONNECT_LIMIT))
            .timeout_global(Some(ANSWER_LIMIT))
            .max_redirects(0)
            // A proxy would look for the address on its own computer.
            .proxy(None)
            .build();
        Self {
            agent: config.into(),
            port,
            other_ports,
        }
    }

    /// Finds LLM Scheduler, and makes sure that it is really what answers there.
    pub fn is_running(&mut self) -> bool {
        if self.answers() {
            return true;
        }
        for port in (self.other_ports)() {
            self.port = port;
            if self.answers() {
                return true;
            }
        }
        self.port = PORT;
        false
    }

    fn answers(&self) -> bool {
        self.get::<Health>("/api/health")
            .is_ok_and(|h| h.app == "llm-scheduler")
    }

    pub fn tasks(&mut self) -> Result<Vec<Task>> {
        if !self.is_running() {
            return Err(AppError::io("LLM Scheduler is not running."));
        }
        self.get("/api/tasks/")
    }

    /// Ask for its tasks first, because that finds it.
    pub fn add(&self, new: &NewTask) -> Result<Task> {
        self.send(self.agent.post(self.url("/api/tasks/")), new)
    }

    pub fn change(&self, id: i64, new: &NewTask) -> Result<Task> {
        self.send(self.agent.put(self.url(&format!("/api/tasks/{id}"))), new)
    }

    /// Finishes a task or opens it again. An open one goes back to its time, or waits
    /// for a new one if it had none or another task has taken it.
    pub fn set_done(&self, id: i64, done: bool) -> Result<Task> {
        let set = |status| {
            let request = self.agent.put(self.url(&format!("/api/tasks/{id}")));
            self.send(request, &serde_json::json!({ "status": status }))
        };
        if done {
            set("done")
        } else {
            set("scheduled").or_else(|_| set("backlog"))
        }
    }

    fn send(
        &self,
        request: ureq::RequestBuilder<WithBody>,
        content: &impl Serialize,
    ) -> Result<Task> {
        let request = request.content_type("application/json");
        // Whole, because `send_json` leaves its length open, which not every server takes.
        read(request.send(serde_json::to_vec(content).expect("a task is plain JSON")))
    }

    fn get<T: DeserializeOwned>(&self, path: &str) -> Result<T> {
        read(self.agent.get(self.url(path)).call())
    }

    fn url(&self, path: &str) -> String {
        format!("http://127.0.0.1:{}{path}", self.port)
    }
}

/// The usual port and those of its own processes. No other program is asked.
fn other_ports() -> Vec<u16> {
    let listeners = ports::list().unwrap_or_default();
    let found = listeners.iter().filter(|l| l.port != PORT && is_its(l));
    std::iter::once(PORT).chain(found.map(|l| l.port)).collect()
}

fn is_its(listener: &Listener) -> bool {
    let (Some(name), Some(pid)) = (&listener.process_name, listener.pid) else {
        return false;
    };
    listener.address.is_loopback() && is_scheduler(name, || ports::command_line(pid))
}

/// It runs as a program of its own, or from its source as `python desktop.py`. Its
/// development server is not meant, because that one may have other tasks.
fn is_scheduler(name: &str, command_line: impl FnOnce() -> Vec<String>) -> bool {
    let name = name.to_lowercase();
    let is_script = |word: &String| Path::new(word).file_name() == Some("desktop.py".as_ref());
    name.starts_with("llm scheduler")
        || name.starts_with("python") && command_line().iter().any(is_script)
}

type Answer = std::result::Result<ureq::http::Response<ureq::Body>, ureq::Error>;

fn read<T: DeserializeOwned>(answer: Answer) -> Result<T> {
    answer
        .and_then(|mut a| a.body_mut().read_json())
        .map_err(|e| AppError::io(format!("LLM Scheduler did not take this: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Read, Write},
        net::TcpListener,
        sync::OnceLock,
        thread,
    };

    /// Answers one request after another and returns what it was asked.
    fn server(answers: Vec<&'static str>) -> (Scheduler, thread::JoinHandle<Vec<String>>) {
        let socket = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = socket.local_addr().unwrap().port();
        let asked = thread::spawn(move || {
            let answer = |body: &str| {
                let (stream, _) = socket.accept().unwrap();
                let mut reader = BufReader::new(stream);
                let (mut request, mut length) = (String::new(), 0);
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if request.is_empty() {
                        request.clone_from(&line);
                    }
                    if let Some(n) = line.to_lowercase().strip_prefix("content-length:") {
                        length = n.trim().parse().unwrap();
                    }
                    if line.trim().is_empty() {
                        break;
                    }
                }
                let mut sent = vec![0; length];
                reader.read_exact(&mut sent).unwrap();
                write!(
                    reader.get_mut(),
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
                .unwrap();
                request + &String::from_utf8(sent).unwrap()
            };
            answers.into_iter().map(answer).collect()
        });
        (Scheduler::at(port, Vec::new), asked)
    }

    const OURS: &str = r#"{"app":"llm-scheduler"}"#;
    const READ: &str = r#"{"id":7,"title":"Read","description":"x","status":"backlog","start_time":null,"created_at":"mon","is_fixed":false}"#;

    fn new() -> NewTask {
        NewTask {
            title: "Read".into(),
            description: Some("x".into()),
            duration_minutes: 30,
            not_before: None,
            deadline: Some("2026-12-31".into()),
        }
    }

    #[test]
    fn a_task_is_added_and_changed() {
        let (mut scheduler, asked) = server(vec![OURS, "[]", READ, READ]);
        assert_eq!(scheduler.tasks().unwrap(), []);
        assert_eq!(scheduler.add(&new()).unwrap().id, 7);
        assert_eq!(scheduler.change(7, &new()).unwrap().id, 7);
        let asked = asked.join().unwrap();
        assert!(asked[2].starts_with("POST /api/tasks/ "));
        assert!(asked[2].contains(r#""deadline":"2026-12-31""#));
        assert!(asked[3].starts_with("PUT /api/tasks/7 "));
        // Empties a day that was set before.
        assert!(asked[3].contains(r#""not_before":null"#));
    }

    #[test]
    fn a_task_is_finished_and_opened_again() {
        // The time is taken, so LLM Scheduler refuses the first attempt to open it.
        let (scheduler, asked) = server(vec![READ, "", READ]);
        scheduler.set_done(7, true).unwrap();
        scheduler.set_done(7, false).unwrap();
        let asked = asked.join().unwrap();
        for (request, status) in asked.iter().zip(["done", "scheduled", "backlog"]) {
            assert!(request.starts_with("PUT /api/tasks/7 "));
            // Nothing else about the task changes.
            assert!(request.ends_with(&format!(r#"{{"status":"{status}"}}"#)));
        }
    }

    #[test]
    fn another_program_on_its_port_gets_nothing() {
        let (mut scheduler, asked) = server(vec![r#"{"app":"other"}"#]);
        assert!(scheduler.tasks().is_err());
        assert_eq!(asked.join().unwrap().len(), 1);
        // Nothing listens there any more.
        assert!(!scheduler.is_running());
    }

    #[test]
    fn it_is_found_on_another_port() {
        static MOVED: OnceLock<u16> = OnceLock::new();
        let (other, _asked) = server(vec![r#"{"app":"other"}"#]);
        let (moved, asked) = server(vec![OURS, OURS, "[]"]);
        MOVED.set(moved.port).unwrap();
        let mut scheduler = Scheduler::at(other.port, || vec![*MOVED.get().unwrap()]);
        assert!(scheduler.is_running());
        assert_eq!(scheduler.tasks().unwrap(), []);
        assert_eq!(asked.join().unwrap().len(), 3);
        // Closed, so the next one is looked for from the start.
        assert!(!scheduler.is_running());
        assert_eq!(scheduler.port, PORT);
    }

    #[test]
    fn only_its_own_processes_are_asked() {
        let of = |name: &str, line: &[&str]| {
            is_scheduler(name, || line.iter().map(|w| w.to_string()).collect())
        };
        assert!(of("LLM Scheduler.exe", &[]));
        assert!(of("python.exe", &["python.exe", "desktop.py", "--replace"]));
        assert!(!of(
            "python.exe",
            &["python.exe", "-m", "uvicorn", "app.main:app"]
        ));
        assert!(!of("node.exe", &["node", "desktop.py"]));
    }
}
