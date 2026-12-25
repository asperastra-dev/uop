//! Finds programs the way a terminal would.

use std::{
    ffi::{OsStr, OsString},
    path::{Path, PathBuf},
    sync::OnceLock,
};

/// Every match for `name`, in the order of the search path.
/// A name with a folder in it is looked up from `cwd` instead.
pub fn find_all(name: impl AsRef<OsStr>, cwd: &Path) -> Vec<PathBuf> {
    which::which_in_all(name, Some(search_path()), cwd)
        .map(Iterator::collect)
        .unwrap_or_default()
}

/// The folders to search. An app started from a menu does not get what the
/// shell profile adds on Linux and macOS, such as nvm or Homebrew.
pub fn search_path() -> &'static OsStr {
    static PATH: OnceLock<OsString> = OnceLock::new();
    PATH.get_or_init(|| {
        let own = std::env::var_os("PATH").unwrap_or_default();
        #[cfg(unix)]
        if let Some(shell) = shell_path() {
            let mut all: Vec<PathBuf> = std::env::split_paths(&shell).collect();
            for path in std::env::split_paths(&own) {
                if !all.contains(&path) {
                    all.push(path);
                }
            }
            return std::env::join_paths(all).unwrap_or(own);
        }
        own
    })
}

#[cfg(unix)]
fn shell_path() -> Option<OsString> {
    use std::{os::unix::ffi::OsStringExt, process::Command, time::Duration};
    const MARK: &str = "__UOP_PATH__";
    let shell = std::env::var_os("SHELL").filter(|s| !s.is_empty())?;
    // printenv prints the exported form, which is the same in every shell.
    let script = format!("echo {MARK}; printenv PATH; echo {MARK}");
    let mut command = Command::new(shell);
    command.args(["-ilc", &script]);
    let output = crate::tools::output_within(&mut command, Duration::from_secs(4))?;
    // Profiles may print greetings, so only the part between the marks counts.
    let text = String::from_utf8_lossy(&output).into_owned();
    let path = text.split(MARK).nth(1)?.trim();
    (!path.is_empty()).then(|| OsString::from_vec(path.as_bytes().to_vec()))
}
