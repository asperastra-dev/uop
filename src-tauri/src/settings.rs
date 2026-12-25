use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{storage::Migration, tools::ToolPaths};

/// Home is for the entries people saved. These sections can be switched on there.
const OFF_HOME: [&str; 2] = ["tools", "disk"];

pub const MIGRATIONS: &[Migration] = &[hide_on_home];

#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ColorMode {
    #[default]
    System,
    Light,
    Dark,
}

/// Themes, sections and orders are named by the interface. Rust keeps the names as they
/// are, so a file from a build with more of them survives a round trip.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub theme: String,
    pub color_mode: ColorMode,
    pub hidden_in_sidebar: Vec<String>,
    pub hidden_on_home: Vec<String>,
    /// How the Projects page is sorted.
    pub project_order: String,
    /// Whether closing the window leaves UOP running with its icon in the tray.
    pub keep_in_tray: bool,
    /// Whether to tell when a service that UOP started ends on its own.
    pub notify_failures: bool,
    /// Whether the user was told once that UOP goes on in the tray.
    pub told_about_tray: bool,
    /// Whether to look for newer versions of UOP.
    pub check_updates: bool,
    /// The last version that a notification was about.
    pub told_about_update: Option<String>,
    /// Whether the welcome window was shown.
    pub seen_welcome: bool,
    /// Programs the user chose instead of the detected ones.
    pub tool_paths: ToolPaths,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "panel".into(),
            color_mode: ColorMode::System,
            hidden_in_sidebar: vec![],
            hidden_on_home: OFF_HOME.map(String::from).to_vec(),
            project_order: "own".into(),
            keep_in_tray: true,
            notify_failures: true,
            told_about_tray: false,
            check_updates: true,
            told_about_update: None,
            seen_welcome: false,
            tool_paths: ToolPaths::new(),
        }
    }
}

/// Version 1 showed every section on Home and saved that along with any other choice.
fn hide_on_home(mut settings: Value) -> Value {
    if let Some(hidden) = settings["hiddenOnHome"].as_array_mut() {
        for id in OFF_HOME.map(|id| json!(id)) {
            if !hidden.contains(&id) {
                hidden.push(id);
            }
        }
    }
    settings
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::JsonFile;

    #[test]
    fn tools_and_disk_leave_home_once() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let file = JsonFile::<Settings>::with_migrations(path.clone(), MIGRATIONS);
        assert_eq!(file.load().unwrap().hidden_on_home, ["tools", "disk"]);

        let old =
            r#"{"schemaVersion":1,"data":{"theme":"quiet","hiddenOnHome":["models","disk"]}}"#;
        std::fs::write(&path, old).unwrap();
        let settings = file.load().unwrap();
        assert_eq!(settings.theme, "quiet");
        assert_eq!(settings.project_order, "own");
        assert_eq!(settings.hidden_on_home, ["models", "disk", "tools"]);

        // Switching them on again holds.
        file.update(|s| {
            s.hidden_on_home.clear();
            Ok(())
        })
        .unwrap();
        assert!(file.load().unwrap().hidden_on_home.is_empty());
    }
}
