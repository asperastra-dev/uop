import { useEffect, useRef, useState } from "react";
import { api, type Item } from "../../api";
import { useApp } from "../../appState";
import { CopyButton } from "../../components/CopyButton";
import { formatDate } from "../../format";
import { useAttempt } from "../../useAttempt";
import { copyText, isLink, ownTitle } from "./entryText";
import { useAutosave } from "./useAutosave";

interface Props {
  /** `null` for a new note, which is added with its first words. */
  note: Item | null;
  /** The project a new note starts with. */
  projectId: string | null;
  focus: boolean;
  onCreated: (id: string) => void;
  /** It was removed or is something to do now. */
  onGone: () => void;
}

/** A note that is changed in place. There is nothing to press to keep a change. */
export function NoteEditor({ note, projectId, focus, onCreated, onGone }: Props) {
  const { library, projects } = useApp();
  const { draft, change, state, error: saveError, finish, discard } = useAutosave(note, projectId, onCreated);
  const { error, attempt } = useAttempt();
  const [link, setLink] = useState(draft.link ?? "");
  const [badLink, setBadLink] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const text = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focus) text.current?.focus();
  }, [focus]);

  const project = projects.items?.some((p) => p.id === draft.projectId) ? draft.projectId! : "";
  const shown = error ?? saveError ?? (badLink ? "Enter a link such as https://example.com/article." : null);
  // Half a link would keep the text from being saved, so it waits here.
  const keepLink = () => {
    const typed = link.trim();
    const bad = typed !== "" && !isLink(typed);
    setBadLink(bad);
    if (!bad) change({ link: typed || null });
  };

  return (
    <section className="panel note-editor" aria-label="Note">
      <div className="row">
        <input className="note-title grow" aria-label="Title" placeholder="Title, or the first line" value={draft.title}
          onChange={(e) => change({ title: e.target.value })} />
        <span className="note-state muted">{state}</span>
      </div>
      <textarea ref={text} className="note-text grow" aria-label="Text" value={draft.note}
        placeholder="A prompt, a command or anything worth finding again" onChange={(e) => change({ note: e.target.value })} />
      <div className="row wrap">
        <select className="input grow" aria-label="Project" value={project} onChange={(e) => change({ projectId: e.target.value || null })}>
          <option value="">No project</option>
          {projects.items?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <input className="input grow" aria-label="Link" placeholder="Link" spellCheck={false} value={link} onChange={(e) => setLink(e.target.value)}
          aria-invalid={badLink || undefined} onBlur={keepLink} onKeyDown={(e) => e.key === "Enter" && keepLink()} />
      </div>
      {shown && <p className="error" role="alert">{shown}</p>}
      {confirming ? (
        <div className="row wrap">
          <p className="grow">Remove this note from UOP?</p>
          <button type="button" className="button" autoFocus onClick={() => setConfirming(false)}>Keep</button>
          <button type="button" className="button danger" onClick={() => void attempt(async () => {
            await discard();
            await library.remove(note!.id);
            onGone();
          })}>Remove note</button>
        </div>
      ) : (
        <div className="row wrap">
          <span className="muted grow truncate spare">{note && `Added ${formatDate(note.addedAt)}`}</span>
          <button type="button" className="button danger" disabled={!note} onClick={() => setConfirming(true)}>Remove</button>
          <button type="button" className="button" disabled={!note} onClick={() => void attempt(async () => {
            const saved = await finish();
            await library.save(saved.id, { ...saved, title: ownTitle(saved), kind: "toDo" });
            onGone();
          })}>Move to To do</button>
          <button type="button" className="button" disabled={!note} aria-pressed={note?.pinned ?? false}
            onClick={() => void attempt(() => library.setPinned(note!.id, !note!.pinned))}>{note?.pinned ? "Unpin" : "Pin"}</button>
          {note?.link && <button type="button" className="button" onClick={() => void attempt(async () => api.openItemLink((await finish()).id))}>Open link</button>}
          {copyText(draft).trim() && <CopyButton text={copyText(draft)} label="the note" primary attempt={attempt} />}
        </div>
      )}
    </section>
  );
}
