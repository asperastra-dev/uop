import { useCallback, useEffect, useRef, useState } from "react";
import { toAppError, type AppError } from "./api";
import type { Kind, Measurements } from "./useMeasurements";

interface Backend<T, I> {
  list: () => Promise<T[]>;
  save: (id: string | null, input: I) => Promise<T>;
  /** Only for a kind whose saved order people choose. */
  arrange?: (ids: string[]) => Promise<void>;
  remove: (id: string, withServices?: boolean) => Promise<void>;
}

/** Saved entries that each point to a path on disk. `backend` must stay the same object. */
export function useCatalog<T extends { id: string; path: string }, I>(
  kind: Kind,
  backend: Backend<T, I>,
  { measure, forget }: Measurements,
) {
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState<AppError | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await backend.list();
      setItems(list);
      setError(null);
      void measure(list.map(({ id }) => ({ kind, id })));
    } catch (e) {
      setError(toAppError(e));
    }
  }, [backend, kind, measure]);

  useEffect(() => void load(), [load]);

  const save = async (id: string | null, input: I) => {
    const saved = await backend.save(id, input);
    const before = items?.find((item) => item.id === id);
    setItems((list) =>
      before ? list!.map((item) => (item.id === saved.id ? saved : item)) : [...(list ?? []), saved],
    );
    if (before?.path !== saved.path) {
      forget({ kind, id: saved.id });
      void measure([{ kind, id: saved.id }]);
    }
    return saved;
  };

  const arrangements = useRef(Promise.resolve());
  /** Shows the new order at once. It goes back when it cannot be saved. */
  const arrange = async (ids: string[]) => {
    const place = (item: T) => (ids.includes(item.id) ? ids.indexOf(item.id) : ids.length);
    setItems((list) => list && [...list].sort((a, b) => place(a) - place(b)));
    // In order, so that quick moves cannot leave an older order on disk.
    const saved = arrangements.current.then(() => backend.arrange?.(ids));
    arrangements.current = saved.catch(() => {});
    try {
      await saved;
    } catch (e) {
      setItems(await backend.list());
      throw e;
    }
  };

  const remove = async (id: string, withServices?: boolean) => {
    await backend.remove(id, withServices);
    setItems((list) => list?.filter((item) => item.id !== id) ?? null);
  };

  return { items, error, load, save, arrange, remove };
}

export type Catalog<T, I> = {
  items: T[] | null;
  error: AppError | null;
  load: () => Promise<void>;
  save: (id: string | null, input: I) => Promise<T>;
  arrange: (ids: string[]) => Promise<void>;
  remove: (id: string, withServices?: boolean) => Promise<void>;
};
