import { useState } from "react";
import type { Item } from "../../api";
import { useApp } from "../../appState";
import { NoteEditor } from "./NoteEditor";
import { NoteList } from "./NoteList";

/** Stands for the notes without a project in the filter. */
const NO_PROJECT = "none";

/** The notes on the left and the open one on the right. `initial` is the id of the note to open. */
export function NotesView({ notes, initial }: { notes: Item[]; initial: string }) {
  const { projects } = useApp();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const sorted = [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.addedAt - a.addedAt);
  /** The key keeps the editor in place while a new note gets its id, which can come after another one is open. */
  const [open, setOpen] = useState(() => ({ key: 0, id: notes.some((n) => n.id === initial) ? initial : sorted[0]?.id ?? null, fresh: false }));

  // A project that was removed from UOP counts as none.
  const projectOf = (note: Item) => projects.items?.find((p) => p.id === note.projectId);
  const used = projects.items?.filter((p) => notes.some((n) => n.projectId === p.id)) ?? [];
  const chosen = filter === NO_PROJECT || used.some((p) => p.id === filter) ? filter : "";
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = sorted.filter((note) => {
    const project = projectOf(note);
    if (chosen && (project?.id ?? NO_PROJECT) !== chosen) return false;
    const text = [note.title, note.note, note.link, project?.name].join("\n").toLowerCase();
    return words.every((w) => text.includes(w));
  });

  const go = (id: string | null) => setOpen((last) => ({ key: last.key + 1, id, fresh: id === null }));
  // It may have been removed or moved to To do.
  const current = notes.find((n) => n.id === open.id) ?? null;

  return (
    <div className="notes">
      <div className="panel notes-side">
        <div className="row">
          <input className="input search grow" type="search" aria-label="Search notes" placeholder="Search notes" value={query}
            onChange={(e) => setQuery(e.target.value)} />
          <button type="button" className="button primary" onClick={() => go(null)}>New note</button>
        </div>
        {used.length > 0 && (
          <select className="input" aria-label="Notes of a project" value={chosen} onChange={(e) => setFilter(e.target.value)}>
            <option value="">All projects</option>
            {used.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value={NO_PROJECT}>No project</option>
          </select>
        )}
        {shown.length === 0 && <p className="muted">{notes.length === 0 ? "No notes yet." : "No note matches."}</p>}
        <NoteList notes={shown} openId={open.id} projectOf={projectOf} onOpen={go} />
      </div>
      {(current || open.id === null) ? (
        <NoteEditor key={open.key} note={current} focus={open.fresh} projectId={chosen && chosen !== NO_PROJECT ? chosen : null}
          onCreated={(id) => setOpen((last) => (last.key === open.key ? { ...last, id } : last))} onGone={() => go(shown.find((n) => n.id !== open.id)?.id ?? null)} />
      ) : (
        <div className="panel empty"><p>Choose a note on the left, or write a new one.</p></div>
      )}
    </div>
  );
}
