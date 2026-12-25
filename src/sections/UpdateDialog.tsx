import { useEffect, useId, useState } from "react";
import { api, type UpdateProgress } from "../api";
import { useApp } from "../appState";
import { Dialog } from "../components/Dialog";
import { useAttempt } from "../useAttempt";

/** What is new in the version that was found, and the way to it. */
export function UpdateDialog() {
  const { updates: { status }, close } = useApp();
  const titleId = useId();
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const { error, attempt } = useAttempt();
  useEffect(() => {
    const unlisten = api.onUpdateProgress(setProgress);
    return () => void unlisten.then((stop) => stop());
  }, []);
  if (!status?.found) return null;
  const { version, canInstall, found } = status;

  const install = async () => {
    setProgress({ step: "downloading", percent: null });
    await attempt(api.installUpdate);
    // It did not work or was cancelled, because otherwise UOP is closed by now.
    setProgress(null);
  };
  const openPage = () => void attempt(api.openUpdatePage);
  // Closed during an update, it would surprise with a restart.
  const leave = () => {
    if (progress === null) close();
  };

  return (
    <Dialog labelledBy={titleId} onClose={leave} closeOnOutsideClick>
      <div className="dialog-body">
        <h2 id={titleId}>UOP {found.version} is available</h2>
        <p className="muted">You have {version}. Your projects, notes and settings stay as they are{canInstall && ", and services keep running"}.</p>
        {found.notes && <div className="update-notes" tabIndex={0} role="region" aria-label="What is new">{found.notes}</div>}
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
          <button type="button" className="button primary" data-initial-focus disabled={progress !== null} onClick={canInstall ? () => void install() : openPage}>
            {canInstall ? "Install and reopen" : "Open the download page"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function Progress({ progress }: { progress: UpdateProgress }) {
  const percent = progress.step === "installing" ? 100 : progress.percent;
  const text = progress.step === "installing" ? "Installing. UOP opens again in a moment." : percent === null ? "Downloading…" : `Downloading, ${percent}%`;
  return (
    <div className="update-progress">
      <div className="meter" role="progressbar" aria-label="Update" aria-valuenow={percent ?? undefined}><div style={{ width: `${percent ?? 0}%` }} /></div>
      <p className="muted">{text}</p>
    </div>
  );
}
