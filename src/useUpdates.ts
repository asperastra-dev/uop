import { useCallback, useEffect, useState } from "react";
import { api, type UpdateStatus } from "./api";

/** Newer versions of UOP. The Rust side looks for them, also while the window is hidden. */
export function useUpdates() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const load = useCallback(async () => setStatus(await api.updateStatus()), []);

  useEffect(() => {
    void load();
    const unlisten = api.onUpdatesChanged(() => void load());
    return () => void unlisten.then((stop) => stop());
  }, [load]);

  const check = async () => {
    setChecking(true);
    try {
      await api.checkUpdates();
    } catch {
      // The status says why.
    }
    await load();
    setChecking(false);
  };

  return { status, checking, check };
}

export type UpdatesState = ReturnType<typeof useUpdates>;
