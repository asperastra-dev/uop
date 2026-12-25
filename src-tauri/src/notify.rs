//! Notifications of the system. A click on one opens UOP.

use tauri::AppHandle;
use uuid::Uuid;

use crate::error::{AppError, Result};

/// `service` is the one that a click shows.
pub fn show(app: &AppHandle, title: &str, text: &str, service: Option<Uuid>) -> Result<()> {
    imp::show(app, title, text, service)
        .map_err(|e| AppError::io(format!("The system did not show a notification: {e}")))
}

#[cfg(windows)]
mod imp {
    use std::{fs, path::PathBuf};

    use tauri::Manager;
    use tauri_winrt_notification::Toast;
    use windows_registry::CURRENT_USER;

    use super::*;

    const ICON: &[u8] = include_bytes!("../icons/128x128.png");

    pub fn show(
        app: &AppHandle,
        title: &str,
        text: &str,
        service: Option<Uuid>,
    ) -> std::result::Result<(), String> {
        // Windows shows nothing for a program it does not know. PowerShell it knows.
        let id = &app.config().identifier;
        let sender = match register(app, id) {
            Ok(()) => id,
            Err(_) => Toast::POWERSHELL_APP_ID,
        };
        let app = app.clone();
        Toast::new(sender)
            .title(title)
            .text1(text)
            .on_activated(move |_| {
                crate::background::follow_notification(&app, service);
                Ok(())
            })
            .show()
            .map_err(|e| e.to_string())
    }

    /// What an installer would do: gives notifications the name and the icon of UOP.
    fn register(app: &AppHandle, id: &str) -> std::result::Result<(), Box<dyn std::error::Error>> {
        let icon: PathBuf = app.path().app_data_dir()?.join("notification.png");
        if !icon.is_file() {
            fs::write(&icon, ICON)?;
        }
        let key = CURRENT_USER.create(format!(r"Software\Classes\AppUserModelId\{id}"))?;
        key.set_string("DisplayName", "UOP")?;
        key.set_string("IconUri", icon.to_string_lossy())?;
        Ok(())
    }
}

#[cfg(not(windows))]
mod imp {
    use notify_rust::Notification;

    use super::*;

    pub fn show(
        app: &AppHandle,
        title: &str,
        text: &str,
        service: Option<Uuid>,
    ) -> std::result::Result<(), String> {
        // macOS shows the notification under this name. Without it, a search for
        // a program called "use_default" may ask the user where that program is.
        #[cfg(target_os = "macos")]
        let _ = notify_rust::set_application(&app.config().identifier);
        let mut notification = Notification::new();
        notification.appname("UOP").summary(title).body(text);
        #[cfg(target_os = "linux")]
        notification.icon("uop").action("default", "Open UOP");
        let handle = notification.show().map_err(|e| e.to_string())?;
        let app = app.clone();
        // It waits until the notification is clicked or gone. On macOS this is
        // also what shows it, and a click counts as "default" there by itself.
        std::thread::spawn(move || {
            handle.wait_for_action(|action| {
                if action == "default" {
                    crate::background::follow_notification(&app, service);
                }
            });
        });
        Ok(())
    }
}
