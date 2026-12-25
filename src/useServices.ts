import { useCallback, useEffect, useRef, useState } from "react";
import { api, toAppError, type AppError, type Launch, type Service, type ServiceInput } from "./api";
import { serviceStatus } from "./status";

const CHECK_EVERY_MS = 5000;

export function useServices() {
  const [items, setItems] = useState<Service[] | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [launches, setLaunches] = useState<Launch[] | null>(null);
  const [launchesError, setLaunchesError] = useState<AppError | null>(null);
  const [reachable, setReachable] = useState<Record<string, boolean | null>>({});
  const [busy, setBusy] = useState<Record<string, "launching" | "stopping" | undefined>>({});
  const checking = useRef(false);

  const checkAddresses = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    try {
      const results = await api.checkAddresses();
      setReachable(Object.fromEntries(results.map((r) => [r.id, r.reachable])));
    } catch {
      // services.json is unreadable, which `load` reports.
      setReachable({});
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
    void checkAddresses();
  }, [checkAddresses]);

  useEffect(() => {
    void load();
    void loadLaunches();
    const unlisten = api.onLaunchesChanged(() => {
      void loadLaunches();
      void checkAddresses();
    });
    const timer = setInterval(() => {
      if (!document.hidden) void checkAddresses();
    }, CHECK_EVERY_MS);
    return () => {
      clearInterval(timer);
      void unlisten.then((stop) => stop());
    };
  }, [load, loadLaunches, checkAddresses]);

  const save = async (id: string | null, input: ServiceInput) => {
    const saved = await api.saveService(id, input);
    setItems((list) => (id ? list!.map((s) => (s.id === id ? saved : s)) : [...(list ?? []), saved]));
    void checkAddresses();
    return saved;
  };

  const remove = async (id: string) => {
    await api.removeService(id);
    setItems((list) => list?.filter((s) => s.id !== id) ?? null);
  };

  const during = async (id: string, state: "launching" | "stopping", work: () => Promise<unknown>) => {
    setBusy((all) => ({ ...all, [id]: state }));
    try {
      await work();
      await loadLaunches();
      void checkAddresses();
    } finally {
      setBusy((all) => ({ ...all, [id]: undefined }));
    }
  };

  const lastLaunch = (id: string) => launches?.find((l) => l.serviceId === id);

  return {
    items, error, launchesError, load, loadLaunches, checkAddresses, save, remove, lastLaunch,
    busy: (id: string) => busy[id],
    /** A program that cannot start is not an exception: the launch says why. */
    launch: (id: string) => during(id, "launching", () => api.launchService(id)),
    stop: (id: string) => during(id, "stopping", () => api.stopService(id)),
    /** Whether opening the address would show nothing but an error of the browser. */
    silent: (id: string) => reachable[id] === false,
    status: (service: Service) => serviceStatus(service, lastLaunch(service.id), reachable[service.id]),
  };
}

export type ServicesState = ReturnType<typeof useServices>;
