import { useId, useState, type ReactNode } from "react";
import { api, pickExport, type Imported, type ImportPreview, type ImportSource, type Service, type Settings } from "../api";
import { useApp } from "../appState";
import { Dialog } from "../components/Dialog";
import { count, listed } from "../format";
import { useAttempt } from "../useAttempt";
import { joinArgs } from "./services/commandLine";

/** Adds entries from an export or from what an AI wrote, after showing what they are. */
export function ImportDialog() {
  const { settings, changeSettings, reload, close } = useApp();
  const titleId = useId();
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<Imported | null>(null);
  const [busy, setBusy] = useState(false);
  const { error, attempt } = useAttempt();

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    await attempt(work);
    setBusy(false);
  };
  const look = async (source: ImportSource) => setPreview(await api.previewImport(source));
  const choose = () => run(async () => {
    const path = await pickExport();
    if (path) await look({ kind: "file", path });
  });
  const add = () => run(async () => {
    try {
      setDone(await api.importData(preview!.number));
    } finally {
      // Also after a failure, because a part may have been added before it.
      reload();
    }
  });

  const entries = preview ? preview.projects.length + preview.models.length + preview.services.length + preview.library.length : 0;
  // Settings are the one thing that an import could change, so it only offers them.
  const offered = done?.settings && different(settings, done.settings) ? done.settings : null;

  return (
    <Dialog labelledBy={titleId} onClose={close}>
      <div className="dialog-body">
        <h2 id={titleId}>{done ? "Import finished" : preview ? "Check what will be added" : "Import"}</h2>
        {!preview && (
          <>
            <p className="muted">Choose a file from Export or from an AI, or paste the answer of an AI. You see everything before it is added.</p>
            <div className="row">
              <button type="button" className="button" data-initial-focus disabled={busy} onClick={() => void choose()}>Choose file</button>
            </div>
            <div className="field">
              <label htmlFor="import-text">Or paste the text</label>
              <textarea id="import-text" className="input mono import-text" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} />
            </div>
          </>
        )}
        {preview && !done && <Preview preview={preview} />}
        {done && (
          <div role="status" className="import-result">
            <p>
              {listed(done.added) ? `Added ${listed(done.added)}.` : "Nothing new was added."}
              {done.skipped > 0 && ` ${skippedText(done.skipped)}`}
            </p>
            {done.needsValues.length > 0 && (
              <>
                <p>Edit these services to fill in their variables:</p>
                <ul>{done.needsValues.map(({ service, variables }, i) => <li key={i}>{service}: {variables.join(", ")}</li>)}</ul>
              </>
            )}
            {offered && (
              <div className="row">
                <p className="grow">The file also has settings: the design, the sections and the order of projects.</p>
                <button type="button" className="button" onClick={() => changeSettings(offered)}>Use the settings from the file</button>
              </div>
            )}
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-foot">
          {preview && !done && <button type="button" className="button start" disabled={busy} onClick={() => setPreview(null)}>Back</button>}
          <button type="button" className="button" onClick={close}>{done ? "Close" : "Cancel"}</button>
          {!preview && (
            <button type="button" className="button primary" disabled={busy || text.trim() === ""} onClick={() => void run(() => look({ kind: "text", text }))}>Check text</button>
          )}
          {preview && !done && (
            // Without new entries it can still bring settings.
            <button type="button" className="button primary" disabled={busy || (entries === 0 && !preview.settings)} onClick={() => void add()}>
              {entries > 0 ? `Add ${count(entries, "entry", "entries")}` : "Continue"}
            </button>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function Preview({ preview }: { preview: ImportPreview }) {
  const { projects, models, services, library, skipped } = preview;
  const place = ({ name, path, found }: ImportPreview["projects"][number]) => (
    <Row name={name} detail={path} note={found ? "" : "Not found on this computer"} />
  );
  return (
    <div className="import-preview">
      <Group title="Projects">{projects.map(place)}</Group>
      <Group title="Models">{models.map(place)}</Group>
      <Group title="Services" hint="UOP starts none of them until you press Launch.">
        {services.map((s) => <Row name={s.name} detail={serviceText(s)} />)}
      </Group>
      <Group title="Library">{library.map((i) => <Row name={i.title} detail={[i.link, i.note].filter(Boolean).join("\n")} />)}</Group>
      {projects.length + models.length + services.length + library.length === 0 && <p>There is nothing new in it.</p>}
      {skipped > 0 && <p className="muted">{skippedText(skipped)}</p>}
    </div>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode[] }) {
  const id = useId();
  if (children.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <h3 id={id}>{title} <span className="mono">{children.length}</span></h3>
      {hint && <p className="note">{hint}</p>}
      <ul>{children.map((child, i) => <li key={i}>{child}</li>)}</ul>
    </section>
  );
}

function Row({ name, detail, note = "" }: { name: string; detail: string; note?: string }) {
  return (
    <>
      <strong>{name}</strong>
      {detail && <div className="path mono">{detail}</div>}
      {note && <div className="error">{note}</div>}
    </>
  );
}

/** Everything that a launch would do, because the command comes from somewhere else. */
function serviceText({ address, launch }: Service): string {
  if (!launch) return address ?? "";
  const command = joinArgs([launch.program, ...launch.args]);
  return [
    command,
    launch.stopArgs.length > 0 && `Stop: ${joinArgs([launch.program, ...launch.stopArgs])}`,
    launch.workingDirectory && `In ${launch.workingDirectory}`,
    launch.env.length > 0 && `Variables: ${launch.env.map((v) => v.name).join(", ")}`,
    address,
  ].filter(Boolean).join("\n");
}

const skippedText = (n: number) => `${count(n, "entry is", "entries are")} in UOP already and ${n === 1 ? "stays as it is" : "stay as they are"}.`;

/** Only what the interface knows, because the file can hold more. */
function different(here: Settings, there: Settings): boolean {
  return (Object.keys(here) as (keyof Settings)[])
    .some((key) => key !== "seenWelcome" && key in there && JSON.stringify(here[key]) !== JSON.stringify(there[key]));
}
