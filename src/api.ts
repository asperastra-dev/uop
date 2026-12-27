// The only file that talks to the Rust side.
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";

export interface ProjectLink {
  name: string;
  url: string;
}

export interface Project {
  id: string;
  name: string;
  path: string;
  cover: string | null;
  launchGuide: string;
  links: ProjectLink[];
  /** To copy into a terminal. UOP does not run them. */
  commands: string[];
}

export type CoverChange =
  | { kind: "keep" }
  | { kind: "remove" }
  | { kind: "replace"; source: string };

export interface ProjectInput {
  name: string;
  path: string;
  launchGuide: string;
  links: ProjectLink[];
  commands: string[];
  cover: CoverChange;
}

export interface Measurement {
  status: "complete" | "incomplete" | "missing";
  sizeBytes: number;
  modifiedAt: number | null;
}

export interface ModelInput {
  name: string;
  path: string;
  types: string[];
  /** Empty when unknown, like the format. */
  quantization: string;
  format: string;
}

export interface Model extends ModelInput {
  id: string;
}

/** A model that a server on this computer has in memory. */
export interface LoadedModel {
  runtime: "Ollama" | "LM Studio" | "llama.cpp" | "vLLM" | "SGLang";
  port: number;
  /** What the server calls it. */
  name: string;
  /** The saved model that it is. `null` when that is not certain. */
  modelId: string | null;
  /** `null` when the server does not tell. */
  memoryBytes: number | null;
  gpuBytes: number | null;
}

export interface Variable {
  name: string;
  value: string;
}

export interface LaunchSettings {
  program: string;
  args: string[];
  /** Arguments for the same program that end what it leaves running elsewhere, like containers. */
  stopArgs: string[];
  workingDirectory: string | null;
  env: Variable[];
}

export interface ServiceInput {
  name: string;
  projectId: string | null;
  address: string | null;
  launch: LaunchSettings | null;
}

export interface Service extends ServiceInput {
  id: string;
}

/** Something to look at, go through or remember. */
export interface ItemInput {
  /** A note is never done and has no task. */
  kind: "toDo" | "note";
  /** The link stands in for an empty one, or else the first line of the note. */
  title: string;
  link: string | null;
  note: string;
  minutes: number | null;
  projectId: string | null;
}

export interface Item extends ItemInput {
  id: string;
  addedAt: number;
  doneAt: number | null;
  /** Kept at the top of the notes. */
  pinned: boolean;
  /**
   * The task in LLM Scheduler. `startsAt` is local time, or `null` while it waits for one.
   * `done` is what LLM Scheduler said last, and differs from the entry until it was told.
   */
  task: { id: number; createdAt: string; startsAt: string | null; done: boolean } | null;
}

/** What is left to say when an entry becomes a task. Days look like `2026-12-24`. */
export interface Schedule {
  description: string;
  minutes: number;
  notBefore: string | null;
  deadline: string | null;
}

/** A way to start something, read from the files of a project. */
export interface FoundService {
  /** `null` for the folder of the project itself. */
  folder: string | null;
  program: string;
  args: string[];
  stopArgs: string[];
  port: number | null;
  kind: string;
  /** False while its packages are not installed. */
  ready: boolean;
}

/** The last launch of a service. Earlier ones are not kept. */
export interface Launch {
  id: string;
  serviceId: string;
  startedAt: number;
  /** When the address of the service answered for the first time since then. */
  readyAt: number | null;
  endedAt: number | null;
  outcome: "startFailed" | "running" | "succeeded" | "failed" | "stopped" | "unknown";
  exitCode: number | null;
  error: string | null;
  process: { pid: number } | null;
}

/** How a service is doing now. */
export interface ServiceCheck {
  id: string;
  /** `null` without an address, or when it could not be checked. */
  reachable: boolean | null;
  /** What the launch that runs is busy with. */
  progress: {
    launchId: string;
    /** Cargo or Docker is still making the program. */
    building: boolean;
    lastLine: string | null;
  } | null;
}

/** What a launch would use, looked up without starting anything. */
export interface LaunchCheck {
  folder: string;
  folderFound: boolean;
  /** `null` when it was not found. */
  program: string | null;
}

export interface Listener {
  port: number;
  address: string;
  pid: number | null;
  processName: string | null;
}

/** What a listener speaks and how its process was started, as far as that can be told. */
export interface Origin {
  protocol: "http" | "https" | "tcp";
  program: string | null;
  args: string[];
  folder: string | null;
}

export type Tool = "python" | "node" | "git" | "gitHubCli" | "docker" | "rust" | "uv" | "vsCode"
  | "ollama" | "lmStudio" | "hermes" | "claudeCode" | "codex";

export interface ToolReport {
  tool: Tool;
  state: "found" | "versionUnknown" | "notFound";
  path: string | null;
  version: string | null;
  /** The user chose this path, so UOP did not look elsewhere. */
  chosen: boolean;
}

export interface Found<T> {
  items: T[];
  /** The search ran out of time, so there may be more. */
  stoppedEarly: boolean;
}

export interface FoundProject {
  path: string;
  /** `null` for a plain folder that might be a project. */
  kind: string | null;
}

export interface FoundModel {
  path: string;
  /** Empty where only the file name could tell, like the next two. */
  name: string;
  quantization: string;
  format: string;
  /** `null` for a folder. */
  sizeBytes: number | null;
}

/** A folder where a known program keeps its models. */
export interface Place {
  name: string;
  path: string;
}

export interface Counts {
  projects: number;
  models: number;
  services: number;
  library: number;
}

export interface Exported {
  counts: Counts;
  /** Projects whose picture could not be read, so that it is not in the file. */
  withoutCover: string[];
}

/** A file, or text such as the answer of an AI. */
export type ImportSource = { kind: "file"; path: string } | { kind: "text"; text: string };

/** What an import would add. */
export interface ImportPreview {
  /** Says which preview was accepted. */
  number: number;
  projects: { name: string; path: string; found: boolean }[];
  models: { name: string; path: string; found: boolean }[];
  services: Service[];
  library: Item[];
  /** Entries that UOP has already. */
  skipped: number;
  /** Whether it has settings to offer. */
  settings: boolean;
}

export interface Imported {
  added: Counts;
  /** Entries that UOP has already. They stay as they are. */
  skipped: number;
  /** Services that were added with empty variables. */
  needsValues: { service: string; variables: string[] }[];
  /** The settings in the file, which are not used yet. `null` in an older one. */
  settings: Settings | null;
}

/** Whether UOP opens when the user signs in to the computer. */
export interface Autostart {
  /** False in a development build, which cannot start by itself. */
  available: boolean;
  enabled: boolean;
}

export interface FoundUpdate {
  version: string;
  notes: string;
  /** The terms of that version. `null` when the server does not tell them. */
  license: string | null;
  /** They are not the ones of the version that runs now, so the user has to accept them first. */
  isNewLicense: boolean;
}

/** What is known about newer versions of UOP. */
export interface UpdateStatus {
  /** The one that runs now. */
  version: string;
  /** False in a build that was not told where new versions are. */
  isSetUp: boolean;
  /** False for a program file that was not installed, which cannot replace itself. */
  canInstall: boolean;
  found: FoundUpdate | null;
  /** When an answer came the last time. */
  checkedAt: number | null;
  /** Why the last check failed. */
  problem: string | null;
}

export type UpdateProgress = { step: "downloading"; percent: number | null } | { step: "installing" };

export type DataFile = "projects" | "models" | "services" | "library" | "launches" | "settings";

export type ColorMode = "system" | "light" | "dark";

export interface Settings {
  theme: string;
  colorMode: ColorMode;
  hiddenInSidebar: string[];
  hiddenOnHome: string[];
  /** How the Projects page is sorted. */
  projectOrder: string;
  /** Closing the window leaves UOP running, with its icon in the tray. */
  keepInTray: boolean;
  notifyFailures: boolean;
  /** Looks for newer versions of UOP now and then. */
  checkUpdates: boolean;
  seenWelcome: boolean;
}

/** What Git knows about the folder of a project. */
export interface GitStatus {
  /** `null` when a commit is checked out instead of a branch. */
  branch: string | null;
  /** Files that differ from the last commit, new ones too. */
  changed: number;
  /** Commits that no remote has, as far as this computer knows. `null` without a remote. */
  unpushed: number | null;
  /** `null` before the first commit. */
  lastCommit: { at: number; subject: string } | null;
}

export interface AppError {
  code: "invalid" | "not_found" | "io" | "unreadable_data" | "unknown";
  message: string;
}

export function toAppError(error: unknown): AppError {
  if (typeof error === "object" && error !== null && "code" in error && "message" in error) {
    return error as AppError;
  }
  return { code: "unknown", message: String(error) };
}

export const api = {
  loadSettings: () => invoke<Settings>("load_settings"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  listProjects: () => invoke<Project[]>("list_projects"),
  saveProject: (id: string | null, input: ProjectInput) =>
    invoke<Project>("save_project", { id, input }),
  arrangeProjects: (ids: string[]) => invoke<void>("arrange_projects", { ids }),
  /** With its services, all of them go or none: one that still runs is refused. */
  removeProject: (id: string, withServices = false) => invoke<void>("remove_project", { id, withServices }),
  measureProject: (id: string) => invoke<Measurement>("measure_project", { id }),
  /** `null` when the folder is in no repository. */
  projectGit: (id: string) => invoke<GitStatus | null>("project_git", { id }),
  openProjectFolder: (id: string) => invoke<void>("open_project_folder", { id }),
  openProjectLink: (id: string, url: string) => invoke<void>("open_project_link", { id, url }),
  findProjects: (folder: string) => invoke<Found<FoundProject>>("find_projects", { folder }),
  listModels: () => invoke<Model[]>("list_models"),
  saveModel: (id: string | null, input: ModelInput) => invoke<Model>("save_model", { id, input }),
  removeModel: (id: string) => invoke<void>("remove_model", { id }),
  measureModel: (id: string) => invoke<Measurement>("measure_model", { id }),
  openModelFolder: (id: string) => invoke<void>("open_model_folder", { id }),
  findModels: (folder: string) => invoke<Found<FoundModel>>("find_models", { folder }),
  loadedModels: () => invoke<LoadedModel[]>("loaded_models"),
  modelPlaces: () => invoke<Place[]>("model_places"),
  listServices: () => invoke<Service[]>("list_services"),
  findServices: () => invoke<{ projectId: string; services: FoundService[] }[]>("find_services"),
  saveService: (id: string | null, input: ServiceInput) => invoke<Service>("save_service", { id, input }),
  removeService: (id: string) => invoke<void>("remove_service", { id }),
  launchService: (id: string) => invoke<Launch>("launch_service", { id }),
  checkLaunch: (id: string) => invoke<LaunchCheck | null>("check_launch", { id }),
  stopService: (id: string) => invoke<void>("stop_service", { id }),
  /** What the last launch printed, or the one before it. */
  serviceLog: (id: string, previous = false) => invoke<string>("service_log", { id, previous }),
  openService: (id: string) => invoke<void>("open_service", { id }),
  checkServices: () => invoke<ServiceCheck[]>("check_services"),
  listLibrary: () => invoke<Item[]>("list_library"),
  saveItem: (id: string | null, input: ItemInput) => invoke<Item>("save_library_item", { id, input }),
  removeItem: (id: string) => invoke<void>("remove_library_item", { id }),
  /** With `leaveTask` the entry forgets its task, so that it can get a new one. */
  setItemDone: (id: string, done: boolean, leaveTask: boolean) => invoke<Item>("set_library_item_done", { id, done, leaveTask }),
  setItemPinned: (id: string, pinned: boolean) => invoke<Item>("set_library_item_pinned", { id, pinned }),
  openItemLink: (id: string) => invoke<void>("open_library_link", { id }),
  schedulerRunning: () => invoke<boolean>("scheduler_running"),
  scheduleItem: (id: string, schedule: Schedule) => invoke<Item>("schedule_library_item", { id, schedule }),
  /** The library after a look at what became of its tasks. Fails while LLM Scheduler is closed. */
  followScheduler: () => invoke<Item[]>("follow_scheduler"),
  listLaunches: () => invoke<Launch[]>("list_launches"),
  /** Someone clicked the notification about a service. */
  onShowService: (handler: (id: string) => void) => listen<string>("show-service", (e) => handler(e.payload)),
  onLaunchesChanged: (handler: () => void) => listen("launches-changed", handler),
  listPorts: () => invoke<Listener[]>("list_ports"),
  listenerOrigin: ({ port, address, pid }: Listener) => invoke<Origin>("listener_origin", { port, address, pid }),
  detectTools: () => invoke<ToolReport[]>("detect_tools"),
  setToolPath: (tool: Tool, path: string | null) => invoke<void>("set_tool_path", { tool, path }),
  exportData: (path: string) => invoke<Exported>("export_data", { path }),
  previewImport: (source: ImportSource) => invoke<ImportPreview>("preview_import", { source }),
  /** Adds what the preview with this number showed. */
  importData: (number: number) => invoke<Imported>("import_data", { number }),
  autostart: () => invoke<Autostart>("autostart"),
  setAutostart: (enabled: boolean) => invoke<void>("set_autostart", { enabled }),
  updateStatus: () => invoke<UpdateStatus>("update_status"),
  checkUpdates: () => invoke<void>("check_updates"),
  /** UOP opens again after it. Comes back only with an error, or with `false` when it was cancelled. */
  /** With the new terms that the user has accepted, if there are any. */
  installUpdate: (acceptedLicense: string | null) => invoke<boolean>("install_update", { acceptedLicense }),
  cancelUpdate: () => invoke<void>("cancel_update"),
  openUpdatePage: () => invoke<void>("open_update_page"),
  onUpdatesChanged: (handler: () => void) => listen("updates-changed", handler),
  onUpdateProgress: (handler: (progress: UpdateProgress) => void) => listen<UpdateProgress>("update-progress", (e) => handler(e.payload)),
  openDataFolder: () => invoke<void>("open_data_folder"),
  dataFolder: () => invoke<string>("data_folder"),
  setAsideDataFile: (file: DataFile) =>
    invoke<string | null>("set_aside_data_file", { file }),
};

export const pickFolder = (title: string, defaultPath?: string) =>
  open({ directory: true, title, defaultPath });

export const pickFile = (title: string, defaultPath?: string) => open({ title, defaultPath });

const EXPORT_FILES = [{ name: "UOP export", extensions: ["json"] }];

export const pickExportTarget = (name: string) =>
  save({ title: "Export UOP data", defaultPath: name, filters: EXPORT_FILES });

export const pickExport = () => open({ title: "Import UOP data", filters: EXPORT_FILES });

export const pickImage = () =>
  open({
    title: "Choose a cover image",
    filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
  });

export function coverUrl(dataFolder: string, cover: string): string {
  const separator = dataFolder.includes("\\") ? "\\" : "/";
  return convertFileSrc([dataFolder, "covers", cover].join(separator));
}
