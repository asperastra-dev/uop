import { useEffect, useState } from "react";
import { api, type Autostart, type Settings } from "../api";
import { useApp } from "../appState";
import { useAttempt } from "../useAttempt";
import { Welcome } from "./Welcome";

interface Props {
  settings: Settings;
  onChange: (change: Partial<Settings>) => void;
}

export function StartupPanel({ settings, onChange }: Props) {
  const { show } = useApp();
  const [state, setState] = useState<Autostart | null>(null);
  const [busy, setBusy] = useState(false);
  const { error, attempt } = useAttempt();
  // From the system each time, because it can be changed there too.
  const load = async () => setState(await api.autostart());
  useEffect(() => void attempt(load), []);

  const change = async (enabled: boolean) => {
    setBusy(true);
    await attempt(async () => {
      await api.setAutostart(enabled);
      await load();
    });
    setBusy(false);
  };

  return (
    <section className="panel">
      <h2>Startup and background</h2>
      <label className="check">
        <input type="checkbox" checked={state?.enabled ?? false} disabled={busy || !state?.available}
          onChange={(e) => void change(e.target.checked)} />
        Open UOP when I sign in to this computer
      </label>
      {state?.available === false && (
        <p className="muted">
          Not in a development build. Run <span className="mono">npm run build:app</span>, open the program it makes and turn this on there.
        </p>
      )}
      <label className="check">
        <input type="checkbox" checked={settings.keepInTray} onChange={(e) => onChange({ keepInTray: e.target.checked })} />
        Keep UOP in the tray when I close its window
      </label>
      <label className="check">
        <input type="checkbox" checked={settings.notifyFailures} onChange={(e) => onChange({ notifyFailures: e.target.checked })} />
        Notify me when a service that UOP started stops unexpectedly
      </label>
      <div className="row">
        <button type="button" className="button" onClick={() => show(<Welcome />)}>Show the welcome window</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
