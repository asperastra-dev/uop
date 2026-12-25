import { useCallback, useState } from "react";
import { toAppError } from "./api";

/** Runs work that may fail and keeps the reason for the page to show. */
export function useAttempt() {
  const [error, setError] = useState<string | null>(null);
  const attempt = useCallback(async (work: () => Promise<unknown>) => {
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : toAppError(e).message);
    }
  }, []);
  return { error, attempt };
}
