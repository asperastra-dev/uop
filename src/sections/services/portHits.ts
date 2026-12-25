import type { Listener } from "../../api";
import type { AppState, Hit } from "../../appState";
import { serviceAt } from "./portService";

/** Ports for the search. Those of saved services are found with the service already. */
export function portHits({ services, navigate, close }: AppState, listeners: Listener[]): Hit[] {
  const seen = new Set<string>();
  return listeners.flatMap((listener) => {
    const { port, pid, processName } = listener;
    // The same program often listens on several addresses.
    const key = `port ${port} ${pid}`;
    if (seen.has(key) || serviceAt(listener, services.items ?? [])) return [];
    seen.add(key);
    return [{
      key,
      name: `Port ${port}`,
      detail: `${processName ?? "Unknown process"}${pid ? `, PID ${pid}` : ""}`,
      open: () => {
        close();
        navigate("services", String(port));
      },
    }];
  });
}
