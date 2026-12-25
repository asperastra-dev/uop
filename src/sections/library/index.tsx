import type { Item } from "../../api";
import { useApp, type AppState, type Section } from "../../appState";
import { formatDate, shortLink } from "../../format";
import { ItemDetails } from "./ItemDetails";
import { ItemForm } from "./ItemForm";
import { LibraryPage } from "./LibraryPage";
import { planText } from "./plan";

const SHOWN = 5;

const toDo = ({ library: { items } }: Pick<AppState, "library">) => items?.filter((i) => i.kind === "toDo" && i.doneAt === null) ?? [];

export const library: Section = {
  id: "library",
  name: "Library",
  icon: "library",
  Page: LibraryPage,
  note: (app) => String(toDo(app).length || ""),
  homeOrder: 5,
  tile: (app) => {
    const { length } = toDo(app);
    return length > 0 ? { note: `${length} to do`, body: <Waiting /> } : null;
  },
  find: ({ library: { items }, show, navigate }) => (items ?? []).map((i) => ({
    key: i.id,
    name: i.title,
    detail: i.link ? shortLink(i.link) : i.kind === "note" ? "Note" : "",
    words: i.note,
    open: () => (i.kind === "note" ? navigate("library", i.id) : show(<ItemDetails id={i.id} />)),
  })),
  start: {
    label: "Add to Library",
    dialog: () => <ItemForm />,
    hasEntries: ({ library: { items } }) => (items?.length ?? 0) > 0,
  },
  problems: ({ library: { error, load } }) => [{ file: "library", error, onFixed: load }],
};

/** What has a time comes first, then what has waited longest. */
function Waiting() {
  const app = useApp();
  const start = (item: Item) => item.task?.startsAt ?? "9";
  const next = toDo(app).sort((a, b) => start(a).localeCompare(start(b)) || a.addedAt - b.addedAt).slice(0, SHOWN);
  return (
    <ul className="recent plain">
      {next.map((item) => (
        <li key={item.id}>
          <button type="button" onClick={() => app.show(<ItemDetails id={item.id} />)}>
            <strong className="truncate">{item.title}</strong>
            <span className="muted">{item.task ? planText(item) : formatDate(item.addedAt)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
