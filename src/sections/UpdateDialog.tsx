import { useEffect, useId, useState } from "react";
import { api, type UpdateProgress } from "../api";
import { useApp } from "../appState";
import { Dialog } from "../components/Dialog";
import { useAttempt } from "../useAttempt";

/** What is new in the version that was found, and the way to it. */
export function UpdateDialog() {
  const { updates: { status }, close } = useApp();
  const titleId = useId();
  const licenseId = useId();
  const [isReading, setReading] = useState(false);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  // The text and not only a yes, because a check can find yet another version while this is open.
  const [accepted, setAccepted] = useState<string | null>(null);
  const { error, attempt } = useAttempt();
  useEffect(() => {
    const unlisten = api.onUpdateProgress(setProgress);
    return () => void unlisten.then((stop) => stop());
  }, []);
  if (!status?.found) return null;
  const { version, canInstall, found } = status;
  const mustAccept = canInstall && found.isNewLicense;
  const isAccepted = accepted === found.license;

  const install = async () => {
    setProgress({ step: "downloading", percent: null });
    await attempt(() => api.installUpdate(mustAccept ? accepted : null));
    // It did not work or was cancelled, because otherwise UOP is closed by now.
    setProgress(null);
  };
  const openPage = () => void attempt(api.openUpdatePage);
  // Closed during an update, it would surprise with a restart.
  const leave = () => {
    if (progress === null) close();
  };

  const licenseLink = (text: string) => (
    <button type="button" className="link" aria-expanded={isReading} aria-controls={licenseId} onClick={() => setReading(!isReading)}>{text}</button>
  );

  return (
    <Dialog labelledBy={titleId} onClose={leave} closeOnOutsideClick>
      <div className="dialog-body">
        <h2 id={titleId}>UOP {found.version} is available</h2>
        <p className="muted">You have {version}. Your data stays.</p>
        {found.notes && <div className="update-notes" tabIndex={0} role="region" aria-label="What is new">{found.notes}</div>}
        {mustAccept && (
          <label className="check">
            <input type="checkbox" data-initial-focus checked={isAccepted} disabled={progress !== null} onChange={(e) => setAccepted(e.target.checked ? found.license : null)} />
            <span>I accept the new {licenseLink("license terms")}</span>
          </label>
        )}
        {!mustAccept && found.license !== null && <p>{licenseLink(found.isNewLicense ? "New license terms" : "License")}</p>}
        {isReading && <pre className="license" id={licenseId} tabIndex={0}>{found.license}</pre>}
        {!canInstall && (
          <p>This copy of UOP was not installed, so it cannot replace itself. Get the new version from its page and open that one from then on.</p>
        )}
        {progress && <Progress progress={progress} />}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-foot">
          {canInstall && error && <button type="button" className="button start" disabled={progress !== null} onClick={openPage}>Open the download page</button>}
          {progress === null
            ? <button type="button" className="button" onClick={close}>Later</button>
            : <button type="button" className="button" disabled={progress.step === "installing"} onClick={() => void attempt(api.cancelUpdate)}>Cancel</button>}
          <button type="button" className="button primary" data-initial-focus disabled={progress !== null || (mustAccept && !isAccepted)} onClick={canInstall ? () => void install() : openPage}>
            {mustAccept ? "Accept and install" : canInstall ? "Install" : "Open the download page"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function Progress({ progress }: { progress: UpdateProgress }) {
  const percent = progress.step === "installing" ? 100 : progress.percent;
  const text = progress.step === "installing" ? "Installing…" : percent === null ? "Downloading…" : `Downloading, ${percent}%`;
  return (
    <div className="update-progress">
      <div className="meter" role="progressbar" aria-label="Update" aria-valuenow={percent ?? undefined}><div style={{ width: `${percent ?? 0}%` }} /></div>
      <p className="muted">{text}</p>
    </div>
  );
}
