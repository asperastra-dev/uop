import { useEffect, useRef, useState, type ReactElement } from "react";
import { api, coverUrl, toAppError, type AppError, type Model, type ModelInput, type Project, type ProjectInput, type Settings } from "./api";
import { AppContext, type AppState, type DataProblem } from "./appState";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Icon, Logo, type IconName } from "./components/Icon";
import { diskEntries } from "./disk";
import { ServiceDetails } from "./sections/services/ServiceDetails";
import { HomePage } from "./sections/HomePage";
import { SECTIONS } from "./sections/registry";
import { SEARCH_KEYS, SearchDialog } from "./sections/SearchDialog";
import { Welcome } from "./sections/Welcome";
import { UpdateDialog } from "./sections/UpdateDialog";
import { SettingsPage } from "./sections/SettingsPage";
import { applyLook, knownTheme, ThemeContext } from "./themes/themes";
import { useAttempt } from "./useAttempt";
import { useCatalog } from "./useCatalog";
import { useGit } from "./useGit";
import { useLibrary } from "./useLibrary";
import { useMeasurements } from "./useMeasurements";
import { useLoadedModels } from "./useLoadedModels";
import { useServices } from "./useServices";
import { useTools } from "./useTools";
import { useUpdates } from "./useUpdates";

const DEFAULTS: Settings = { theme: "panel", colorMode: "system", hiddenInSidebar: [], hiddenOnHome: ["tools", "disk"], projectOrder: "own", keepInTray: true, notifyFailures: true, checkUpdates: true, seenWelcome: true };

const PROJECTS = { list: api.listProjects, save: api.saveProject, arrange: api.arrangeProjects, remove: api.removeProject };
const MODELS = { list: api.listModels, save: api.saveModel, remove: api.removeModel };

export function App() {
  const measurements = useMeasurements();
  const projects = useCatalog<Project, ProjectInput>("project", PROJECTS, measurements);
  const models = useCatalog<Model, ModelInput>("model", MODELS, measurements);
  const git = useGit(projects.items);
  const services = useServices();
  const tools = useTools();
  const library = useLibrary();
  const updates = useUpdates();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [settingsError, setSettingsError] = useState<AppError | null>(null);
  const [dataFolder, setDataFolder] = useState("");
  /** The number opens a page anew, also when it is on screen already. */
  const [{ page, query, visit }, setPlace] = useState({ page: "home", query: "", visit: 0 });
  const loaded = useLoadedModels(page === "home" || page === "models");
  const navigate = (next: string, search = "") => setPlace((last) => ({ page: next, query: search, visit: last.visit + 1 }));
  /** The number gives each dialog a state of its own, with nothing left from the one before. */
  const [dialog, setDialog] = useState<{ number: number; element: ReactElement } | null>(null);
  const saves = useRef(Promise.resolve());

  const loadSettings = async () => {
    try {
      const loaded = await api.loadSettings();
      setSettings(loaded);
      setSettingsError(null);
      applyLook(loaded.theme, loaded.colorMode);
    } catch (e) {
      setSettings(DEFAULTS);
      setSettingsError(toAppError(e));
    }
  };

  useEffect(() => {
    void loadSettings();
    void api.dataFolder().then(setDataFolder);
  }, []);

  const changeSettings = (change: Partial<Settings>) => {
    if (!settings) return;
    const next = { ...settings, ...change };
    setSettings(next);
    applyLook(next.theme, next.colorMode);
    // In order, so that quick clicks cannot leave an older choice on disk.
    saves.current = saves.current
      .then(() => api.saveSettings(next))
      .then(() => setSettingsError(null), (e) => setSettingsError(toAppError(e)));
  };

  const show = (element: ReactElement) => setDialog((last) => ({ number: (last?.number ?? 0) + 1, element }));
  // Not over another dialog, because a form would lose what was typed.
  const canSearch = settings !== null && dialog === null;
  useEffect(() => {
    if (!canSearch) return;
    const onKey = (event: KeyboardEvent) => {
      // A layout without Latin letters, such as Cyrillic, has another letter on the K key.
      const isK = /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() === "k" : event.code === "KeyK";
      if (!isK || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      event.preventDefault();
      show(<SearchDialog />);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canSearch]);

  // An open form stays, because it could hold what was typed.
  const free = useRef(true);
  free.current = dialog === null;
  useEffect(() => {
    const unlisten = api.onShowService((id) => {
      if (!free.current) return;
      navigate("services");
      show(<ServiceDetails id={id} />);
    });
    return () => void unlisten.then((stop) => stop());
  }, []);

  const isNew = settings?.seenWelcome === false;
  useEffect(() => {
    if (!isNew) return;
    changeSettings({ seenWelcome: true });
    show(<Welcome />);
  }, [isNew]);

  if (!settings) return null;

  const app: AppState = {
    projects, models, loaded, services, tools, library, measurements, git, updates,
    entries: diskEntries(projects.items ?? [], models.items ?? [], measurements),
    coverOf: (p) => (p.cover && dataFolder ? coverUrl(dataFolder, p.cover) : null),
    navigate, show, settings, changeSettings,
    reload: () => {
      void projects.load();
      void models.load();
      void services.load();
      void library.load();
    },
    pageQuery: query,
    close: () => setDialog(null),
  };
  const problems: DataProblem[] = [
    ...SECTIONS.flatMap((s) => s.problems?.(app) ?? []),
    { file: "settings", error: settingsError, onFixed: loadSettings },
  ];
  const Page = SECTIONS.find((s) => s.id === page)?.Page;

  const navItem = (id: string, name: string, icon: IconName, note = "") => (
    <button key={id} type="button" className="nav-item" aria-current={page === id ? "page" : undefined}
      onClick={() => navigate(id)}>
      <Icon name={icon} />
      <span>{name}</span>
      {note && <span className="mono">{note}</span>}
    </button>
  );

  return (
    <ThemeContext value={knownTheme(settings.theme)}>
      <AppContext value={app}>
        <div className="shell">
          <nav className="sidebar" aria-label="Sections">
            <div className="brand"><Logo />UOP</div>
            <button type="button" className="search-open" onClick={() => show(<SearchDialog />)}>
              <Icon name="search" /><span>Search</span><kbd>{SEARCH_KEYS}</kbd>
            </button>
            {navItem("home", "Home", "home")}
            {SECTIONS.filter((s) => !settings.hiddenInSidebar.includes(s.id)).map((s) =>
              navItem(s.id, s.name, s.icon, s.note?.(app)))}
            <div className="grow" />
            {updates.status?.found && (
              <button type="button" className="nav-item update" onClick={() => show(<UpdateDialog />)}>
                <Icon name="update" /><span>Update to {updates.status.found.version}</span>
              </button>
            )}
            {navItem("settings", "Settings", "settings")}
          </nav>
          <main>
            {dialog && <ErrorBoundary key={dialog.number} what="This dialog">{dialog.element}</ErrorBoundary>}
            {problems.map((problem) => <Problem key={problem.file} {...problem} />)}
            <ErrorBoundary key={`${page} ${visit}`} what="This page">
              {page === "home" && <HomePage hidden={settings.hiddenOnHome} />}
              {Page && <Page />}
              {page === "settings" && (
                <SettingsPage settings={settings} dataFolder={dataFolder} onChange={changeSettings} />
              )}
            </ErrorBoundary>
          </main>
        </div>
      </AppContext>
    </ThemeContext>
  );
}

/** A data file that could not be used. The old file is always kept. */
function Problem({ error, file, onFixed }: DataProblem) {
  const { error: failure, attempt } = useAttempt();
  if (!error) return null;
  return (
    <div className="notice" role="alert" style={{ marginBottom: 14 }}>
      <p>{failure ?? error.message}</p>
      <div className="actions">
        <button type="button" className="button" onClick={() => void onFixed()}>Try again</button>
        {error.code === "unreadable_data" && (
          <button type="button" className="button" onClick={() => void attempt(async () => {
            await api.setAsideDataFile(file);
            await onFixed();
          })}>Keep a copy and start fresh</button>
        )}
      </div>
    </div>
  );
}
