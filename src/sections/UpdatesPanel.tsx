import type { Settings, UpdateStatus } from "../api";
import { useApp } from "../appState";
import { formatDate } from "../format";
import { UpdateDialog } from "./UpdateDialog";

interface Props {
  settings: Settings;
  onChange: (change: Partial<Settings>) => void;
}

export function UpdatesPanel({ settings, onChange }: Props) {
  const { show, updates: { status, checking, check } } = useApp();
  if (!status) return null;
  const { version, isSetUp, found, problem } = status;
  return (
    <section className="panel">
      <h2>Updates</h2>
      <div className="row">
        <p className="grow" role="status">
          UOP <span className="mono">{version}</span>. <span className="muted">{checking ? "Looking for a newer version…" : stateText(status)}</span>
        </p>
        {isSetUp && <button type="button" className="button" disabled={checking} onClick={() => void check()}>Check now</button>}
        {found && <button type="button" className="button primary" onClick={() => show(<UpdateDialog />)}>See the update</button>}
      </div>
      {problem && !checking && <p className="muted">{problem} Everything on this computer works without it.{settings.checkUpdates && " UOP tries again by itself."}</p>}
      {isSetUp && (
        <label className="check">
          <input type="checkbox" checked={settings.checkUpdates}
            onChange={(e) => {
              onChange({ checkUpdates: e.target.checked });
              if (e.target.checked) void check();
            }} />
          Look for new versions automatically and tell me about them
        </label>
      )}
    </section>
  );
}

function stateText({ isSetUp, found, checkedAt, problem }: UpdateStatus): string {
  if (!isSetUp) return "This build does not look for updates.";
  if (found) return `Version ${found.version} is available.`;
  if (checkedAt) return `This was the latest version when UOP last looked: ${formatDate(checkedAt)}.`;
  return problem ? "The last check did not work." : "Not checked since UOP was opened.";
}
