import { toAppError } from "../api";
import { count } from "../format";

export interface Pick {
  key: string;
  name: string;
  /** A second line, such as the folder. Empty for none. */
  detail: string;
  /** The detail in full. */
  title?: string;
  /** What it is, shown at the end of its row. */
  note: string;
  /** UOP has it already. */
  added: boolean;
}

interface Props {
  items: Pick[];
  chosen: ReadonlySet<string>;
  onChange: (chosen: ReadonlySet<string>) => void;
}

/** Things that were found, to tick those that should become entries. */
export function PickList({ items, chosen, onChange }: Props) {
  const open = items.filter((i) => !i.added);
  const selected = open.filter((i) => chosen.has(i.key));
  const toggle = (key: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(key);
    else next.delete(key);
    onChange(next);
  };
  return (
    <div className="picks">
      <label className="picks-all">
        <input type="checkbox" checked={open.length > 0 && selected.length === open.length} disabled={open.length === 0}
          onChange={(e) => onChange(new Set(e.target.checked ? open.map((i) => i.key) : []))} />
        <span>Select all</span>
        <span className="muted">{selected.length} of {items.length} selected</span>
      </label>
      <ul>
        {items.map(({ key, name, detail, title, note, added }) => (
          <li key={key}>
            <label>
              <input type="checkbox" checked={!added && chosen.has(key)} disabled={added} onChange={(e) => toggle(key, e.target.checked)} />
              <span>
                <strong className="truncate">{name}</strong>
                {detail && <span className="path mono truncate" title={title}>{detail}</span>}
              </span>
              <span className="muted">{added ? "Already added" : note}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Saves one after the other. What failed is told at the end, so the rest is not held up by it. */
export async function saveEach<I>(chosen: { name: string; input: I }[], noun: string, save: (input: I) => Promise<unknown>, isClosed: () => boolean) {
  const failures: string[] = [];
  for (const { name, input } of chosen) {
    if (isClosed()) return;
    try {
      await save(input);
    } catch (e) {
      failures.push(`${name}: ${toAppError(e).message}`);
    }
  }
  // What was saved now shows as added, so another try only repeats the rest.
  if (failures.length > 0) throw new Error(`${count(failures.length, noun)} could not be added. ${failures.join(" ")}`);
}
