//! What UOP does without its window: the icon in the tray, and a word when a service fails.

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};
use uuid::Uuid;

use crate::{
    launcher::{Launch, Outcome},
    notify, AppData,
};

const TRAY: &str = "main";
/// Milliseconds.
const JUST_LAUNCHED: u64 = 10_000;

pub fn open_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Without a tray, UOP works as before: closing the window ends it.
pub fn add_tray(app: &AppHandle) {
    let add = || -> tauri::Result<()> {
        let open = MenuItem::with_id(app, "open", "Open UOP", true, None::<&str>)?;
        let quit = MenuItem::with_id(app, "quit", "Quit UOP", true, None::<&str>)?;
        let mut tray = TrayIconBuilder::with_id(TRAY)
            .tooltip("UOP")
            .menu(&Menu::with_items(app, &[&open, &quit])?)
            .show_menu_on_left_click(false)
            .on_menu_event(|app, event| match event.id().as_ref() {
                "open" => open_window(app),
                "quit" => app.exit(0),
                _ => {}
            })
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    open_window(tray.app_handle());
                }
            });
        if let Some(icon) = app.default_window_icon() {
            tray = tray.icon(icon.clone());
        }
        tray.build(app)?;
        Ok(())
    };
    // On Linux the library for it can be missing, and then it panics.
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(add)) {
        Ok(Ok(())) => {}
        Ok(Err(e)) => eprintln!("No icon in the tray: {e}"),
        Err(_) => eprintln!("No icon in the tray: a library for it is missing"),
    }
}

/// Hides the window in place of closing it. `false` when UOP should end instead.
pub fn hide_window(app: &AppHandle) -> bool {
    let Some(window) = app.get_webview_window("main") else {
        return false;
    };
    let data = app.state::<AppData>();
    let data = data.lock();
    let settings = data.settings.load().unwrap_or_default();
    if !settings.keep_in_tray || app.tray_by_id(TRAY).is_none() || window.hide().is_err() {
        return false;
    }
    // Windows keeps new tray icons out of sight, so the first time needs a word.
    if !settings.told_about_tray {
        let _ = data.settings.update(|s| {
            s.told_about_tray = true;
            Ok(())
        });
        let app = app.clone();
        // Not here, because the window waits for this.
        std::thread::spawn(move || {
            let _ = notify::show(
                &app,
                "UOP is still running",
                "Its icon is in the tray. Quit UOP from there, or change this in Settings.",
                None,
            );
        });
    }
    true
}

/// Tells about a service that ended on its own.
pub fn service_ended(app: &AppHandle, launch: &Launch) {
    let Some(text) = failure(launch) else { return };
    let focused = app
        .get_webview_window("main")
        .is_some_and(|w| w.is_focused().unwrap_or(false));
    // Whoever has just pressed Launch sees it on the page.
    let ran_for = (launch.ended_at.unwrap_or_default()).saturating_sub(launch.started_at);
    if focused && ran_for < JUST_LAUNCHED {
        return;
    }
    let name = {
        let data = app.state::<AppData>();
        let data = data.lock();
        if !data.settings.load().unwrap_or_default().notify_failures {
            return;
        }
        match data.services.get(launch.service_id) {
            Ok(service) => service.input.name,
            Err(_) => return,
        }
    };
    let title = format!("{name} stopped unexpectedly");
    if let Err(e) = notify::show(app, &title, &text, Some(launch.service_id)) {
        eprintln!("{}", e.message);
    }
}

/// What to say about the end, unless it was no failure.
fn failure(launch: &Launch) -> Option<String> {
    match (launch.outcome, launch.exit_code) {
        (Outcome::Failed, Some(code)) => Some(format!("It ended with exit code {code}.")),
        (Outcome::Failed, None) => Some("The system or another program ended it.".into()),
        // A service from an earlier session, whose exit code UOP cannot get.
        (Outcome::Unknown, _) => Some("UOP could not see why.".into()),
        _ => None,
    }
}

/// Opens the window, on the service that the notification was about.
pub fn follow_notification(app: &AppHandle, service: Option<Uuid>) {
    open_window(app);
    if let Some(id) = service {
        let _ = app.emit("show-service", id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_an_end_that_nobody_asked_for_is_told() {
        let ended = |outcome, exit_code| {
            failure(&Launch {
                id: Uuid::new_v4(),
                service_id: Uuid::new_v4(),
                started_at: 1,
                ready_at: None,
                ended_at: Some(2),
                outcome,
                exit_code,
                error: None,
                process: None,
            })
        };
        assert_eq!(
            ended(Outcome::Failed, Some(3)).unwrap(),
            "It ended with exit code 3."
        );
        assert!(ended(Outcome::Failed, None).is_some());
        assert!(ended(Outcome::Unknown, None).is_some());
        assert!(ended(Outcome::Stopped, None).is_none());
        assert!(ended(Outcome::Succeeded, Some(0)).is_none());
    }
}
