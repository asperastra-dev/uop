import { useId, useState, type ReactNode } from "react";
import { useAttempt } from "../useAttempt";
import { Dialog } from "./Dialog";

interface Props {
  title: string;
  cover?: ReactNode;
  children: ReactNode;
  error?: string | null;
  /** The main buttons. */
  actions: ReactNode;
  removeQuestion: string;
  /** A choice to make together with removing. */
  removeOption?: ReactNode;
  onRemove: () => Promise<void>;
  onEdit: () => void;
  onClose: () => void;
}

/** An entry with all it holds, and a remove button that asks first. */
export function DetailsDialog(props: Props) {
  const { title, cover, children, actions, removeQuestion, removeOption, onRemove, onEdit, onClose } = props;
  const titleId = useId();
  const [confirming, setConfirming] = useState(false);
  const { error, attempt } = useAttempt();
  const shown = error ?? props.error;
  return (
    <Dialog labelledBy={titleId} onClose={onClose} closeOnOutsideClick>
      {cover && <div className="dialog-cover">{cover}</div>}
      <div className="dialog-body">
        <h2 id={titleId}>{title}</h2>
        {children}
        {shown && <p className="error" role="alert">{shown}</p>}
        {confirming ? (
          <>
            <p>{removeQuestion}</p>
            {removeOption}
            <div className="dialog-foot">
              <button type="button" className="button" autoFocus onClick={() => setConfirming(false)}>Keep</button>
              <button type="button" className="button danger" onClick={() => void attempt(onRemove)}>Remove from UOP</button>
            </div>
          </>
        ) : (
          <div className="dialog-foot">
            <button type="button" className="button danger start" onClick={() => setConfirming(true)}>Remove</button>
            <button type="button" className="button" data-initial-focus onClick={onClose}>Close</button>
            <button type="button" className="button" onClick={onEdit}>Edit</button>
            {actions}
          </div>
        )}
      </div>
    </Dialog>
  );
}
