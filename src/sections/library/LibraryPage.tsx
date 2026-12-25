import { useEffect, useState, type SyntheticEvent } from "react";
import type { Item } from "../../api";
import { useApp } from "../../appState";
import { formatDate, shortLink } from "../../format";
import { useAttempt } from "../../useAttempt";
import { readEntry } from "./entryText";
import { ItemActions } from "./ItemActions";
import { ItemDetails } from "./ItemDetails";
import { NotesView } from "./NotesView";
import { planText } from "./plan";

type View = "toDo" | "notes" | "done";

const viewOf = (item: Item): View => (item.kind === "note" ? "notes" : item.doneAt === null ? "toDo" : "done");

const EMPTY = {
  toDo: "Nothing to do here.",
  done: "Nothing is done yet.",
};

export function LibraryPage() {
  const { library, projects, show, pageQuery } = useApp();
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<View>(pageQuery ? "notes" : "toDo");
  const done = view === "done";
  const { error, attempt } = useAttempt();
  const items = library.items ?? [];
  const shown = items.filter((i) => viewOf(i) === view)
    .sort((a, b) => (done ? b.doneAt! - a.doneAt! : b.addedAt - a.addedAt));

  const { follow } = library;
  useEffect(() => void follow(), [follow]);

  const add = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (!text.trim() || saving) return;
    setSaving(true);
    await attempt(async () => {
      await library.save(null, readEntry(text));
      setText("");
      if (done) setView("toDo");
    });
    setSaving(false);
  };
  const tab = (id: View, label: string) => (
    <button type="button" className="tab" aria-pressed={view === id} onClick={() => setView(id)}>
      {label} <span className="muted">{items.filter((i) => viewOf(i) === id).length}</span>
    </button>
  );

  return (
    <div className={`page ${view === "notes" ? "fill" : ""}`}>
      <header className="page-head"><h1>Library</h1></header>
      <div className="tabs" role="group" aria-label="View">{tab("toDo", "To do")}{tab("notes", "Notes")}{tab("done", "Done")}</div>
      {view === "notes" ? (
        library.items && <NotesView notes={shown} initial={pageQuery} />
      ) : (
        <>
          <form className="row" onSubmit={(e) => void add(e)}>
            <input className="input grow" aria-label="New entry" placeholder="Paste a link or write what to do" value={text}
              disabled={!library.items} onChange={(e) => setText(e.target.value)} />
            <button type="submit" className="button primary" disabled={!text.trim() || saving}>Save</button>
          </form>
          {error && <p className="error" role="alert">{error}</p>}
          {library.items && items.length === 0 && (
            <div className="panel empty">
              <h2>Nothing kept yet</h2>
              <p>Keep what you want to watch, read or go through, and LLM Scheduler can find the time for it. Notes are for what you only want to find again.</p>
            </div>
          )}
          {items.length > 0 && shown.length === 0 && <p className="muted">{EMPTY[view]}</p>}
          {shown.length > 0 && (
            <div className="panel table-wrap">
              <table className="wide">
                <thead>
                  <tr><th scope="col">Entry</th><th scope="col" className={done ? "" : "spare"}>{done ? "Done" : "Added"}</th>{!done && <th scope="col">Planned</th>}
                    <th scope="col" className="end">Actions</th></tr>
                </thead>
                <tbody>
                  {shown.map((item) => {
                    const project = projects.items?.find((p) => p.id === item.projectId)?.name;
                    // The first line of the note says more than a link that is in the title already.
                    const link = item.link && shortLink(item.link) !== item.title ? shortLink(item.link) : "";
                    const line = [project, item.note.split("\n")[0] || link].filter(Boolean).join(" · ");
                    return (
                      <tr key={item.id}>
                        <th scope="row">
                          <button type="button" className="name truncate" onClick={() => show(<ItemDetails id={item.id} />)}>{item.title}</button>
                          {line && <div className="note truncate">{line}</div>}
                        </th>
                        <td className={`size muted ${done ? "" : "spare"}`}>{formatDate(item.doneAt ?? item.addedAt)}</td>
                        {!done && <td className={`size ${item.task?.startsAt ? "" : "muted"}`}>{planText(item)}</td>}
                        <td><div className="actions end"><ItemActions {...{ item, attempt }} /></div></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
