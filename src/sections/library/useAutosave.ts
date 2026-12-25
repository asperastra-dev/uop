import { useCallback, useEffect, useRef, useState } from "react";
import { toAppError, type Item } from "../../api";
import { useApp } from "../../appState";
import { ownTitle } from "./entryText";

const PAUSE_MS = 400;

export interface Draft {
  title: string;
  note: string;
  link: string | null;
  projectId: string | null;
}

const isEmpty = (d: Draft) => !d.title.trim() && !d.note.trim() && !d.link;

/** Saves a note after a pause in typing, and at once when its editor goes away. */
export function useAutosave(note: Item | null, projectId: string | null, onCreated: (id: string) => void) {
  const { library } = useApp();
  const [draft, setDraft] = useState<Draft>(() => (note
    ? { title: ownTitle(note), note: note.note, link: note.link, projectId: note.projectId }
    : { title: "", note: "", link: null, projectId }));
  const [state, setState] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** What is on screen and what is on disk. They live outside of React, because saving goes on after the editor is gone. */
  const live = useRef({ draft, savedDraft: draft, item: note, timer: 0, queue: Promise.resolve() });
  const outside = useRef({ save: library.save, onCreated });
  useEffect(() => void (outside.current = { save: library.save, onCreated }));

  /** One after another, so that a new note is added once and an older text never comes last. */
  const flush = useCallback((): Promise<void> => {
    const now = live.current;
    clearTimeout(now.timer);
    now.queue = now.queue.then(async () => {
      const next = now.draft;
      if (next === now.savedDraft) return;
      if (isEmpty(next)) {
        setState(now.item ? "An empty note is not saved" : "");
        return;
      }
      setState("Saving");
      try {
        const isNew = !now.item;
        now.item = await outside.current.save(now.item?.id ?? null, { ...next, kind: "note", minutes: null });
        now.savedDraft = next;
        if (isNew) outside.current.onCreated(now.item.id);
        setError(null);
        setState(now.draft === next ? "Saved" : "Saving");
      } catch (e) {
        setError(toAppError(e).message);
        setState("Not saved");
      }
    });
    return now.queue;
  }, []);

  const change = (part: Partial<Draft>) => {
    const now = live.current;
    if (Object.entries(part).every(([key, value]) => now.draft[key as keyof Draft] === value)) return;
    now.draft = { ...now.draft, ...part };
    setDraft(now.draft);
    clearTimeout(now.timer);
    now.timer = window.setTimeout(() => void flush(), PAUSE_MS);
  };

  useEffect(() => {
    const onLeave = () => void flush();
    window.addEventListener("blur", onLeave);
    window.addEventListener("pagehide", onLeave);
    return () => {
      window.removeEventListener("blur", onLeave);
      window.removeEventListener("pagehide", onLeave);
      void flush();
    };
  }, [flush]);

  /** Saves what was typed so far. Fails if that is not possible, so that nothing else happens to an older text. */
  const finish = async (): Promise<Item> => {
    await flush();
    const { item, draft: typed, savedDraft } = live.current;
    if (!item || (typed !== savedDraft && !isEmpty(typed))) throw new Error("This note could not be saved, so nothing else was done.");
    return item;
  };
  /** Forgets what was typed since the last save. */
  const discard = async () => {
    live.current.draft = live.current.savedDraft;
    await flush();
  };
  return { draft, change, state, error, finish, discard };
}
