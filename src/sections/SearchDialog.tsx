import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { api, type Listener } from "../api";
import { useApp, type Hit } from "../appState";
import { Dialog } from "../components/Dialog";
import { Icon, type IconName } from "../components/Icon";
import { SECTIONS } from "./registry";
import { portHits } from "./services/portHits";

const SHOWN = 12;

export const SEARCH_KEYS = /Mac/.test(navigator.userAgent) ? "⌘K" : "Ctrl K";

interface Result extends Hit {
  icon: IconName;
  kind: string;
}

/** Smaller is better: the start of the name, then inside it, then anywhere else. `null` when a word is missing. */
export function rank({ name, detail, words = "" }: Pick<Hit, "name" | "detail" | "words">, query: string): number | null {
  const needles = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const title = name.toLocaleLowerCase();
  const all = `${title}\n${detail}\n${words}`.toLocaleLowerCase();
  if (!needles.every((n) => all.includes(n))) return null;
  if (needles.every((n) => title.includes(n))) return title.startsWith(needles[0] ?? "") ? 0 : 1;
  return 2;
}

/** Finds anything in UOP and opens it. */
export function SearchDialog() {
  const app = useApp();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [listeners, setListeners] = useState<Listener[]>([]);
  const id = useId();
  // Without ports the rest can still be found.
  useEffect(() => void api.listPorts().then(setListeners, () => {}), []);

  const go = (page: string) => () => {
    app.close();
    app.navigate(page);
  };
  const all: Result[] = [
    ...SECTIONS.flatMap((s) => (s.find?.(app) ?? []).map((hit) => ({ ...hit, icon: s.icon, kind: s.name }))),
    ...portHits(app, listeners).map((hit) => ({ ...hit, icon: "services" as const, kind: "Occupied Ports" })),
    ...[...SECTIONS, { id: "settings", name: "Settings", icon: "settings" as const }].map((s): Result =>
      ({ key: `page ${s.id}`, name: s.name, detail: "", icon: s.icon, kind: "Page", open: go(s.id) })),
  ];
  const ranked = all.flatMap((hit) => {
    const place = rank(hit, query);
    return place === null ? [] : [{ hit, place }];
  });
  // The sort keeps the order of the sections among equals.
  const results = ranked.sort((a, b) => a.place - b.place).slice(0, SHOWN).map((r) => r.hit);
  const chosen = Math.min(active, results.length - 1);
  const option = (index: number) => `${id}-${index}`;

  // In braces, because newer browsers return a promise here, which an effect must not.
  useEffect(() => {
    document.getElementById(option(chosen))?.scrollIntoView?.({ block: "nearest" });
  }, [chosen]);

  const onKeyDown = (event: KeyboardEvent) => {
    // Enter can also belong to an input method that is composing a word.
    if (event.nativeEvent.isComposing || results.length === 0) return;
    if (event.key === "ArrowDown") setActive((chosen + 1) % results.length);
    else if (event.key === "ArrowUp") setActive((chosen + results.length - 1) % results.length);
    else if (event.key === "Enter") results[chosen]!.open();
    else return;
    event.preventDefault();
  };

  return (
    <Dialog labelledBy={`${id}-title`} onClose={app.close} closeOnOutsideClick>
      <h2 id={`${id}-title`} className="visually-hidden">Search UOP</h2>
      <div className="finder">
        <div className="finder-field">
          <Icon name="search" />
          <input data-initial-focus type="text" role="combobox" aria-label="Search UOP" aria-expanded="true" aria-controls={`${id}-list`}
            aria-activedescendant={results.length > 0 ? option(chosen) : undefined} aria-autocomplete="list" autoComplete="off" spellCheck={false}
            placeholder="Project, model, service, port" value={query} onKeyDown={onKeyDown}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }} />
        </div>
        <ul id={`${id}-list`} role="listbox" aria-label="Results">
          {results.map(({ key, name, detail, icon, kind, open }, index) => (
            <li key={key} id={option(index)} role="option" aria-selected={index === chosen} onClick={open} onMouseMove={() => setActive(index)}>
              <Icon name={icon} />
              <span>
                <strong className="truncate">{name}</strong>
                {detail && <span className="mono truncate">{detail}</span>}
              </span>
              <span className="muted">{kind}</span>
            </li>
          ))}
        </ul>
        {results.length === 0 && <p className="muted" role="status">Nothing matches “{query.trim()}”.</p>}
      </div>
    </Dialog>
  );
}
