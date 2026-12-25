import type { Item, Project } from "../../api";
import { Icon } from "../../components/Icon";
import { formatDate } from "../../format";
import { noteBody } from "./entryText";

interface Props {
  notes: Item[];
  openId: string | null;
  projectOf: (note: Item) => Project | undefined;
  onOpen: (id: string) => void;
}

export function NoteList({ notes, openId, projectOf, onOpen }: Props) {
  return (
    <ul className="notes-list">
      {notes.map((note) => (
        <li key={note.id}>
          <button type="button" aria-label={note.title} aria-current={note.id === openId || undefined}
            onClick={() => note.id !== openId && onOpen(note.id)}>
            <span className="row">
              <strong className="truncate grow">{note.title}</strong>
              {note.pinned && <Icon name="pin" />}
            </span>
            <span className="truncate muted">
              {[formatDate(note.addedAt), projectOf(note)?.name, noteBody(note).trim().split("\n")[0]].filter(Boolean).join(" · ")}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
