import { useState } from "react";
import { pickFolder, type Found, type Place } from "../api";
import { count } from "../format";
import { comparablePath } from "../overlap";
import { useAttempt } from "../useAttempt";
import { FormDialog } from "./FormDialog";
import { PickList, saveEach } from "./PickList";

/** Something in the chosen folder that can be saved as an entry. */
export interface Candidate<I> {
  name: string;
  path: string;
  /** What it is, shown at the end of its row. */
  note: string;
  /** Whether it is clearly what was looked for, so it starts out ticked. */
  likely: boolean;
  input: I;
}

interface Props<I> {
  /** Paths that UOP already has. */
  saved: string[];
  onClose: () => void;
  noun: "project" | "model";
  hint: string;
  places?: Place[];
  search: (folder: string) => Promise<Found<Candidate<I>>>;
  onSave: (input: I) => Promise<unknown>;
}

/** Searches a folder and saves what is ticked. */
export function ImportForm<I>({ saved, onClose, noun, hint, places = [], search, onSave }: Props<I>) {
  const [folder, setFolder] = useState("");
  const [found, setFound] = useState<Found<Candidate<I>> | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [searching, setSearching] = useState(false);
  const { error, attempt } = useAttempt();

  const known = new Set(saved.map(comparablePath));
  const isSaved = (c: Candidate<I>) => known.has(comparablePath(c.path));
  const items = found?.items ?? [];
  const open = items.filter((c) => !isSaved(c));
  const selected = open.filter((c) => chosen.has(c.path));

  const look = (path: string) => attempt(async () => {
    setFolder(path);
    setFound(null);
    setSearching(true);
    try {
      const result = await search(path);
      setFound(result);
      setChosen(new Set(result.items.filter((c) => c.likely).map((c) => c.path)));
    } finally {
      setSearching(false);
    }
  });

  const browse = () => attempt(async () => {
    const picked = await pickFolder(`Choose a folder with ${noun}s`, folder || undefined);
    if (picked) await look(picked);
  });

  return (
    <FormDialog title={`Import ${noun}s`} submitLabel={selected.length > 0 ? `Add ${count(selected.length, noun)}` : `Add ${noun}s`}
      disabled={searching || selected.length === 0} onSubmit={(isClosed) => saveEach(selected, noun, onSave, isClosed)} onClose={onClose} error={error}>
      <p className="muted">{hint}</p>
      <div className="row wrap">
        <button type="button" className="button" disabled={searching} onClick={() => void browse()}>Choose folder</button>
        {places.map(({ name, path }) => (
          <button type="button" className="button" key={path} title={path} disabled={searching} onClick={() => void look(path)}>{name}</button>
        ))}
      </div>
      {folder && <p className="mono truncate found-in" title={folder}>{folder}</p>}
      <div role="status" className="search-status">
        {searching && <p className="muted">Searching…</p>}
        {found && items.length === 0 && <p className="muted">No {noun}s found in this folder.</p>}
        {found?.stoppedEarly && <p className="muted">The folder is large, so the search stopped early. Choose a smaller one to see the rest.</p>}
      </div>
      {items.length > 0 && (
        <PickList chosen={chosen} onChange={setChosen} items={items.map((c) => ({
          key: c.path,
          name: c.name,
          detail: within(folder, c.path) === c.name ? "" : within(folder, c.path),
          title: c.path,
          note: c.note,
          added: isSaved(c),
        }))} />
      )}
    </FormDialog>
  );
}

/** The part of a path below the chosen folder, which is what tells the rows apart. */
function within(folder: string, path: string): string {
  return path.startsWith(folder) ? path.slice(folder.length).replace(/^[\\/]+/, "") || path : path;
}
