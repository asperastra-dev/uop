import { useEffect, useId, useState, type ReactNode } from "react";
import { useApp } from "../appState";
import { Dialog } from "../components/Dialog";
import { useAttempt } from "../useAttempt";

type Licenses = typeof import("virtual:licenses").default;

/** The license of UOP and those of the libraries and fonts in it. */
export function LicensesDialog() {
  const { close } = useApp();
  const titleId = useId();
  const [licenses, setLicenses] = useState<Licenses | null>(null);
  const { error, attempt } = useAttempt();
  useEffect(() => {
    // On its own, because it is longer than the rest of the interface.
    void attempt(async () => setLicenses((await import("virtual:licenses")).default));
  }, [attempt]);

  return (
    <Dialog labelledBy={titleId} onClose={close} closeOnOutsideClick>
      <div className="dialog-body">
        <h2 id={titleId}>Licenses</h2>
        {error && <p className="error" role="alert">{error}</p>}
        {licenses && (
          <div className="licenses" tabIndex={0} role="region" aria-labelledby={titleId}>
            <Entry name="UOP" license="PolyForm Noncommercial, with more allowed">{() => <pre>{licenses.own}</pre>}</Entry>
            <h3>{licenses.libraries.length} libraries and fonts in UOP</h3>
            {licenses.libraries.map(({ name, version, license, page, texts }) => (
              <Entry key={`${name} ${version}`} name={name} version={version} license={license}>
                {() => (
                  <>
                    <p className="mono">{page}</p>
                    {texts.map((text) => <pre key={text}>{licenses.texts[text]}</pre>)}
                  </>
                )}
              </Entry>
            ))}
          </div>
        )}
        <div className="dialog-foot">
          <button type="button" className="button" data-initial-focus onClick={close}>Close</button>
        </div>
      </div>
    </Dialog>
  );
}

/** Its text is only there while it is open. All of them at once would be hundreds of pages. */
function Entry({ name, version, license, children }: { name: string; version?: string; license: string; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><strong>{name}</strong> {version && <span className="mono">{version}</span>} <span className="muted">{license}</span></summary>
      {open && children()}
    </details>
  );
}
