import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useAttempt } from "../useAttempt";
import { Dialog } from "./Dialog";

interface Props {
  title: string;
  submitLabel: string;
  /** Closes the dialog when it succeeds. A failure stays open with its reason.
      `isClosed` tells longer work that the dialog was cancelled meanwhile. */
  onSubmit: (isClosed: () => boolean) => Promise<unknown>;
  onClose: () => void;
  /** There is nothing to submit yet. */
  disabled?: boolean;
  /** A failure outside saving, such as a file picker that did not open. */
  error?: string | null;
  children: ReactNode;
}

export function FormDialog({ title, submitLabel, onSubmit, onClose, disabled = false, error: outerError, children }: Props) {
  const titleId = useId();
  const [saving, setSaving] = useState(false);
  const { error, attempt } = useAttempt();
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => void (closed.current = true);
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    await attempt(async () => {
      await onSubmit(() => closed.current);
      // After Cancel another dialog may be open by now, which must stay.
      if (!closed.current) onClose();
    });
    setSaving(false);
  };
  const shown = error ?? outerError;
  return (
    <Dialog labelledBy={titleId} onClose={onClose}>
      <form className="dialog-body" onSubmit={submit}>
        <h2 id={titleId}>{title}</h2>
        {children}
        {shown && <p className="error" role="alert">{shown}</p>}
        <div className="dialog-foot">
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="button primary" disabled={saving || disabled}>{submitLabel}</button>
        </div>
      </form>
    </Dialog>
  );
}
