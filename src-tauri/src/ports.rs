//! TCP listeners on this machine.

use std::{
    ffi::OsString,
    io::{ErrorKind, Read, Write},
    net::{IpAddr, Ipv4Addr, Ipv6Addr, TcpStream},
    path::{Path, PathBuf},
    time::Duration,
};

use netstat2::{get_sockets_info, AddressFamilyFlags, ProtocolFlags, ProtocolSocketInfo, TcpState};
use serde::Serialize;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

use crate::error::{AppError, Result};

const ANSWER_LIMIT: Duration = Duration::from_millis(1500);

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Listener {
    pub port: u16,
    pub address: IpAddr,
    /// Unknown when the system does not show other users' processes.
    pub pid: Option<u32>,
    pub process_name: Option<String>,
}

pub fn list() -> Result<Vec<Listener>> {
    let sockets = get_sockets_info(
        AddressFamilyFlags::IPV4 | AddressFamilyFlags::IPV6,
        ProtocolFlags::TCP,
    )
    .map_err(|e| AppError::io(format!("Could not list the open ports: {e}")))?;
    let mut system = System::new();
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    let mut listeners: Vec<Listener> = sockets
        .into_iter()
        .filter_map(|socket| {
            let ProtocolSocketInfo::Tcp(tcp) = socket.protocol_socket_info else {
                return None;
            };
            if tcp.state != TcpState::Listen {
                return None;
            }
            // Servers that fork share one socket. The oldest is the one to name.
            let pid = socket.associated_pids.into_iter().filter(|p| *p != 0).min();
            Some(Listener {
                port: tcp.local_port,
                address: tcp.local_addr,
                process_name: pid
                    .and_then(|p| system.process(Pid::from_u32(p)))
                    .map(|p| p.name().to_string_lossy().into_owned())
                    .filter(|n| !n.is_empty()),
                pid,
            })
        })
        .collect();
    listeners.sort();
    listeners.dedup();
    Ok(listeners)
}

/// What a listener speaks and how its process was started, as far as that can be told.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Origin {
    protocol: Protocol,
    #[serde(flatten)]
    command: Command,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Protocol {
    Http,
    Https,
    /// Anything that did not answer like a web server.
    Tcp,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
struct Command {
    program: Option<String>,
    args: Vec<String>,
    folder: Option<PathBuf>,
}

pub fn origin(port: u16, address: IpAddr, pid: Option<u32>) -> Result<Origin> {
    // The PID may belong to another program by now, so it has to listen there still.
    let listens = |l: &Listener| l.port == port && l.pid == pid;
    let command = match pid {
        Some(pid) if list()?.iter().any(listens) => command_of(pid),
        _ => Command::default(),
    };
    Ok(Origin {
        protocol: protocol(port, address),
        command,
    })
}

/// Asks for the front page and looks at how the answer begins.
fn protocol(port: u16, address: IpAddr) -> Protocol {
    let target = match address {
        IpAddr::V4(a) if a.is_unspecified() => Ipv4Addr::LOCALHOST.into(),
        IpAddr::V6(a) if a.is_unspecified() => Ipv6Addr::LOCALHOST.into(),
        other => other,
    };
    let ask = || -> std::io::Result<Vec<u8>> {
        let mut socket = TcpStream::connect_timeout(&(target, port).into(), ANSWER_LIMIT)?;
        socket.set_read_timeout(Some(ANSWER_LIMIT))?;
        socket.write_all(b"HEAD / HTTP/1.0\r\n\r\n")?;
        let mut answer = vec![0; 512];
        let length = socket.read(&mut answer)?;
        answer.truncate(length);
        Ok(answer)
    };
    let secure_port = matches!(port, 443 | 8443);
    match ask() {
        // Servers for HTTPS answer plain text with a TLS alert or an HTTP error.
        Ok(answer) if answer.starts_with(&[0x15, 0x03]) => Protocol::Https,
        Ok(answer) if answer.starts_with(b"HTTP/") => {
            let bad_request = answer.get(9..12) == Some(b"400");
            if bad_request && secure_port {
                Protocol::Https
            } else {
                Protocol::Http
            }
        }
        // A web server can be slow with its first page, while a database refuses at once.
        Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => Protocol::Http,
        _ if secure_port => Protocol::Https,
        _ => Protocol::Tcp,
    }
}

/// The words a process was started with. Empty when the system does not show them.
pub fn command_line(pid: u32) -> Vec<String> {
    let system = with_command(pid);
    let words = system
        .process(Pid::from_u32(pid))
        .map_or(&[][..], |p| p.cmd());
    words
        .iter()
        .map(|w| w.to_string_lossy().into_owned())
        .collect()
}

fn with_command(pid: u32) -> System {
    let mut system = System::new();
    system.refresh_processes_specifics(
        ProcessesToUpdate::Some(&[Pid::from_u32(pid)]),
        true,
        ProcessRefreshKind::nothing()
            .with_cmd(UpdateKind::Always)
            .with_cwd(UpdateKind::Always),
    );
    system
}

fn command_of(pid: u32) -> Command {
    let system = with_command(pid);
    let process = system.process(Pid::from_u32(pid));
    process.map_or_else(Command::default, |p| {
        // Windows ends the folder with a separator. This drops it.
        let folder = p.cwd().map(|f| f.components().collect::<PathBuf>());
        let folder = folder.filter(|f| f.is_absolute());
        let program = program_of(p.cmd(), folder.as_deref());
        let args = p.cmd().iter().skip(1);
        Command {
            args: match program {
                Some(_) => args.map(|a| a.to_string_lossy().into_owned()).collect(),
                None => vec![],
            },
            program,
            folder,
        }
    })
}

/// The first word of a command, if it can start the program again. Some programs
/// replace their command with a title such as `next-server (v15)`.
fn program_of(cmd: &[OsString], folder: Option<&Path>) -> Option<String> {
    let word = cmd.first()?.to_string_lossy();
    let path = Path::new(word.as_ref());
    if path.components().count() > 1 {
        let full: PathBuf = folder
            .unwrap_or(Path::new(""))
            .join(path)
            .components()
            .collect();
        let usable = full.is_absolute() && full.is_file();
        return usable.then(|| full.to_string_lossy().into_owned());
    }
    let bare = !word.is_empty() && !word.contains([' ', ':', '(']);
    bare.then(|| word.into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_a_listener_of_this_process() {
        let socket = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let at = socket.local_addr().unwrap();
        let found = list().unwrap();
        let own = found.iter().find(|l| l.port == at.port()).unwrap();
        assert_eq!(own.address, at.ip());
        assert_eq!(own.pid, Some(std::process::id()));
        assert!(own.process_name.is_some());

        let me = Some(std::process::id());
        let from = origin(at.port(), at.ip(), me).unwrap().command;
        assert_eq!(from.folder, std::env::current_dir().ok());
        assert!(Path::new(&from.program.unwrap()).is_file());
        drop(socket);
        let gone = origin(at.port(), at.ip(), me).unwrap().command;
        assert_eq!(gone, Command::default());
    }

    #[test]
    fn only_a_web_server_gets_a_web_address() {
        let answering = |answer: &'static [u8]| {
            let socket = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let at = socket.local_addr().unwrap();
            std::thread::spawn(move || {
                let mut client = socket.accept().unwrap().0;
                let _ = client.read(&mut [0; 64]);
                let _ = client.write_all(answer);
            });
            protocol(at.port(), at.ip())
        };
        assert_eq!(answering(b"HTTP/1.1 404 Not Found\r\n\r\n"), Protocol::Http);
        assert_eq!(answering(b"-ERR unknown command\r\n"), Protocol::Tcp);
        assert_eq!(answering(b""), Protocol::Tcp);
        assert_eq!(answering(&[0x15, 0x03, 0x01, 0, 2, 2, 22]), Protocol::Https);
    }

    #[test]
    fn a_title_is_not_taken_for_a_program() {
        let of = |text: &str| program_of(&[text.into()], Some(Path::new("/")));
        assert_eq!(of("node"), Some("node".into()));
        assert_eq!(of("next-server (v15.1.0)"), None);
        assert_eq!(of("postgres: writer"), None);
        assert_eq!(of("./gone/server"), None);
        assert_eq!(program_of(&[], None), None);
    }
}
