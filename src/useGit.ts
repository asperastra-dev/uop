import { useCallback, useEffect, useRef, useState } from "react";
import { api, type GitStatus, type Project } from "./api";

/** Coming back to the window checks again, but not at every switch between windows. */
const PAUSE_MS = 30_000;

/** `undefined` while it is not known yet, `null` without a repository. */
export type RepositoryState = (GitStatus & { failed?: undefined }) | { failed: true; branch?: undefined; lastCommit?: undefined } | null | undefined;

/** What Git knows about each project. It is read again when someone comes back to UOP. */
export function useGit(projects: Project[] | null) {
  const [states, setStates] = useState<Record<string, RepositoryState>>({});
  const [busy, setBusy] = useState(false);
  const latest = useRef(projects);
  latest.current = projects;
  const running = useRef(false);
  const again = useRef(false);
  const checkedAt = useRef(0);

  const refresh = useCallback(async () => {
    again.current = true;
    if (running.current) return;
    running.current = true;
    setBusy(true);
    while (again.current) {
      again.current = false;
      // One at a time, because each check starts programs and reads the disk.
      for (const { id } of latest.current ?? []) {
        const state = await api.projectGit(id).catch(() => ({ failed: true }) as const);
        setStates((all) => ({ ...all, [id]: state }));
      }
    }
    checkedAt.current = Date.now();
    running.current = false;
    setBusy(false);
  }, []);

  // The order of the projects does not matter here, so moving one checks nothing.
  const folders = projects?.map((p) => `${p.id} ${p.path}`).sort().join("\n");
  useEffect(() => {
    if (folders) void refresh();
  }, [folders, refresh]);

  useEffect(() => {
    const onFocus = () => {
      if (Date.now() - checkedAt.current > PAUSE_MS) void refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  return { of: (id: string) => states[id], busy, refresh };
}

export type GitState = ReturnType<typeof useGit>;
