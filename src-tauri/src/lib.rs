mod background;
mod discover;
mod entries;
mod error;
mod git;
mod launcher;
mod library;
mod models;
mod notify;
mod paths;
mod ports;
mod process;
mod programs;
mod progress;
mod projects;
mod runtimes;
mod scan;
mod scheduler;
mod services;
mod settings;
mod storage;
mod tools;
mod transfer;
mod updates;

use std::{
    fs,
    net::IpAddr,
    path::PathBuf,
    sync::{Mutex, MutexGuard},
    thread,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, State, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;
use uuid::Uuid;

use discover::{Found, FoundModel, FoundProject, FoundService, Place};
use error::{AppError, Result};
use git::GitStatus;
use launcher::{Launch, Launcher, Located};
use library::{Item, ItemInput, Library, Sending};
use models::{Model, ModelInput, Models};
use ports::{Listener, Origin};
use projects::{Project, ProjectInput, Projects};
use runtimes::{Loaded, Runtimes};
use scan::Measurement;
use scheduler::{NewTask, Scheduler};
use services::{Service, ServiceInput, Services};
use settings::Settings;
use storage::JsonFile;
use tools::{Tool, ToolReport};
use transfer::{Exported, Imported, Pending, Preview, Source};
use updates::Updates;

/// How often the logs of services are checked for their size.
const LOG_CHECK: Duration = Duration::from_secs(60);

struct Data {
    dir: PathBuf,
    projects: Projects,
    models: Models,
    services: Services,
    library: Library,
    settings: JsonFile<Settings>,
}

impl Data {
    fn service_with_project(&self, id: Uuid) -> Result<(Service, Option<Project>)> {
        let service = self.services.get(id)?;
        let project = match service.input.project_id {
            Some(project) => Some(self.projects.get(project)?),
            None => None,
        };
        Ok((service, project))
    }
}

/// One lock for the files people edit through the interface, so that two commands never interleave a save.
struct AppData(Mutex<Data>);

impl AppData {
    fn lock(&self) -> MutexGuard<'_, Data> {
        // Every save is all or nothing, so data is sound even after a panic.
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum DataFile {
    Projects,
    Models,
    Services,
    Library,
    Launches,
    Settings,
}

#[tauri::command(async)]
fn load_settings(data: State<'_, AppData>) -> Result<Settings> {
    data.lock().settings.load()
}

#[tauri::command(async)]
fn save_settings(data: State<'_, AppData>, settings: Settings) -> Result<()> {
    data.lock().settings.update(|s| {
        // The interface does not know these.
        let tool_paths = std::mem::take(&mut s.tool_paths);
        *s = Settings {
            tool_paths,
            told_about_tray: s.told_about_tray,
            told_about_update: s.told_about_update.take(),
            ..settings
        };
        Ok(())
    })
}

#[tauri::command(async)]
fn list_projects(data: State<'_, AppData>) -> Result<Vec<Project>> {
    data.lock().projects.list()
}

#[tauri::command(async)]
fn save_project(
    data: State<'_, AppData>,
    id: Option<Uuid>,
    input: ProjectInput,
) -> Result<Project> {
    data.lock().projects.save(id, input)
}

#[tauri::command(async)]
fn arrange_projects(data: State<'_, AppData>, ids: Vec<Uuid>) -> Result<()> {
    data.lock().projects.arrange(&ids)
}

#[tauri::command(async)]
fn remove_project(
    data: State<'_, AppData>,
    launcher: State<'_, Launcher>,
    id: Uuid,
    with_services: bool,
) -> Result<()> {
    let data = data.lock();
    let project = data.projects.get(id)?;
    let removed = if with_services {
        data.services.of_project(id)?
    } else {
        vec![]
    };
    // All are checked before the first change, so a refusal leaves everything as it was.
    launcher.check_stopped(&removed)?;
    // Services first, because one must never point to a project that is gone.
    (data.services).release(&project, with_services, || data.projects.remove(id))?;
    for service in removed {
        launcher.forget(service.id);
    }
    Ok(())
}

#[tauri::command]
async fn measure_project(data: State<'_, AppData>, id: Uuid) -> Result<Measurement> {
    let path = data.lock().projects.get(id)?.path;
    measure(path).await
}

/// `None` when the folder of the project is in no repository.
#[tauri::command]
async fn project_git(data: State<'_, AppData>, id: Uuid) -> Result<Option<GitStatus>> {
    let (path, tools) = {
        let data = data.lock();
        (
            data.projects.get(id)?.path,
            data.settings.load()?.tool_paths,
        )
    };
    tauri::async_runtime::spawn_blocking(move || {
        git::status(tools::program(Tool::Git, &tools), &path)
    })
    .await
    .map_err(|e| AppError::io(format!("The check stopped: {e}")))?
}

/// The data lock must be free again before this: a long scan must not hold up a save.
async fn measure(path: PathBuf) -> Result<Measurement> {
    tauri::async_runtime::spawn_blocking(move || scan::measure(&path))
        .await
        .map_err(|e| AppError::io(format!("The scan stopped: {e}")))
}

#[tauri::command(async)]
fn open_project_folder(app: tauri::AppHandle, data: State<'_, AppData>, id: Uuid) -> Result<()> {
    let path = data.lock().projects.get(id)?.path;
    show_in_file_manager(&app, path)
}

/// Opens one of the saved links of a project, and nothing else.
#[tauri::command(async)]
fn open_project_link(
    app: tauri::AppHandle,
    data: State<'_, AppData>,
    id: Uuid,
    url: String,
) -> Result<()> {
    let project = data.lock().projects.get(id)?;
    if !project.links.iter().any(|l| l.url == url) {
        return Err(AppError::not_found("This link is no longer in UOP."));
    }
    // Checked again, because the file may have been edited by hand.
    open_in_browser(&app, library::parse_link(&url)?)
}

#[tauri::command(async)]
fn list_models(data: State<'_, AppData>) -> Result<Vec<Model>> {
    data.lock().models.list()
}

#[tauri::command(async)]
fn save_model(data: State<'_, AppData>, id: Option<Uuid>, input: ModelInput) -> Result<Model> {
    data.lock().models.save(id, input)
}

#[tauri::command(async)]
fn remove_model(data: State<'_, AppData>, id: Uuid) -> Result<()> {
    data.lock().models.remove(id).map(drop)
}

#[tauri::command]
async fn measure_model(data: State<'_, AppData>, id: Uuid) -> Result<Measurement> {
    let path = data.lock().models.get(id)?.input.path;
    measure(path).await
}

#[tauri::command]
async fn find_projects(folder: PathBuf) -> Result<Found<FoundProject>> {
    search(move || discover::projects(&folder)).await
}

#[tauri::command]
async fn find_models(folder: PathBuf) -> Result<Found<FoundModel>> {
    search(move || discover::models(&folder)).await
}

async fn search<T: Send + 'static>(work: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| AppError::io(format!("The search stopped: {e}")))?
}

#[tauri::command(async)]
fn model_places(app: tauri::AppHandle) -> Vec<Place> {
    let home = app.path().home_dir();
    home.map(|h| discover::model_places(&h)).unwrap_or_default()
}

#[tauri::command(async)]
fn open_model_folder(app: tauri::AppHandle, data: State<'_, AppData>, id: Uuid) -> Result<()> {
    let path = data.lock().models.get(id)?.input.path;
    show_in_file_manager(&app, path)
}

#[tauri::command(async)]
fn list_services(data: State<'_, AppData>) -> Result<Vec<Service>> {
    data.lock().services.list()
}

/// Services that the saved projects seem to have, whether they are saved already or not.
#[tauri::command(async)]
fn find_services(data: State<'_, AppData>) -> Result<Vec<ProjectServices>> {
    let projects = data.lock().projects.list()?;
    Ok(projects
        .into_iter()
        .map(|p| ProjectServices {
            project_id: p.id,
            services: discover::services(&p.path),
        })
        .collect())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectServices {
    project_id: Uuid,
    services: Vec<FoundService>,
}

#[tauri::command(async)]
fn save_service(
    data: State<'_, AppData>,
    id: Option<Uuid>,
    input: ServiceInput,
) -> Result<Service> {
    let data = data.lock();
    if let Some(project) = input.project_id {
        data.projects.get(project)?;
    }
    data.services.save(id, input)
}

#[tauri::command(async)]
fn remove_service(data: State<'_, AppData>, launcher: State<'_, Launcher>, id: Uuid) -> Result<()> {
    let data = data.lock();
    launcher.check_stopped(&[data.services.get(id)?])?;
    data.services.remove(id)?;
    launcher.forget(id);
    Ok(())
}

#[tauri::command(async)]
fn launch_service(
    data: State<'_, AppData>,
    launcher: State<'_, Launcher>,
    id: Uuid,
) -> Result<Launch> {
    // Held until it runs, so that it cannot be removed in between.
    let data = data.lock();
    let (service, project) = data.service_with_project(id)?;
    launcher.launch(&service, project.as_ref())
}

/// What a launch would use, to tell what is missing before it fails.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LaunchCheck {
    folder: PathBuf,
    folder_found: bool,
    /// `None` when it was not found.
    program: Option<PathBuf>,
}

#[tauri::command(async)]
fn check_launch(
    data: State<'_, AppData>,
    launcher: State<'_, Launcher>,
    id: Uuid,
) -> Result<Option<LaunchCheck>> {
    let (service, project) = data.lock().service_with_project(id)?;
    Ok(service.input.launch.map(|launch| {
        let Located { folder, program } = launcher.locate(&launch, project.as_ref());
        LaunchCheck {
            folder_found: folder.is_dir(),
            folder,
            program,
        }
    }))
}

#[tauri::command(async)]
fn stop_service(data: State<'_, AppData>, launcher: State<'_, Launcher>, id: Uuid) -> Result<()> {
    // Free again before the wait, which can take a while.
    let (service, project) = data.lock().service_with_project(id)?;
    launcher.stop(&service, project.as_ref())
}

#[tauri::command(async)]
fn service_log(launcher: State<'_, Launcher>, id: Uuid, previous: bool) -> Result<String> {
    if previous {
        launcher.previous_log(id)
    } else {
        launcher.log(id)
    }
}

#[tauri::command(async)]
fn open_service(app: tauri::AppHandle, data: State<'_, AppData>, id: Uuid) -> Result<()> {
    let address = data.lock().services.get(id)?.input.address;
    let address = address.ok_or_else(|| AppError::invalid("This service has no address."))?;
    // Checked again, because the file may have been edited by hand.
    let url = services::parse_address(&address)?;
    if url.scheme() == "tcp" {
        return Err(AppError::invalid("A browser cannot open a tcp:// address."));
    }
    open_in_browser(&app, url)
}

fn open_in_browser(app: &tauri::AppHandle, url: tauri::Url) -> Result<()> {
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| AppError::io(format!("Could not open the browser: {e}")))
}

/// How a service is doing now.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ServiceCheck {
    id: Uuid,
    /// `None` without an address, or when it could not be checked.
    reachable: Option<bool>,
    /// What the launch that runs is busy with.
    progress: Option<LaunchProgress>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LaunchProgress {
    launch_id: Uuid,
    building: bool,
    last_line: Option<String>,
}

/// Checks the address of every service that has one, and reads what running services print.
#[tauri::command(async)]
fn check_services(
    data: State<'_, AppData>,
    launcher: State<'_, Launcher>,
) -> Result<Vec<ServiceCheck>> {
    let services = data.lock().services.list()?;
    // Before the addresses, so that an answer never counts for a launch that came after it.
    // Launches that cannot be read are reported by their list, and the addresses still count.
    let mut running = launcher.progress().unwrap_or_default();
    let reachable: Vec<Option<bool>> = thread::scope(|scope| {
        let check = |s: &Service| {
            let address = s.input.address.clone()?;
            Some(scope.spawn(move || services::is_reachable(&address)))
        };
        let checks: Vec<_> = services.iter().map(check).collect();
        let answer = |check: Option<thread::ScopedJoinHandle<_>>| check?.join().unwrap_or(None);
        checks.into_iter().map(answer).collect()
    });
    let mut ready = vec![];
    let checks = services
        .iter()
        .zip(reachable)
        .map(|(service, reachable)| {
            let place = running.iter().position(|(l, _)| l.service_id == service.id);
            let progress = place.map(|i| running.swap_remove(i)).map(|(launch, p)| {
                if reachable == Some(true) && launch.ready_at.is_none() {
                    ready.push(launch.id);
                }
                LaunchProgress {
                    launch_id: launch.id,
                    building: p.building,
                    last_line: p.last_line,
                }
            });
            ServiceCheck {
                id: service.id,
                reachable,
                progress,
            }
        })
        .collect();
    // Tried again with the next check.
    let _ = launcher.mark_ready(&ready);
    Ok(checks)
}

/// Models that a server on this computer has in memory now.
#[tauri::command(async)]
fn loaded_models(data: State<'_, AppData>, runtimes: State<'_, Runtimes>) -> Result<Vec<Loaded>> {
    // Read first, so that the data is free again while the servers answer.
    let (models, services) = {
        let data = data.lock();
        // A file of services that cannot be read is reported on its own page.
        (
            data.models.list()?,
            data.services.list().unwrap_or_default(),
        )
    };
    Ok(runtimes.loaded(&models, &services))
}

#[tauri::command(async)]
fn list_library(data: State<'_, AppData>) -> Result<Vec<Item>> {
    data.lock().library.list()
}

#[tauri::command(async)]
fn save_library_item(data: State<'_, AppData>, id: Option<Uuid>, input: ItemInput) -> Result<Item> {
    data.lock().library.save(id, input)
}

#[tauri::command(async)]
fn remove_library_item(data: State<'_, AppData>, id: Uuid) -> Result<()> {
    data.lock().library.remove(id).map(drop)
}

#[tauri::command(async)]
fn set_library_item_done(
    data: State<'_, AppData>,
    id: Uuid,
    done: bool,
    leave_task: bool,
) -> Result<Item> {
    data.lock().library.set_done(id, done, leave_task)
}

#[tauri::command(async)]
fn set_library_item_pinned(data: State<'_, AppData>, id: Uuid, pinned: bool) -> Result<Item> {
    data.lock().library.set_pinned(id, pinned)
}

#[tauri::command(async)]
fn open_library_link(app: tauri::AppHandle, data: State<'_, AppData>, id: Uuid) -> Result<()> {
    let link = data.lock().library.get(id)?.input.link;
    let link = link.ok_or_else(|| AppError::invalid("This entry has no link."))?;
    // Checked again, because the file may have been edited by hand.
    open_in_browser(&app, library::parse_link(&link)?)
}

/// Held for a whole exchange with LLM Scheduler, so that its list of tasks is never
/// older than the last task UOP added. The data stays free for other work meanwhile.
struct SchedulerLink(Mutex<Scheduler>);

impl SchedulerLink {
    fn lock(&self) -> MutexGuard<'_, Scheduler> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[tauri::command(async)]
fn scheduler_running(scheduler: State<'_, SchedulerLink>) -> bool {
    scheduler.lock().is_running()
}

/// What is left to say when an entry becomes a task.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Schedule {
    description: String,
    minutes: u32,
    not_before: Option<String>,
    deadline: Option<String>,
}

#[tauri::command(async)]
fn schedule_library_item(
    data: State<'_, AppData>,
    scheduler: State<'_, SchedulerLink>,
    id: Uuid,
    schedule: Schedule,
) -> Result<Item> {
    library::check_minutes(schedule.minutes)?;
    let mut scheduler = scheduler.lock();
    let item = data.lock().library.get(id)?;
    if item.task.is_some() {
        return Err(AppError::invalid("This is in LLM Scheduler already."));
    }
    let new = NewTask {
        title: item.input.title,
        description: Some(schedule.description).filter(|d| !d.is_empty()),
        duration_minutes: schedule.minutes,
        not_before: schedule.not_before,
        deadline: schedule.deadline,
    };
    let tasks = scheduler.tasks()?;
    let task = match item.sending.as_ref().and_then(|s| s.find(&tasks)) {
        // It arrived the last time. What was said since then may be different.
        Some(task) => scheduler.change(task.id, &new)?,
        None => {
            // Saved first, because UOP may be closed before the answer comes.
            let sending = Sending::new(&new, &tasks);
            data.lock().library.set_sending(id, sending)?;
            scheduler.add(&new)?
        }
    };
    data.lock().library.set_task(id, &task, schedule.minutes)
}

/// The library after a look at what became of its tasks. Then LLM Scheduler learns
/// which entries were finished or opened again here.
#[tauri::command(async)]
fn follow_scheduler(
    data: State<'_, AppData>,
    scheduler: State<'_, SchedulerLink>,
) -> Result<Vec<Item>> {
    let mut scheduler = scheduler.lock();
    let tasks = scheduler.tasks()?;
    let mut items = data.lock().library.follow(&tasks)?;
    for item in &mut items {
        let Some((task, done)) = item.to_tell() else {
            continue;
        };
        // What fails stays to be told the next time.
        if let Ok(task) = scheduler.set_done(task, done) {
            // Gone if someone has just removed the entry.
            if let Ok(told) = data.lock().library.told(item.id, &task) {
                *item = told;
            }
        }
    }
    Ok(items)
}

#[tauri::command(async)]
fn list_launches(launcher: State<'_, Launcher>) -> Result<Vec<Launch>> {
    launcher.list()
}

#[tauri::command(async)]
fn list_ports() -> Result<Vec<Listener>> {
    ports::list()
}

#[tauri::command(async)]
fn listener_origin(port: u16, address: IpAddr, pid: Option<u32>) -> Result<Origin> {
    ports::origin(port, address, pid)
}

#[tauri::command(async)]
fn detect_tools(data: State<'_, AppData>) -> Result<Vec<ToolReport>> {
    let chosen = data.lock().settings.load()?.tool_paths;
    Ok(tools::detect_all(&chosen))
}

/// Without a path, UOP goes back to looking for the tool itself.
#[tauri::command(async)]
fn set_tool_path(data: State<'_, AppData>, tool: Tool, path: Option<PathBuf>) -> Result<()> {
    if let Some(path) = &path {
        tools::check_path(path)?;
    }
    data.lock().settings.update(|s| {
        match path {
            Some(path) => s.tool_paths.insert(tool, path),
            None => s.tool_paths.remove(&tool),
        };
        Ok(())
    })
}

#[tauri::command(async)]
fn export_data(data: State<'_, AppData>, path: PathBuf) -> Result<Exported> {
    let data = data.lock();
    transfer::export(
        &path,
        &data.projects,
        &data.models,
        &data.services,
        &data.library,
        &data.settings.load()?,
    )
}

#[derive(Default)]
struct PendingImport(Mutex<Pending>);

impl PendingImport {
    fn lock(&self) -> MutexGuard<'_, Pending> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[derive(Serialize)]
struct Shown {
    /// Says later which preview was accepted.
    number: u64,
    #[serde(flatten)]
    preview: Preview,
}

#[tauri::command(async)]
fn preview_import(
    data: State<'_, AppData>,
    pending: State<'_, PendingImport>,
    source: Source,
) -> Result<Shown> {
    let number = pending.lock().start();
    let bundle = transfer::read(&source)?;
    let data = data.lock();
    let preview = transfer::preview(
        &bundle,
        &data.projects,
        &data.models,
        &data.services,
        &data.library,
    )?;
    pending.lock().keep(number, bundle);
    Ok(Shown { number, preview })
}

/// Adds what the preview with this number showed.
#[tauri::command(async)]
fn import_data(
    data: State<'_, AppData>,
    pending: State<'_, PendingImport>,
    number: u64,
) -> Result<Imported> {
    let bundle = pending.lock().take(number);
    let bundle = bundle.ok_or_else(|| AppError::invalid("Choose what to import again."))?;
    let data = data.lock();
    transfer::import(
        bundle,
        &data.projects,
        &data.models,
        &data.services,
        &data.library,
    )
}

#[derive(Serialize)]
struct Autostart {
    /// A development build has no pages of its own, so it could not start by itself.
    available: bool,
    enabled: bool,
}

#[tauri::command(async)]
fn autostart(app: tauri::AppHandle) -> Result<Autostart> {
    let available = !tauri::is_dev();
    Ok(Autostart {
        available,
        enabled: available && app.autolaunch().is_enabled().map_err(autostart_error)?,
    })
}

#[tauri::command(async)]
fn set_autostart(app: tauri::AppHandle, enabled: bool) -> Result<()> {
    if tauri::is_dev() {
        return Err(AppError::invalid("A development build cannot do this."));
    }
    let autostart = app.autolaunch();
    if enabled {
        autostart.enable()
    } else {
        autostart.disable()
    }
    .map_err(autostart_error)
}

fn autostart_error(e: tauri_plugin_autostart::Error) -> AppError {
    AppError::io(format!("The system did not allow it: {e}"))
}

#[tauri::command(async)]
fn update_status(app: tauri::AppHandle) -> updates::Status {
    updates::status(&app)
}

#[tauri::command]
async fn check_updates(app: tauri::AppHandle) -> Result<()> {
    updates::check(&app).await.map(drop)
}

/// `false` when it was cancelled. After it is installed, UOP opens again by itself.
#[tauri::command]
async fn install_update(app: tauri::AppHandle, accepted_license: Option<String>) -> Result<bool> {
    updates::install(&app, accepted_license.as_deref()).await
}

#[tauri::command(async)]
fn cancel_update(app: tauri::AppHandle) {
    updates::cancel(&app);
}

#[tauri::command(async)]
fn open_update_page(app: tauri::AppHandle) -> Result<()> {
    open_in_browser(&app, updates::page(&app)?)
}

#[tauri::command(async)]
fn open_data_folder(app: tauri::AppHandle, data: State<'_, AppData>) -> Result<()> {
    let dir = data.lock().dir.clone();
    open_folder(&app, dir)
}

#[tauri::command(async)]
fn data_folder(data: State<'_, AppData>) -> PathBuf {
    data.lock().dir.clone()
}

/// Lets the user go on after a data file turned out to be unreadable.
#[tauri::command(async)]
fn set_aside_data_file(
    data: State<'_, AppData>,
    launcher: State<'_, Launcher>,
    file: DataFile,
) -> Result<Option<PathBuf>> {
    let data = data.lock();
    match file {
        DataFile::Projects => data.projects.file().set_aside_if_unreadable(),
        DataFile::Models => data.models.file().set_aside_if_unreadable(),
        DataFile::Services => data.services.file().set_aside_if_unreadable(),
        DataFile::Library => data.library.file().set_aside_if_unreadable(),
        DataFile::Launches => launcher.set_aside_if_unreadable(),
        DataFile::Settings => data.settings.set_aside_if_unreadable(),
    }
}

/// Opens a folder, or the folder around a file with the file selected.
fn show_in_file_manager(app: &tauri::AppHandle, path: PathBuf) -> Result<()> {
    if path.is_dir() {
        return open_folder(app, path);
    }
    if !path.exists() {
        return Err(AppError::not_found(
            "This path does not exist or cannot be opened.",
        ));
    }
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(|e| AppError::io(format!("Could not open the folder: {e}")))
}

fn open_folder(app: &tauri::AppHandle, path: PathBuf) -> Result<()> {
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| AppError::io(format!("Could not open the folder: {e}")))
}

pub fn run() {
    let mut builder = tauri::Builder::default();
    // A development build has to open next to the one that started with the system.
    if !tauri::is_dev() {
        // First, so that a second start only brings the open window forward.
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            background::open_window(app);
        }));
    }
    builder
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            fs::create_dir_all(&dir)?;
            let handle = app.handle().clone();
            let launcher = Launcher::new(dir.clone(), app.path().home_dir()?, move |ended| {
                let _ = handle.emit("launches-changed", ());
                if let Some(launch) = ended {
                    background::service_ended(&handle, launch);
                }
            });
            app.manage(launcher.clone());
            thread::spawn(move || loop {
                launcher.trim_logs();
                thread::sleep(LOG_CHECK);
            });
            // Asking the shell can take a moment, so do it before the first launch.
            thread::spawn(programs::search_path);
            app.manage(PendingImport::default());
            app.manage(Updates::default());
            app.manage(Runtimes::new());
            app.manage(SchedulerLink(Mutex::new(Scheduler::new())));
            app.manage(AppData(Mutex::new(Data {
                projects: Projects::new(&dir),
                models: Models::new(&dir),
                services: Services::new(&dir),
                library: Library::new(&dir),
                settings: JsonFile::with_migrations(
                    dir.join("settings.json"),
                    settings::MIGRATIONS,
                ),
                dir,
            })));
            background::add_tray(app.handle());
            updates::watch(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if background::hide_window(window.app_handle()) {
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            load_settings,
            save_settings,
            list_projects,
            save_project,
            arrange_projects,
            remove_project,
            measure_project,
            project_git,
            open_project_folder,
            open_project_link,
            list_models,
            save_model,
            remove_model,
            measure_model,
            open_model_folder,
            find_projects,
            find_models,
            model_places,
            list_services,
            find_services,
            save_service,
            remove_service,
            launch_service,
            check_launch,
            stop_service,
            service_log,
            open_service,
            check_services,
            loaded_models,
            list_library,
            save_library_item,
            remove_library_item,
            set_library_item_done,
            set_library_item_pinned,
            open_library_link,
            scheduler_running,
            schedule_library_item,
            follow_scheduler,
            list_launches,
            list_ports,
            listener_origin,
            detect_tools,
            set_tool_path,
            export_data,
            preview_import,
            import_data,
            autostart,
            set_autostart,
            update_status,
            check_updates,
            install_update,
            cancel_update,
            open_update_page,
            open_data_folder,
            data_folder,
            set_aside_data_file,
        ])
        .run(tauri::generate_context!())
        .expect("UOP could not start");
}
