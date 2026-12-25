import { useState } from "react";
import { AI_GUIDE } from "../aiGuide";
import { api, pickExportTarget, type Exported } from "../api";
import { useApp } from "../appState";
import { CopyButton } from "../components/CopyButton";
import { listed } from "../format";
import { useAttempt } from "../useAttempt";
import { ImportDialog } from "./ImportDialog";

export function DataPanel({ dataFolder }: { dataFolder: string }) {
  const { show } = useApp();
  const { error, attempt } = useAttempt();
  const [done, setDone] = useState<({ path: string } & Exported) | null>(null);
  const [busy, setBusy] = useState(false);

  const exportData = async () => {
    setBusy(true);
    setDone(null);
    await attempt(async () => {
      const path = await pickExportTarget(`uop-${localDay()}.json`);
      if (path) setDone({ path, ...(await api.exportData(path)) });
    });
    setBusy(false);
  };

  return (
    <section className="panel">
      <h2>Data</h2>
      <div className="row">
        <span className="mono grow truncate" title={dataFolder}>{dataFolder}</span>
        <button type="button" className="button" onClick={() => void attempt(api.openDataFolder)}>Open Data Folder</button>
      </div>
      <div className="row">
        <p className="muted grow">
          Export your projects with their pictures, models, services, library and settings to one file. Values of environment variables are left out.
          Import only adds what is missing here.
        </p>
        <button type="button" className="button" disabled={busy} onClick={() => void exportData()}>Export</button>
        <button type="button" className="button" onClick={() => show(<ImportDialog />)}>Import</button>
      </div>
      <div role="status" className="transfer-status">
        {done && (
          <>
            <p>Exported {listed(done.counts) || "an empty list"}, with your settings, to <span className="mono">{done.path}</span></p>
            {done.withoutCover.length > 0 && <p>The pictures of these projects could not be read and are not in the file: {done.withoutCover.join(", ")}</p>}
          </>
        )}
      </div>
      <div className="row">
        <p className="muted grow">
          An AI can fill in UOP for you. Give it this guide, say what to add, and import what it writes.
        </p>
        <CopyButton text={AI_GUIDE} label="guide for an AI" long attempt={attempt} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function localDay(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
