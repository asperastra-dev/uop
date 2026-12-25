import { useCallback, useEffect, useRef, useState } from "react";
import { api, toAppError, type AppError, type Item, type ItemInput, type Schedule } from "./api";

/** How often a closed LLM Scheduler is looked for while it still has something to learn. */
const TELL_EVERY_MS = 60_000;

export function useLibrary() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  /** Counts changes made here, so that an answer from before one of them cannot undo it. */
  const changes = useRef(0);

  /** Looks what became of the tasks, and tells which entries are done. While LLM Scheduler is closed, the last known state stays. */
  const follow = useCallback(async () => {
    const before = changes.current;
    try {
      const list = await api.followScheduler();
      if (changes.current === before) setItems(list);
    } catch {
      // Closed, or library.json is unreadable, which `load` reports.
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const list = await api.listLibrary();
      changes.current += 1;
      setItems(list);
      setError(null);
      if (list.some(hasTask)) void follow();
    } catch (e) {
      setError(toAppError(e));
    }
  }, [follow]);

  useEffect(() => void load(), [load]);

  const anyTask = items?.some(hasTask) ?? false;
  useEffect(() => {
    if (!anyTask) return;
    const onFocus = () => void follow();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [anyTask, follow]);

  const anyToTell = items?.some(isToTell) ?? false;
  useEffect(() => {
    if (!anyToTell) return;
    const timer = setInterval(() => void follow(), TELL_EVERY_MS);
    return () => clearInterval(timer);
  }, [anyToTell, follow]);

  const put = (saved: Item) => {
    changes.current += 1;
    setItems((list) => (list?.some((i) => i.id === saved.id)
      ? list.map((i) => (i.id === saved.id ? saved : i)) : [...(list ?? []), saved]));
    return saved;
  };

  return {
    items, error, load, follow,
    save: async (id: string | null, input: ItemInput) => put(await api.saveItem(id, input)),
    setDone: async (item: Item, done: boolean) => {
      const saved = put(await api.setItemDone(item.id, done, !done && isHistory(item)));
      if (isToTell(saved)) void follow();
      return saved;
    },
    setPinned: async (id: string, pinned: boolean) => put(await api.setItemPinned(id, pinned)),
    schedule: async (id: string, schedule: Schedule) => put(await api.scheduleItem(id, schedule)),
    remove: async (id: string) => {
      await api.removeItem(id);
      changes.current += 1;
      setItems((list) => list?.filter((i) => i.id !== id) ?? null);
    },
  };
}

const hasTask = (item: Item) => item.task !== null;

/** Whether LLM Scheduler does not know yet that the entry was finished or opened again. */
export const isToTell = ({ task, doneAt }: Item) => task !== null && task.done !== (doneAt !== null);

/** Whether the task was done at a time that has passed, so that it cannot be opened again for later. */
const isHistory = ({ task }: Item) => task !== null && task.done && task.startsAt !== null && new Date(task.startsAt.replace(" ", "T")) < new Date();

export type LibraryState = ReturnType<typeof useLibrary>;
