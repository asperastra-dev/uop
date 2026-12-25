import { AI_GUIDE } from "../aiGuide";
import { useApp } from "../appState";
import { CopyButton } from "../components/CopyButton";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { useAttempt } from "../useAttempt";
import { ImportDialog } from "./ImportDialog";
import { SECTIONS } from "./registry";

const ON_HOME = [...SECTIONS].sort((a, b) => a.homeOrder - b.homeOrder);
const STARTS = SECTIONS.flatMap(({ start }) => start ?? []);

export function HomePage({ hidden }: { hidden: string[] }) {
  const app = useApp();
  const { error, attempt } = useAttempt();
  const started = STARTS.some((s) => s.hasEntries(app));
  // Empty sections stay away from Home, so it only shows what there is to see.
  const tiles = ON_HOME.flatMap((section) => {
    const tile = hidden.includes(section.id) ? null : section.tile?.(app);
    return tile ? [{ ...section, tile }] : [];
  });

  return (
    <div className="page">
      <h1 className="visually-hidden">Home</h1>
      {app.projects.items && !started && (
        <div className="panel empty">
          <h2>Start with what you have</h2>
          <p>UOP keeps your projects, models and services in one place and shows what is running.</p>
          <div className="actions">
            {STARTS.map(({ label, dialog }, i) => (
              <button type="button" className={`button ${i === 0 ? "primary" : ""}`} key={label} onClick={() => app.show(dialog())}>{label}</button>
            ))}
          </div>
          <p>Or let an AI fill it in. Copy the guide for it, and import what it writes.</p>
          <div className="actions">
            <CopyButton text={AI_GUIDE} label="guide for an AI" long attempt={attempt} />
            <button type="button" className="button" onClick={() => app.show(<ImportDialog />)}>Import</button>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
      <div className="tiles">
        {tiles.map(({ id, name, tile }) => (
          <section className={`panel ${tile.wide ? "full" : ""}`} aria-labelledby={`home-${id}`} key={id}>
            <div className="panel-head">
              <h2 id={`home-${id}`}><button type="button" className="tile-link" onClick={() => app.navigate(id)}>{name}</button></h2>
              <span className="note">{tile.note}</span>
            </div>
            <ErrorBoundary what="This tile">{tile.body}</ErrorBoundary>
          </section>
        ))}
      </div>
      {started && tiles.length === 0 && (
        <div className="panel empty">
          <h2>Nothing to show on Home</h2>
          <p>The sections with entries are hidden here.</p>
          <button type="button" className="button" onClick={() => app.navigate("settings")}>Choose sections</button>
        </div>
      )}
    </div>
  );
}
