//! Newer versions of UOP: looks for them now and then, tells about one and installs it.
//! Without the internet it stays quiet and tries again later.

use std::{
    path::Path,
    sync::{Mutex, MutexGuard},
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use serde::Serialize;
use tauri::{
    async_runtime,
    utils::{config::BundleType, platform::bundle_type},
    AppHandle, Emitter, Manager, Url,
};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

use crate::{
    error::{AppError, Result},
    notify, AppData,
};

/// After the start, when UOP and maybe the whole computer are still busy.
const FIRST_CHECK: Duration = Duration::from_secs(10);
/// UOP can stay in the tray for days.
const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);
/// After a failure, which mostly means that there is no internet yet.
const RETRY_AFTER: Duration = Duration::from_secs(15 * 60);
const ANSWER_LIMIT: Duration = Duration::from_secs(20);
/// Without a single byte. A slow download may take as long as it needs.
const SILENCE_LIMIT: Duration = Duration::from_secs(60);
/// GitHub gives this file of the latest release. The page of that release is above it.
const LATEST_FILE: &str = "/download/latest.json";
/// The terms of this version.
const LICENSE: &str = include_str!("../../LICENSE");

#[derive(Default)]
pub struct Updates(Mutex<State>);

#[derive(Default)]
struct State {
    found: Option<Update>,
    /// Milliseconds. The last time that an answer came.
    checked_at: Option<u64>,
    /// Why the last check failed.
    problem: Option<String>,
    cancel: Option<Box<dyn Fn() + Send>>,
    /// From the start of a download until UOP opens again or the update failed.
    installing: bool,
}

impl Updates {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    version: String,
    /// `false` in a build that was not told where new versions are.
    is_set_up: bool,
    /// `false` for a program file that no installer or package put in its place.
    can_install: bool,
    found: Option<Found>,
    checked_at: Option<u64>,
    problem: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Found {
    version: String,
    notes: String,
    /// The terms of that version. `None` when the server does not tell them.
    license: Option<String>,
    /// They are not the ones of this version, so the user has to accept them first.
    is_new_license: bool,
}

/// `scripts/collect-release.mjs` puts the terms next to the version.
fn license_of(update: &Update) -> Option<&str> {
    update.raw_json.get("license")?.as_str()
}

/// Compares the words. Where lines break makes no difference.
fn is_new_license(license: Option<&str>) -> bool {
    license.is_some_and(|l| !l.split_whitespace().eq(LICENSE.split_whitespace()))
}

pub fn status(app: &AppHandle) -> Status {
    let updates = app.state::<Updates>();
    let state = updates.lock();
    Status {
        version: app.package_info().version.to_string(),
        is_set_up: endpoint(app).is_some(),
        can_install: can_install(app),
        found: state.found.as_ref().map(|update| Found {
            version: update.version.clone(),
            notes: update.body.clone().unwrap_or_default(),
            license: license_of(update).map(String::from),
            is_new_license: is_new_license(license_of(update)),
        }),
        checked_at: state.checked_at,
        problem: state.problem.clone(),
    }
}

fn endpoint(app: &AppHandle) -> Option<Url> {
    let endpoints = &app.config().plugins.0.get("updater")?["endpoints"];
    Url::parse(endpoints.get(0)?.as_str()?).ok()
}

fn can_install(app: &AppHandle) -> bool {
    match bundle_type() {
        // On Linux. Unpacked, it has no file of its own that could be replaced.
        Some(BundleType::AppImage) => app_image(app).is_some(),
        // On macOS, where Tauri gives this for every program. The updater replaces the folder
        // around one that is in no app, with everything in it.
        Some(BundleType::App) => {
            tauri::process::current_binary(&app.env()).is_ok_and(|path| is_in_app(&path))
        }
        Some(_) => true,
        None => false,
    }
}

/// Whether it is `Some.app/Contents/MacOS/program`.
fn is_in_app(program: &Path) -> bool {
    let folders = program.parent().filter(|p| p.ends_with("Contents/MacOS"));
    let app = folders.and_then(|p| p.ancestors().nth(2));
    app.is_some_and(|a| a.extension().is_some_and(|e| e == "app"))
}

#[cfg(target_os = "linux")]
fn app_image(app: &AppHandle) -> Option<std::ffi::OsString> {
    app.env().appimage
}

#[cfg(not(target_os = "linux"))]
fn app_image(_: &AppHandle) -> Option<std::ffi::OsString> {
    None
}

/// The page to get a new version by hand.
pub fn page(app: &AppHandle) -> Result<Url> {
    endpoint(app)
        .and_then(|url| page_of(&url))
        .ok_or_else(|| AppError::invalid("This build does not know where new versions are."))
}

fn page_of(endpoint: &Url) -> Option<Url> {
    Url::parse(endpoint.as_str().strip_suffix(LATEST_FILE)?).ok()
}

/// Checks as long as UOP runs, unless that is switched off.
pub fn watch(app: AppHandle) {
    if endpoint(&app).is_none() {
        return;
    }
    thread::spawn(move || {
        thread::sleep(FIRST_CHECK);
        loop {
            let failed = is_wanted(&app) && {
                let found = async_runtime::block_on(check(&app));
                if let Ok(true) = found {
                    tell(&app);
                }
                found.is_err()
            };
            thread::sleep(if failed { RETRY_AFTER } else { CHECK_EVERY });
        }
    });
}

fn is_wanted(app: &AppHandle) -> bool {
    let data = app.state::<AppData>();
    let settings = data.lock().settings.load();
    settings.unwrap_or_default().check_updates
}

/// Whether there is a newer version. What came of it is in `status`.
pub async fn check(app: &AppHandle) -> Result<bool> {
    if endpoint(app).is_none() {
        return Err(AppError::invalid("This build does not look for updates."));
    }
    if app.state::<Updates>().lock().installing {
        return Ok(true);
    }
    let answer = look(app).await;
    let result = {
        let updates = app.state::<Updates>();
        let mut state = updates.lock();
        match answer {
            Ok(found) => {
                state.checked_at = Some(now());
                state.problem = None;
                // A download that has started meanwhile keeps its version.
                if !state.installing {
                    state.found = found;
                }
                Ok(state.found.is_some())
            }
            // A version that was found before is still there.
            Err(e) => {
                let problem = why_no_answer(&e);
                state.problem = Some(problem.clone());
                Err(AppError::io(problem))
            }
        }
    };
    let _ = app.emit("updates-changed", ());
    result
}

async fn look(app: &AppHandle) -> tauri_plugin_updater::Result<Option<Update>> {
    app.updater_builder()
        .timeout(ANSWER_LIMIT)
        .configure_client(|client| client.read_timeout(SILENCE_LIMIT))
        .build()?
        .check()
        .await
}

/// Says once per version that it is there. Whoever looks at UOP sees it in the sidebar.
fn tell(app: &AppHandle) {
    let is_seen = app
        .get_webview_window("main")
        .is_some_and(|w| w.is_focused().unwrap_or(false));
    let found = app.state::<Updates>().lock().found.clone();
    let Some(Update { version, .. }) = found else {
        return;
    };
    let is_new = app
        .state::<AppData>()
        .lock()
        .settings
        .update(|s| Ok(s.told_about_update.replace(version.clone()) != Some(version.clone())));
    if is_new.unwrap_or(false) && !is_seen {
        let title = format!("UOP {version} is available");
        let text = "Open UOP to see what is new and to install it.";
        if let Err(e) = notify::show(app, &title, text, None) {
            eprintln!("{}", e.message);
        }
    }
}

/// Downloads and installs the version that was found, then opens UOP again.
/// It only comes back when that did not work, or with `false` when it was cancelled.
/// `accepted` are the new terms that the user has agreed to.
pub async fn install(app: &AppHandle, accepted: Option<&str>) -> Result<bool> {
    if !can_install(app) {
        return Err(AppError::invalid("This copy of UOP cannot replace itself."));
    }
    let update = {
        let updates = app.state::<Updates>();
        let mut state = updates.lock();
        if state.installing {
            return Err(AppError::invalid("The update is being installed already."));
        }
        let update = state.found.clone();
        let update = update.ok_or_else(|| AppError::not_found("There is no newer version."))?;
        // Also when a check has found yet another version since the user agreed.
        let license = license_of(&update);
        if is_new_license(license) && license != accepted {
            return Err(AppError::invalid(
                "This version has new license terms. Accept them first.",
            ));
        }
        state.installing = true;
        update
    };
    let result = replace(app, update).await;
    let updates = app.state::<Updates>();
    let mut state = updates.lock();
    state.installing = false;
    state.cancel = None;
    result
}

async fn replace(app: &AppHandle, update: Update) -> Result<bool> {
    let progress = app.clone();
    let source = update.clone();
    let download = async_runtime::spawn(async move {
        let mut done = 0;
        let mut shown = None;
        let on_chunk = |length: usize, total: Option<u64>| {
            done += length as u64;
            let percent = total.filter(|t| *t > 0).map(|t| done * 100 / t);
            if percent != shown {
                shown = percent;
                let _ = progress.emit("update-progress", Progress::Downloading { percent });
            }
        };
        source.download(on_chunk, || {}).await
    });
    let handle = download.inner().abort_handle();
    app.state::<Updates>().lock().cancel = Some(Box::new(move || handle.abort()));
    let Ok(bytes) = download.await else {
        return Ok(false);
    };
    let bytes = bytes.map_err(|e| AppError::io(why_not_installed(&e)))?;
    let _ = app.emit("update-progress", Progress::Installing);
    // On Linux it can wait for a password. On Windows UOP ends here and the installer opens it again.
    async_runtime::spawn_blocking(move || update.install(bytes))
        .await
        .map_err(|e| AppError::io(format!("The installation stopped: {e}")))?
        .map_err(|e| AppError::io(why_not_installed(&e)))?;
    app.restart()
}

#[derive(Clone, Serialize)]
#[serde(tag = "step", rename_all = "camelCase")]
enum Progress {
    /// Without a number when the server did not say how much there is.
    Downloading {
        percent: Option<u64>,
    },
    Installing,
}

/// Ends the download. What has begun to install is not stopped.
pub fn cancel(app: &AppHandle) {
    if let Some(cancel) = &app.state::<Updates>().lock().cancel {
        cancel();
    }
}

/// Why there is no answer to whether a newer version exists.
fn why_no_answer(error: &Error) -> String {
    match error {
        Error::Reqwest(e) if !e.is_decode() => {
            "UOP could not reach the server with new versions. Is this computer online?".into()
        }
        Error::Reqwest(_) | Error::ReleaseNotFound | Error::Serialization(_) => {
            "The server did not answer with a list of versions.".into()
        }
        Error::TargetNotFound(_) | Error::TargetsNotFound(_) => {
            "There is a newer version, but not for this system.".into()
        }
        e => format!("The check failed: {e}."),
    }
}

/// Why the update was not installed.
fn why_not_installed(error: &Error) -> String {
    match error {
        Error::Reqwest(_) | Error::Network(_) => {
            "The download broke off. Check the internet connection and try again.".into()
        }
        Error::Minisign(_)
        | Error::Base64(_)
        | Error::SignatureUtf8(_)
        | Error::MissingSignedVersion
        | Error::SignedVersionMismatch { .. } => {
            "The downloaded file is not signed by the makers of UOP, so it was not installed."
                .into()
        }
        Error::PackageInstallFailed | Error::AuthenticationFailed => {
            "The system did not install it. It needs the password of an administrator.".into()
        }
        e => format!("The update was not installed: {e}"),
    }
}

fn now() -> u64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH);
    since.unwrap_or_default().as_millis() as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn on_macos_only_a_whole_app_can_be_replaced() {
        for (path, is_whole) in [
            ("/Applications/UOP.app/Contents/MacOS/uop", true),
            ("/Users/me/My apps/UOP 2.app/Contents/MacOS/uop", true),
            ("/Users/me/Desktop/uop", false),
            ("/Users/me/uop/src-tauri/target/release/uop", false),
            ("/Users/me/Contents/MacOS/uop", false),
            ("/Users/me/UOP.app/Contents/MacOS/tools/uop", false),
            ("/uop", false),
        ] {
            assert_eq!(is_in_app(Path::new(path)), is_whole, "{path}");
        }
    }

    #[test]
    fn only_other_words_make_a_new_license() {
        assert!(!is_new_license(None));
        assert!(!is_new_license(Some(LICENSE)));
        assert!(!is_new_license(Some(&LICENSE.replace('\n', "\r\n"))));
        assert!(is_new_license(Some(&format!("{LICENSE}One more rule."))));
        assert!(is_new_license(Some("")));
    }

    #[test]
    fn the_page_is_the_release_that_the_file_belongs_to() {
        let page = |url: &str| page_of(&Url::parse(url).unwrap()).map(String::from);
        assert_eq!(
            page("https://github.com/a/b/releases/latest/download/latest.json").as_deref(),
            Some("https://github.com/a/b/releases/latest")
        );
        assert_eq!(page("https://example.com/updates.json"), None);
    }
}
