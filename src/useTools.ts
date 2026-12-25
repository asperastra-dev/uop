import { useCallback, useEffect, useState } from "react";
import { api, toAppError, type Tool, type ToolReport } from "./api";

export function useTools() {
  const [reports, setReports] = useState<ToolReport[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setChecking(true);
    try {
      setReports(await api.detectTools());
      setError(null);
    } catch (e) {
      setError(toAppError(e).message);
    }
    setChecking(false);
  }, []);

  useEffect(() => void refresh(), [refresh]);

  const choose = async (tool: Tool, path: string | null) => {
    await api.setToolPath(tool, path);
    await refresh();
  };

  return { reports, checking, error, refresh, choose };
}

export type ToolsState = ReturnType<typeof useTools>;
