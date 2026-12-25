//! The platform side of services: starting, recognising and stopping processes.

use std::{
    io,
    process::{Child, Command, Stdio},
    thread,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};

/// One particular process. The system reuses PIDs, so a PID alone could name a
/// stranger. `started` tells them apart and stays the same for a process's life.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProcessId {
    pub pid: u32,
    pub started: String,
}

impl ProcessId {
    /// `None` when no such process is running or its details are off limits.
    pub fn of(pid: u32) -> Option<Self> {
        platform::started(pid).map(|started| Self { pid, started })
    }

    pub fn is_alive(&self) -> bool {
        Self::of(self.pid).as_ref() == Some(self)
    }
}

/// Starts a process that outlives UOP and needs no terminal.
pub fn spawn(command: &mut Command) -> io::Result<Child> {
    command.stdin(Stdio::null());
    platform::spawn(command)
}

/// Keeps console programs that UOP runs for itself from flashing a window.
pub fn hide_window(command: &mut Command) {
    platform::hide_window(command);
}

/// Blocks until a process that is not a child of this UOP ends.
/// Returns the exit code where the system still tells it.
pub fn wait(process: &ProcessId) -> Option<i32> {
    platform::wait(process)
}

/// Stops the process with everything it started. Programs that can be asked to
/// close get `grace` to do so. Returns false if something is still running.
pub fn stop_tree(root: &ProcessId, grace: Duration) -> bool {
    platform::stop_tree(root, grace)
}

/// Waits until all are gone. Returns false if time ran out first.
fn wait_for_all(processes: &[ProcessId], limit: Duration) -> bool {
    let deadline = Instant::now() + limit;
    while processes.iter().any(ProcessId::is_alive) {
        if Instant::now() >= deadline {
            return false;
        }
        thread::sleep(Duration::from_millis(50));
    }
    true
}

/// The process and all its living descendants, parents first.
fn tree(root: &ProcessId) -> Vec<ProcessId> {
    let mut system = System::new();
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    let parents: Vec<(u32, u32)> = system
        .processes()
        .iter()
        .filter_map(|(pid, p)| Some((pid.as_u32(), p.parent()?.as_u32())))
        .collect();
    let mut found = vec![root.clone()];
    let mut next = 0;
    while next < found.len() {
        let parent = found[next].clone();
        for (pid, _) in parents.iter().filter(|(_, p)| *p == parent.pid) {
            if found.iter().any(|f| f.pid == *pid) {
                continue;
            }
            // A child older than its parent belonged to an earlier owner of that PID.
            if let Some(child) =
                ProcessId::of(*pid).filter(|c| !platform::is_older(&c.started, &parent.started))
            {
                found.push(child);
            }
        }
        next += 1;
    }
    found
}

#[cfg(unix)]
mod platform {
    use super::*;
    use std::os::unix::process::CommandExt;

    pub fn hide_window(_: &mut Command) {}

    pub fn spawn(command: &mut Command) -> io::Result<Child> {
        // SAFETY: setsid is async-signal-safe and touches no memory.
        // A session of its own keeps the service alive when UOP's terminal closes.
        unsafe {
            command.pre_exec(|| {
                if libc::setsid() == -1 {
                    return Err(io::Error::last_os_error());
                }
                Ok(())
            });
        }
        command.spawn()
    }

    #[cfg(target_os = "linux")]
    pub fn started(pid: u32) -> Option<String> {
        use std::{fs, sync::OnceLock};
        // Clock ticks since boot, unlike the time of day, never shift for a process.
        static BOOT: OnceLock<String> = OnceLock::new();
        let boot = BOOT.get_or_init(|| {
            fs::read_to_string("/proc/sys/kernel/random/boot_id")
                .unwrap_or_default()
                .trim()
                .to_owned()
        });
        let stat = fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
        // The name in brackets may hold spaces and brackets itself.
        let mut fields = stat.rsplit_once(')')?.1.split_whitespace();
        let state = fields.next()?;
        if matches!(state, "Z" | "X") {
            return None;
        }
        Some(format!("{boot}:{}", fields.nth(18)?))
    }

    #[cfg(not(target_os = "linux"))]
    pub fn started(pid: u32) -> Option<String> {
        let pid = sysinfo::Pid::from_u32(pid);
        let mut system = System::new();
        system.refresh_processes_specifics(
            ProcessesToUpdate::Some(&[pid]),
            true,
            ProcessRefreshKind::nothing(),
        );
        let process = system.process(pid)?;
        (process.status() != sysinfo::ProcessStatus::Zombie)
            .then(|| process.start_time().to_string())
    }

    pub fn is_older(a: &str, b: &str) -> bool {
        let time = |s: &str| s.rsplit(':').next().and_then(|t| t.parse::<u64>().ok());
        time(a) < time(b)
    }

    pub fn wait(process: &ProcessId) -> Option<i32> {
        while process.is_alive() {
            thread::sleep(Duration::from_secs(1));
        }
        None
    }

    pub fn stop_tree(root: &ProcessId, grace: Duration) -> bool {
        let all = tree(root);
        // `spawn` made the root the leader of a group with the same number. The
        // group also holds processes whose parent has already ended.
        let signal = |kind| {
            // SAFETY: plain system calls. The members were verified a moment ago.
            unsafe {
                if libc::getpgid(root.pid as i32) == root.pid as i32 || group_exists(root.pid) {
                    libc::kill(-(root.pid as i32), kind);
                }
                for p in all.iter().filter(|p| p.is_alive()) {
                    libc::kill(p.pid as i32, kind);
                }
            }
        };
        if !root.is_alive() {
            return true;
        }
        signal(libc::SIGTERM);
        let deadline = Instant::now() + grace;
        while Instant::now() < deadline {
            if !group_exists(root.pid) && !all.iter().any(ProcessId::is_alive) {
                return true;
            }
            thread::sleep(Duration::from_millis(50));
        }
        signal(libc::SIGKILL);
        wait_for_all(&all, Duration::from_secs(3))
    }

    /// A group number is not reused while the group has members.
    fn group_exists(pid: u32) -> bool {
        // SAFETY: signal 0 only checks, it sends nothing.
        unsafe { libc::kill(-(pid as i32), 0) == 0 }
    }
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::os::windows::process::CommandExt;
    use windows_sys::Win32::{
        Foundation::{CloseHandle, FILETIME, HANDLE, WAIT_OBJECT_0},
        System::Threading::{
            GetExitCodeProcess, GetProcessTimes, OpenProcess, TerminateProcess,
            WaitForSingleObject, CREATE_BREAKAWAY_FROM_JOB, CREATE_NEW_PROCESS_GROUP,
            CREATE_NO_WINDOW, INFINITE, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
            PROCESS_TERMINATE,
        },
    };

    pub fn hide_window(command: &mut Command) {
        command.creation_flags(CREATE_NO_WINDOW);
    }

    pub fn spawn(command: &mut Command) -> io::Result<Child> {
        let flags = CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP;
        // Whatever started UOP may have put it in a job that ends all its members
        // together. Leaving the job is not always allowed, so try without as well.
        command
            .creation_flags(flags | CREATE_BREAKAWAY_FROM_JOB)
            .spawn()
            .or_else(|e| match e.kind() {
                io::ErrorKind::PermissionDenied => command.creation_flags(flags).spawn(),
                _ => Err(e),
            })
    }

    /// An open handle. While it is held, Windows does not reuse the PID.
    struct Handle(HANDLE);

    impl Drop for Handle {
        fn drop(&mut self) {
            // SAFETY: the handle came from OpenProcess and is closed only here.
            unsafe { CloseHandle(self.0) };
        }
    }

    impl Handle {
        fn open(pid: u32, access: u32) -> Option<Self> {
            let access = access | PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE;
            // SAFETY: OpenProcess has no memory arguments.
            let handle = unsafe { OpenProcess(access, 0, pid) };
            (!handle.is_null()).then_some(Self(handle))
        }

        fn started(&self) -> Option<String> {
            let mut times = [FILETIME {
                dwLowDateTime: 0,
                dwHighDateTime: 0,
            }; 4];
            let [created, exited, kernel, user] = &mut times;
            // SAFETY: the handle is open and all four pointers are valid.
            let ok = unsafe { GetProcessTimes(self.0, created, exited, kernel, user) };
            let ticks =
                (u64::from(times[0].dwHighDateTime) << 32) | u64::from(times[0].dwLowDateTime);
            (ok != 0).then(|| ticks.to_string())
        }

        fn ended_within(&self, milliseconds: u32) -> bool {
            // SAFETY: the handle is open and allows waiting.
            unsafe { WaitForSingleObject(self.0, milliseconds) == WAIT_OBJECT_0 }
        }

        fn exit_code(&self) -> Option<i32> {
            let mut code = 0;
            // SAFETY: the handle is open and the pointer is valid.
            let ok = unsafe { GetExitCodeProcess(self.0, &mut code) };
            (ok != 0).then_some(code as i32)
        }
    }

    fn open(process: &ProcessId, access: u32) -> Option<Handle> {
        Handle::open(process.pid, access).filter(|h| h.started().as_ref() == Some(&process.started))
    }

    pub fn started(pid: u32) -> Option<String> {
        // An ended process can still be opened while anyone holds a handle to it.
        Handle::open(pid, 0)
            .filter(|h| !h.ended_within(0))?
            .started()
    }

    pub fn is_older(a: &str, b: &str) -> bool {
        a.parse::<u64>().ok() < b.parse::<u64>().ok()
    }

    pub fn wait(process: &ProcessId) -> Option<i32> {
        let handle = open(process, 0)?;
        handle.ended_within(INFINITE);
        handle.exit_code()
    }

    /// Windows has no general way to ask a program without a window to close.
    pub fn stop_tree(root: &ProcessId, _grace: Duration) -> bool {
        if !root.is_alive() {
            return true;
        }
        // Processes may start others while they are being stopped, so look again.
        for _ in 0..5 {
            let all = tree(root);
            for process in &all {
                if let Some(handle) = open(process, PROCESS_TERMINATE) {
                    // SAFETY: the handle is open, verified and allows terminating.
                    unsafe { TerminateProcess(handle.0, 1) };
                }
            }
            if !wait_for_all(&all, Duration::from_secs(3)) {
                return false;
            }
            if tree(root).len() == 1 {
                return true;
            }
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A shell that starts a second long process and waits for it.
    fn family() -> Child {
        #[cfg(windows)]
        let mut command = {
            let mut c = Command::new("cmd.exe");
            c.args(["/c", "cmd.exe /c ping -n 60 127.0.0.1 & exit 0"]);
            c
        };
        #[cfg(unix)]
        let mut command = {
            let mut c = Command::new("sh");
            c.args(["-c", "sh -c 'sleep 60; true'; true"]);
            c
        };
        spawn(command.stdout(Stdio::null()).stderr(Stdio::null())).unwrap()
    }

    fn wait_for_tree(root: &ProcessId, size: usize) -> Vec<ProcessId> {
        for _ in 0..100 {
            let all = tree(root);
            if all.len() >= size {
                return all;
            }
            thread::sleep(Duration::from_millis(50));
        }
        panic!("the family did not start");
    }

    #[test]
    fn stopping_ends_the_whole_tree() {
        let mut child = family();
        let root = ProcessId::of(child.id()).unwrap();
        let all = wait_for_tree(&root, 3);
        let reaper = thread::spawn(move || child.wait().unwrap());
        assert!(stop_tree(&root, Duration::from_secs(1)));
        assert!(!reaper.join().unwrap().success());
        assert!(all.iter().all(|p| !p.is_alive()));
    }

    #[test]
    fn a_reused_pid_is_not_touched() {
        let mut child = family();
        let real = ProcessId::of(child.id()).unwrap();
        let earlier = ProcessId {
            started: "1".into(),
            ..real.clone()
        };
        assert!(!earlier.is_alive());
        assert!(stop_tree(&earlier, Duration::from_millis(100)));
        assert!(real.is_alive());
        let reaper = thread::spawn(move || child.wait());
        assert!(stop_tree(&real, Duration::from_secs(1)));
        reaper.join().unwrap().unwrap();
    }
}
