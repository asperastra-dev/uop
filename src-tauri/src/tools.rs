//! Detects developer tools and their versions.

use std::{
    collections::BTreeMap,
    io::{Read, Seek},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};

use crate::{
    error::{AppError, Result},
    process, programs,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Tool {
    Python,
    Node,
    Git,
    GitHubCli,
    Docker,
    Rust,
    Uv,
    VsCode,
    Ollama,
    LmStudio,
    Hermes,
    ClaudeCode,
    Codex,
}

/// In the order of the page.
const ALL: [Tool; 13] = [
    Tool::Python,
    Tool::Node,
    Tool::Git,
    Tool::GitHubCli,
    Tool::Docker,
    Tool::Rust,
    Tool::Uv,
    Tool::VsCode,
    Tool::Ollama,
    Tool::LmStudio,
    Tool::Hermes,
    Tool::ClaudeCode,
    Tool::Codex,
];

pub type ToolPaths = BTreeMap<Tool, PathBuf>;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ToolState {
    Found,
    /// The program is there but did not tell its version.
    VersionUnknown,
    NotFound,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolReport {
    pub tool: Tool,
    pub state: ToolState,
    /// The program that `version` belongs to. For a chosen path also when it is gone.
    pub path: Option<PathBuf>,
    pub version: Option<String>,
    /// The user chose this path, so nothing else was tried.
    pub chosen: bool,
}

pub fn detect_all(chosen: &ToolPaths) -> Vec<ToolReport> {
    thread::scope(|scope| {
        ALL.map(|tool| {
            let path = chosen.get(&tool).cloned();
            (tool, scope.spawn(move || detect(tool, path)))
        })
        .into_iter()
        .map(|(tool, work)| {
            work.join()
                .unwrap_or_else(|_| report(tool, ToolState::NotFound, None, None))
        })
        .collect()
    })
}

/// The program of a tool, without asking whether it works.
pub fn program(tool: Tool, chosen: &ToolPaths) -> Option<PathBuf> {
    (chosen.get(&tool).cloned()).or_else(|| candidates(tool).into_iter().next())
}

fn detect(tool: Tool, chosen: Option<PathBuf>) -> ToolReport {
    if let Some(path) = chosen {
        let (state, version) = match (path.is_file(), version_of(tool, &path)) {
            (false, _) => (ToolState::NotFound, None),
            (true, None) => (ToolState::VersionUnknown, None),
            (true, version) => (ToolState::Found, version),
        };
        return ToolReport {
            chosen: true,
            ..report(tool, state, Some(path), version)
        };
    }
    let mut silent = None;
    for path in candidates(tool) {
        if let Some(version) = version_of(tool, &path) {
            return report(tool, ToolState::Found, Some(path), Some(version));
        }
        if !is_store_placeholder(&path) {
            silent = silent.or(Some(path));
        }
    }
    match silent {
        Some(path) => report(tool, ToolState::VersionUnknown, Some(path), None),
        None => report(tool, ToolState::NotFound, None, None),
    }
}

fn report(
    tool: Tool,
    state: ToolState,
    path: Option<PathBuf>,
    version: Option<String>,
) -> ToolReport {
    ToolReport {
        tool,
        state,
        path,
        version,
        chosen: false,
    }
}

fn candidates(tool: Tool) -> Vec<PathBuf> {
    let names: &[&str] = match tool {
        Tool::Python if cfg!(windows) => &["python", "python3"],
        Tool::Python => &["python3", "python"],
        Tool::Node => &["node"],
        Tool::Git => &["git"],
        Tool::GitHubCli => &["gh"],
        Tool::Docker => &["docker"],
        Tool::Rust => &["rustc"],
        Tool::Uv => &["uv"],
        Tool::VsCode => &["code"],
        Tool::Ollama => &["ollama"],
        Tool::LmStudio => &["lms"],
        Tool::Hermes => &["hermes"],
        Tool::ClaudeCode => &["claude"],
        Tool::Codex => &["codex"],
    };
    let mut found: Vec<PathBuf> = names
        .iter()
        .flat_map(|name| programs::find_all(name, Path::new("")))
        .collect();
    found.extend(usual_places(tool).into_iter().filter(|p| p.is_file()));
    found
}

/// Where the official installers put a tool, in case the search path lacks it.
fn usual_places(tool: Tool) -> Vec<PathBuf> {
    if cfg!(windows) {
        let (base, rest) = match tool {
            Tool::Python => return vec![],
            Tool::Node => ("ProgramFiles", r"nodejs\node.exe"),
            Tool::Git => ("ProgramFiles", r"Git\cmd\git.exe"),
            Tool::GitHubCli => ("ProgramFiles", r"GitHub CLI\gh.exe"),
            Tool::Docker => ("ProgramFiles", r"Docker\Docker\resources\bin\docker.exe"),
            Tool::Rust => ("USERPROFILE", r".cargo\bin\rustc.exe"),
            Tool::Uv => ("USERPROFILE", r".local\bin\uv.exe"),
            Tool::VsCode => ("LOCALAPPDATA", r"Programs\Microsoft VS Code\bin\code.cmd"),
            Tool::Ollama => ("LOCALAPPDATA", r"Programs\Ollama\ollama.exe"),
            Tool::LmStudio => ("USERPROFILE", r".lmstudio\bin\lms.exe"),
            Tool::Hermes => ("LOCALAPPDATA", r"hermes\bin\hermes.exe"),
            Tool::ClaudeCode => ("USERPROFILE", r".local\bin\claude.exe"),
            Tool::Codex => ("APPDATA", r"npm\codex.cmd"),
        };
        return std::env::var_os(base)
            .map(|dir| Path::new(&dir).join(rest))
            .into_iter()
            .collect();
    }
    let in_home = match tool {
        Tool::Ollama => return vec!["/usr/local/bin/ollama".into()],
        Tool::Rust => ".cargo/bin/rustc",
        Tool::Uv => ".local/bin/uv",
        Tool::LmStudio => ".lmstudio/bin/lms",
        Tool::Hermes => ".local/bin/hermes",
        Tool::ClaudeCode => ".local/bin/claude",
        _ => return vec![],
    };
    std::env::var_os("HOME")
        .map(|home| Path::new(&home).join(in_home))
        .into_iter()
        .collect()
}

/// Windows ships a `python.exe` that only opens the Microsoft Store.
fn is_store_placeholder(path: &Path) -> bool {
    path.components()
        .any(|c| c.as_os_str().eq_ignore_ascii_case("WindowsApps"))
}

fn version_of(tool: Tool, path: &Path) -> Option<String> {
    let mut command = Command::new(path);
    command.arg(match tool {
        // Its version is documented only as a part of the help.
        Tool::LmStudio => "--help",
        _ => "--version",
    });
    let output = output_within(&mut command, Duration::from_secs(10))?;
    find_version(&String::from_utf8_lossy(&output))
}

/// The first word that looks like a version, such as `3.14.2` or `v24.11.1`.
fn find_version(text: &str) -> Option<String> {
    text.split_whitespace()
        .map(|word| {
            word.trim_start_matches(['(', 'v'])
                .trim_end_matches([',', ')', ';'])
        })
        .find(|word| {
            let mut parts = word.split('.');
            let numeric =
                |p: Option<&str>| p.is_some_and(|p| p.starts_with(|c: char| c.is_ascii_digit()));
            numeric(parts.next()) && numeric(parts.next())
        })
        .map(str::to_owned)
}

/// Runs a short command and returns what it printed. `None` if it failed or hung.
pub fn output_within(command: &mut Command, limit: Duration) -> Option<Vec<u8>> {
    // A file, unlike a pipe, cannot fill up and block the command.
    let mut file = tempfile::tempfile().ok()?;
    process::hide_window(command);
    let mut child = command
        .stdin(Stdio::null())
        .stdout(file.try_clone().ok()?)
        .stderr(file.try_clone().ok()?)
        .spawn()
        .ok()?;
    let deadline = Instant::now() + limit;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(15)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    };
    let mut output = Vec::new();
    file.rewind().ok()?;
    file.read_to_end(&mut output).ok()?;
    status.success().then_some(output)
}

pub fn check_path(path: &Path) -> Result<()> {
    if !path.is_absolute() || !path.is_file() {
        return Err(AppError::invalid("Choose the program file itself."));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_version_each_tool_prints() {
        for (text, version) in [
            ("Python 3.14.2\n", "3.14.2"),
            ("v24.11.1", "24.11.1"),
            ("git version 2.52.0.windows.1", "2.52.0.windows.1"),
            ("Docker version 29.1.3, build f52814d", "29.1.3"),
            ("lms is LM Studio's CLI utility. (v0.0.47)", "0.0.47"),
            (
                "Warning: could not connect to a running Ollama instance\nWarning: client version is 0.13.5",
                "0.13.5",
            ),
        ] {
            assert_eq!(find_version(text).as_deref(), Some(version));
        }
        assert_eq!(
            find_version("Python was not found; run without arguments."),
            None
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_chosen_path_is_reported_as_it_is() {
        use std::{fs, os::unix::fs::PermissionsExt};
        let dir = tempfile::tempdir().unwrap();
        let program = |name: &str, body: &str| {
            let path = dir.path().join(name);
            fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
            fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
            path
        };
        let state = |path: PathBuf| detect(Tool::Git, Some(path)).state;
        assert_eq!(
            state(program("good tool", "echo version 1.2.3")),
            ToolState::Found
        );
        assert_eq!(
            state(program("broken", "exit 3")),
            ToolState::VersionUnknown
        );
        assert_eq!(state(dir.path().join("gone")), ToolState::NotFound);
    }

    #[cfg(unix)]
    #[test]
    fn a_command_that_hangs_is_given_up() {
        let mut command = Command::new("sleep");
        command.arg("30");
        let start = Instant::now();
        assert_eq!(
            output_within(&mut command, Duration::from_millis(100)),
            None
        );
        assert!(start.elapsed() < Duration::from_secs(5));
    }
}
