//! What Git knows about a project folder. It only reads, and never asks a server.

use std::{
    path::{Path, PathBuf},
    process::Command,
    time::Duration,
};

use serde::Serialize;

use crate::{
    error::{AppError, Result},
    tools::output_within,
};

/// A large repository can take a while when nothing of it is in memory.
const LIMIT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    /// `None` when a commit is checked out instead of a branch.
    pub branch: Option<String>,
    /// Files in the project folder that differ from the last commit, new ones too.
    pub changed: usize,
    /// Commits that no remote has, as far as this computer knows. `None` without a remote.
    pub unpushed: Option<usize>,
    /// `None` before the first commit.
    pub last_commit: Option<Commit>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Commit {
    pub at: u64,
    pub subject: String,
}

/// `None` when the folder is in no repository.
pub fn status(git: Option<PathBuf>, folder: &Path) -> Result<Option<GitStatus>> {
    // Looked up here, because Git says the same about a folder that it refuses to read.
    if !folder.ancestors().any(|dir| dir.join(".git").exists()) {
        return Ok(None);
    }
    let git = git.ok_or_else(|| AppError::not_found("Git was not found on this computer."))?;
    let run = |args: &[&str]| -> Result<String> {
        let mut command = Command::new(&git);
        command
            // Nothing is locked, so a commit at the same moment does not fail.
            .arg("--no-optional-locks")
            // A repository can name a program for this, and looking must not start one.
            .args(["-c", "core.fsmonitor=false"])
            .arg("-C")
            .arg(folder)
            .args(args)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("LC_ALL", "C");
        output_within(&mut command, LIMIT)
            .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
            .ok_or_else(|| {
                AppError::io(format!(
                    "Git could not read {}. Run “git status” there to see why.",
                    folder.display()
                ))
            })
    };

    let (branch, committed, changed) = read_status(&run(&[
        "status",
        "--porcelain=v2",
        "--branch",
        // Otherwise a new folder counts as one, however many files it has.
        "--untracked-files=all",
        "--",
        ".",
    ])?);
    let last_commit = match committed {
        true => read_commit(&run(&["log", "-1", "--format=commit %ct %s"])?),
        false => None,
    };
    let has_remote = run(&["remote", "-v"])?.contains('\t');
    let unpushed = match (has_remote, committed) {
        (false, _) => None,
        (true, false) => Some(0),
        (true, true) => run(&["rev-list", "--count", "HEAD", "--not", "--remotes"])?
            .lines()
            .find_map(|line| line.trim().parse().ok()),
    };
    Ok(Some(GitStatus {
        branch,
        changed,
        unpushed,
        last_commit,
    }))
}

/// The branch, whether it has a commit, and how many files changed. Git can print
/// warnings in between, so only lines of a known form count.
fn read_status(text: &str) -> (Option<String>, bool, usize) {
    let mut branch = None;
    let mut committed = false;
    let mut changed = 0;
    for line in text.lines() {
        if let Some(name) = line.strip_prefix("# branch.head ") {
            branch = Some(name.to_owned()).filter(|n| n != "(detached)");
        } else if let Some(id) = line.strip_prefix("# branch.oid ") {
            committed = id != "(initial)";
        } else if ["1 ", "2 ", "u ", "? "].iter().any(|p| line.starts_with(p)) {
            changed += 1;
        }
    }
    (branch, committed, changed)
}

fn read_commit(text: &str) -> Option<Commit> {
    let line = text.lines().find_map(|line| line.strip_prefix("commit "))?;
    let (seconds, subject) = line.split_once(' ').unwrap_or((line, ""));
    Some(Commit {
        at: seconds.parse::<u64>().ok()? * 1000,
        subject: subject.to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn git(folder: &Path, args: &[&str]) {
        let done = Command::new("git")
            .args(["-c", "user.name=T", "-c", "user.email=t@example.com"])
            .arg("-C")
            .arg(folder)
            .args(args)
            .output()
            .unwrap();
        assert!(done.status.success(), "{done:?}");
    }

    #[test]
    fn tells_what_is_not_committed_and_not_pushed() {
        let Some(program) = crate::programs::find_all("git", Path::new(""))
            .into_iter()
            .next()
        else {
            return;
        };
        let dir = tempfile::tempdir().unwrap();
        let (remote, project) = (dir.path().join("remote"), dir.path().join("Môj projekt"));
        fs::create_dir(&remote).unwrap();
        fs::create_dir(&project).unwrap();
        let read = |folder: &Path| status(Some(program.clone()), folder).unwrap();
        assert_eq!(read(&project), None);

        git(&project, &["init", "-b", "main"]);
        fs::write(project.join("a b.txt"), "1").unwrap();
        let new = read(&project).unwrap();
        assert_eq!((new.changed, new.unpushed), (1, None));
        assert_eq!(new.last_commit, None);

        git(&project, &["add", "."]);
        git(&project, &["commit", "-m", "First version"]);
        git(&remote, &["init", "--bare"]);
        git(
            &project,
            &["remote", "add", "origin", remote.to_str().unwrap()],
        );
        let committed = read(&project).unwrap();
        assert_eq!(committed.branch.as_deref(), Some("main"));
        assert_eq!((committed.changed, committed.unpushed), (0, Some(1)));
        assert_eq!(committed.last_commit.unwrap().subject, "First version");

        git(&project, &["push", "origin", "main"]);
        assert_eq!(read(&project).unwrap().unpushed, Some(0));

        // A project can be a folder of a larger repository, and only its files count.
        fs::create_dir(project.join("site")).unwrap();
        fs::write(project.join("a b.txt"), "2").unwrap();
        assert_eq!(read(&project).unwrap().changed, 1);
        assert_eq!(read(&project.join("site")).unwrap().changed, 0);
        for name in ["a", "b"] {
            fs::write(project.join("site").join(name), "").unwrap();
        }
        assert_eq!(read(&project).unwrap().changed, 3);
    }

    #[test]
    fn a_missing_git_is_only_a_problem_for_a_repository() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(status(None, dir.path()).unwrap(), None);
        fs::create_dir(dir.path().join(".git")).unwrap();
        assert_eq!(status(None, dir.path()).unwrap_err().code, "not_found");
    }
}
