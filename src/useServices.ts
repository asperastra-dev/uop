import { useCallback, useEffect, useRef, useState } from "react";
import { api, toAppError, type AppError, type Launch, type Service, type ServiceCheck, type ServiceInput } from "./api";
import { serviceStatus } from "./status";

const CHECK_EVERY_MS = 5000;
/** While a service starts, someone is probably looking. */
const CHECK_STARTING_MS = 1500;

export function useServices() {
  const [items, setItems] = useState<Service[] | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [launches, setLaunches] = useState<Launch[] | null>(null);
  const [launchesError, setLaunchesError] = useState<AppError | null>(null);
  const [checks, setChecks] = useState<Record<string, ServiceCheck>>({});
  const [busy, setBusy] = useState<Record<string, "launching" | "stopping" | "restarting" | undefined>>({});
  const checking = useRef(false);

  const checkServices = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    try {
      setChecks(Object.fromEntries((await api.checkServices()).map((c) => [c.id, c])));
    } catch {
      // services.json is unreadable, which `load` reports.
      setChecks({});
    }
    checking.current = false;
  }, []);

  const loadLaunches = useCallback(async () => {
    try {
      setLaunches(await api.listLaunches());
      setLaunchesError(null);
    } catch (e) {
      setLaunchesError(toAppError(e));
    }
  }, []);

  const load = useCallback(async () => {
    try {
      setItems(await api.listServices());
      setError(null);
    } catch (e) {
      setError(toAppError(e));
    }
    void checkServices();
  }, [checkServices]);

  useEffect(() => {
    void load();
    void loadLaunches();
    const unlisten = api.onLaunchesChanged(() => {
      void loadLaunches();
      void checkServices();
    });
    return () => void unlisten.then((stop) => stop());
  }, [load, loadLaunches, checkServices]);

  const lastLaunch = (id: string) => launches?.find((l) => l.serviceId === id);
  const status = (service: Service) => serviceStatus(service, lastLaunch(service.id), checks[service.id]);

  const isStarting = items?.some((s) => status(s).lamp === "busy") ?? false;
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void checkServices();
    }, isStarting ? CHECK_STARTING_MS : CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [isStarting, checkServices]);

  const save = async (id: string | null, input: ServiceInput) => {
    const saved = await api.saveService(id, input);
    setItems((list) => (id ? list!.map((s) => (s.id === id ? saved : s)) : [...(list ?? []), saved]));
    void checkServices();
    return saved;
  };

  const remove = async (id: string) => {
    await api.removeService(id);
    setItems((list) => list?.filter((s) => s.id !== id) ?? null);
  };

  const during = async (id: string, state: "launching" | "stopping" | "restarting", work: () => Promise<unknown>) => {
    setBusy((all) => ({ ...all, [id]: state }));
    try {
      await work();
      await loadLaunches();
      void checkServices();
    } finally {
      setBusy((all) => ({ ...all, [id]: undefined }));
    }
  };

  return {
    items, error, launchesError, load, loadLaunches, checkServices, save, remove, lastLaunch,
    busy: (id: string) => busy[id],
    /** A program that cannot start is not an exception: the launch says why. */
    launch: (id: string) => during(id, "launching", () => api.launchService(id)),
    stop: (id: string) => during(id, "stopping", () => api.stopService(id)),
    /** Launches nothing when the stop fails, because the service still runs then. */
    restart: (id: string) => during(id, "restarting", async () => {
      await api.stopService(id);
      await api.launchService(id);
    }),
    /** Whether opening the address would show nothing but an error of the browser. */
    silent: (id: string) => checks[id]?.reachable === false,
    status,
  };
}

export type ServicesState = ReturnType<typeof useServices>;
