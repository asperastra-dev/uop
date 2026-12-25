import { createContext, useContext, type ComponentType, type ReactElement, type ReactNode } from "react";
import type { AppError, DataFile, Model, ModelInput, Project, ProjectInput, Settings } from "./api";
import type { IconName } from "./components/Icon";
import type { DiskEntry } from "./disk";
import type { Catalog } from "./useCatalog";
import type { GitState } from "./useGit";
import type { LoadedState } from "./useLoadedModels";
import type { Measurements } from "./useMeasurements";
import type { LibraryState } from "./useLibrary";
import type { ServicesState } from "./useServices";
import type { ToolsState } from "./useTools";
import type { UpdatesState } from "./useUpdates";

/** What every section can read and do. */
export interface AppState {
  projects: Catalog<Project, ProjectInput>;
  models: Catalog<Model, ModelInput>;
  /** The models that are in memory now. */
  loaded: LoadedState;
  services: ServicesState;
  tools: ToolsState;
  library: LibraryState;
  measurements: Measurements;
  git: GitState;
  updates: UpdatesState;
  /** Everything that takes room on disk. */
  entries: DiskEntry[];
  settings: Settings;
  /** Reads all entries again, after something else has changed them. */
  reload: () => void;
  changeSettings: (change: Partial<Settings>) => void;
  coverOf: (project: Project) => string | null;
  /** Goes to a page by the id of its section, or to "home" or "settings". */
  navigate: (page: string, query?: string) => void;
  /** What the page was opened to look for. Empty when it was just opened. */
  pageQuery: string;
  /** Opens a dialog in place of the one on screen. */
  show: (dialog: ReactElement) => void;
  close: () => void;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const app = useContext(AppContext);
  if (!app) throw new Error("useApp needs the App around it");
  return app;
}

/** One part of UOP. A new one gets a folder in `sections/` and a line in `registry.tsx`. */
export interface Section {
  /** Saved in the settings, so it must never change. */
  id: string;
  name: string;
  icon: IconName;
  Page: ComponentType;
  /** A few characters next to the name in the sidebar. */
  note?: (app: AppState) => string;
  /** Its place on Home. `null` while there is nothing to show. */
  tile?: (app: AppState) => Tile | null;
  /** Smaller numbers come first on Home. */
  homeOrder: number;
  /** For sections with saved entries: how to add the first ones from an empty Home. */
  start?: { label: string; dialog: () => ReactElement; hasEntries: (app: AppState) => boolean };
  /** What the search over all of UOP can find in it. */
  find?: (app: AppState) => Hit[];
  /** Its data files that could not be used. */
  problems?: (app: AppState) => DataProblem[];
}

/** One result of the search. */
export interface Hit {
  key: string;
  name: string;
  detail: string;
  /** More words that find it, which are not shown. */
  words?: string;
  open: () => void;
}

export interface Tile {
  note: string;
  body: ReactNode;
  /** Takes the whole width. */
  wide?: boolean;
}

export interface DataProblem {
  file: DataFile;
  error: AppError | null;
  onFixed: () => Promise<void>;
}
