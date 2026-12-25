import { useId } from "react";
import { Dialog } from "./Dialog";

interface Props {
  title: string;
  text: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({ title, text, confirmLabel, cancelLabel, onConfirm, onClose }: Props) {
  const titleId = useId();
  return (
    <Dialog labelledBy={titleId} onClose={onClose} closeOnOutsideClick>
      <div className="dialog-body">
        <h2 id={titleId}>{title}</h2>
        <p>{text}</p>
        <div className="dialog-foot">
          <button type="button" className="button" data-initial-focus onClick={onClose}>{cancelLabel}</button>
          <button type="button" className="button danger" onClick={() => {
            onClose();
            onConfirm();
          }}>{confirmLabel}</button>
        </div>
      </div>
    </Dialog>
  );
}
