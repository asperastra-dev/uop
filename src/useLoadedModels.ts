import { useCallback, useEffect, useRef, useState } from "react";
import { api, type LoadedModel } from "./api";

const CHECK_EVERY_MS = 5000;

/**
 * What the servers on this computer have in memory. They write each question into their
 * logs, so they are only asked while `watching`, when someone can see the answer.
 */
export function useLoadedModels(watching: boolean) {
  const [items, setItems] = useState<LoadedModel[]>([]);
  const checking = useRef(false);

  const refresh = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    // Without an answer it is not known, and nothing is claimed.
    setItems(await api.loadedModels().catch(() => []));
    checking.current = false;
  }, []);

  useEffect(() => {
    if (!watching) return;
    const check = () => {
      if (!document.hidden) void refresh();
    };
    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [watching, refresh]);

  return { items, refresh, of: (modelId: string) => items.filter((m) => m.modelId === modelId) };
}

export type LoadedState = ReturnType<typeof useLoadedModels>;
