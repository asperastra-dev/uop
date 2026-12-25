import { useState } from "react";
import type { Item } from "../../api";
import { useApp } from "../../appState";
import { FormDialog } from "../../components/FormDialog";

const KINDS = [{ id: "toDo", name: "To do" }, { id: "note", name: "Note" }] as const;

/** Adds an entry, or edits the one it is given. */
export function ItemForm({ item }: { item?: Item }) {
  const { library, projects: { items: projects }, close } = useApp();
  const [kind, setKind] = useState(item?.kind ?? "toDo");
  const [title, setTitle] = useState(item?.title ?? "");
  const [link, setLink] = useState(item?.link ?? "");
  const [note, setNote] = useState(item?.note ?? "");
  const [minutes, setMinutes] = useState(item?.minutes?.toString() ?? "");
  const [projectId, setProjectId] = useState(item?.projectId ?? "");
  // A project that was removed from UOP counts as none.
  const project = projects?.some((p) => p.id === projectId) ? projectId : "";

  const submit = () => library.save(item?.id ?? null, {
    kind, title, link: link.trim() || null, note, minutes: minutes && kind === "toDo" ? Number(minutes) : null, projectId: project || null,
  });

  return (
    <FormDialog title={item ? "Edit entry" : "Add to Library"} submitLabel="Save" onSubmit={submit} onClose={close}>
      <fieldset className="field">
        <legend className="visually-hidden">Kind</legend>
        <div className="choices">
          {KINDS.map(({ id, name }) => (
            <label className="choice small" key={id}>
              <input type="radio" name="kind" checked={kind === id} onChange={() => setKind(id)} />{name}
            </label>
          ))}
        </div>
        {item?.task && kind === "note" && <p className="muted">Its task stays in LLM Scheduler, but UOP no longer follows it.</p>}
      </fieldset>
      <div className="field">
        <label htmlFor="item-title">Title</label>
        <input id="item-title" className="input" value={title} placeholder="Taken from the link or note when empty"
          onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="item-link">Link</label>
        <input id="item-link" className="input" value={link} placeholder="https://" spellCheck={false} onChange={(e) => setLink(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="item-note">Note</label>
        <textarea id="item-note" className={`input ${kind === "note" ? "long" : ""}`} value={note}
          placeholder={kind === "note" ? "" : "Why it is worth it, or where to start"}
          onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="row pair">
        {kind === "toDo" && <div className="field grow">
          <label htmlFor="item-minutes">Minutes it takes</label>
          <input id="item-minutes" className="input" type="number" min={1} max={1440} value={minutes} placeholder="Not set"
            onChange={(e) => setMinutes(e.target.value)} />
        </div>}
        <div className="field grow">
          <label htmlFor="item-project">Project</label>
          <select id="item-project" className="input" value={project} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">None</option>
            {projects?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>
    </FormDialog>
  );
}
