//! What a service is busy with after its launch, as far as its output tells.

/// Long lines are for the output of the service, not for one line next to its name.
const LINE_LIMIT: usize = 300;

#[derive(Debug, Default, PartialEq)]
pub struct Progress {
    /// Cargo or Docker is still making the program that the service runs.
    pub building: bool,
    /// The last line with something in it.
    pub last_line: Option<String>,
}

/// Reads the end of a log.
pub fn read(log: &str) -> Progress {
    let mut progress = Progress::default();
    for line in log.lines() {
        let line = shown(line);
        if let Some(building) = build_step(&line) {
            progress.building = building;
        }
        if !line.trim().is_empty() {
            progress.last_line = Some(line);
        }
    }
    progress.last_line = (progress.last_line).map(|l| l.trim().chars().take(LINE_LIMIT).collect());
    progress
}

/// Whether a line begins or goes on with a build, or ends one. `None` for all others.
/// Only for tools whose words are certain, because a wrong guess would stay on the page.
fn build_step(line: &str) -> Option<bool> {
    // Cargo and the Tauri CLI end the first word of a step at the twelfth letter.
    if let Some((word, rest)) = line.split_at_checked(12) {
        if word.starts_with(' ') && rest.starts_with(' ') {
            match word.trim_start() {
                "Compiling" | "Checking" | "Building" | "Downloading" | "Downloaded"
                | "Updating" | "Locking" | "Blocking" => return Some(true),
                // `tauri dev` says it before it builds, Cargo when it starts what it built.
                "Running" => return Some(rest.starts_with(" DevCommand")),
                "Finished" => return Some(false),
                _ => {}
            }
        }
    }
    if line.starts_with("error: could not compile") {
        return Some(false);
    }
    // Docker numbers the steps of a build: “#7 [web 2/5] RUN npm ci”.
    if let Some((number, step)) = line.strip_prefix('#').and_then(|l| l.split_once(' ')) {
        if number.parse::<u32>().is_ok() && step.starts_with('[') {
            return Some(true);
        }
    }
    let is_past_build = ["Container ", "Attaching to "]
        .iter()
        .any(|start| line.trim_start().starts_with(start));
    is_past_build.then_some(false)
}

/// A line as a terminal would show it: without colours, and after the last return to its start.
fn shown(line: &str) -> String {
    let mut text = String::new();
    let mut chars = line.trim_end().chars().peekable();
    while let Some(c) = chars.next() {
        match (c, chars.peek()) {
            ('\u{1b}', Some('[')) => {
                chars.next();
                // Up to the letter that names the command.
                while chars.next().is_some_and(|c| !('@'..='~').contains(&c)) {}
            }
            ('\u{1b}', Some(']')) => {
                // A title or a link, up to a bell or “ESC \”.
                while let Some(c) = chars.next() {
                    if c == '\u{7}' || (c == '\u{1b}' && chars.next_if_eq(&'\\').is_some()) {
                        break;
                    }
                }
            }
            ('\r', _) => text.clear(),
            (c, _) if c.is_control() && c != '\t' => {}
            _ => text.push(c),
        }
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    fn building(log: &str) -> bool {
        read(log).building
    }

    #[test]
    fn a_tauri_program_builds_until_it_runs() {
        let start = "\u{1b}[32m\u{1b}[1mVITE\u{1b}[22m v8.4.1\u{1b}[39m  ready in 345 ms\n     Running DevCommand (`cargo  run --color always --`)\n        Info Watching src-tauri for changes...\n";
        assert!(!building("  VITE v8.4.1  ready in 345 ms\n"));
        assert!(building(start));
        let compiling = format!("{start}\u{1b}[1m\u{1b}[92m   Compiling\u{1b}[0m uop v0.1.2 (C:\\Dev\\uop)\nwarning: unused variable\n");
        assert!(building(&compiling));
        let done = format!("{compiling}\u{1b}[1m\u{1b}[92m    Finished\u{1b}[0m `dev` profile in 6.87s\n\u{1b}[1m\u{1b}[92m     Running\u{1b}[0m `target\\debug\\uop.exe`\n");
        assert!(!building(&done));
        // A change of its code while it runs.
        assert!(building(&format!("{done}   Compiling uop v0.1.2\n")));
        assert!(!building(&format!(
            "{compiling}error: could not compile `uop` (bin \"uop\")\n"
        )));
    }

    #[test]
    fn docker_builds_until_it_starts_containers() {
        let build = "#1 [internal] load build definition\n#7 [web 2/5] RUN npm ci\n#7 3.120 added 90 packages\n";
        assert!(building(build));
        assert!(!building(&format!(
            "{build} Container shop-web-1  Created\nAttaching to web-1\nweb-1  | ready\n"
        )));
    }

    #[test]
    fn other_output_is_no_build() {
        for line in [
            "Compiling /page ...",
            "Running next.config.ts took 3.2s",
            "#1 in the list",
            "# Title",
            "  Compiling",
            "Žltý kôň úpel ďábelské ódy",
        ] {
            assert!(!building(line), "{line}");
        }
    }

    #[test]
    fn the_last_line_is_the_one_that_a_terminal_would_show() {
        let last = |log: &str| read(log).last_line;
        assert_eq!(last(""), None);
        assert_eq!(last("\n  \n"), None);
        assert_eq!(last("one\n  two \r\n\n").as_deref(), Some("two"));
        assert_eq!(last("10%\r55%\r").as_deref(), Some("55%"));
        assert_eq!(
            last("\u{1b}]0;title\u{7}\u{1b}[31mred\u{1b}[0m").as_deref(),
            Some("red")
        );
        assert_eq!(last(&"ž".repeat(1000)).unwrap().chars().count(), LINE_LIMIT);
    }
}
