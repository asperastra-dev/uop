import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";

interface Props {
  labelledBy: string;
  onClose: () => void;
  /** A click next to the dialog closes it. Not for forms, where it would lose what was typed. */
  closeOnOutsideClick?: boolean;
  children: ReactNode;
}

/** A modal. The native element keeps focus inside, closes on Escape and restores focus. */
export function Dialog({ labelledBy, onClose, closeOnOutsideClick = false, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // Without this the first control gets focus, whatever it does. A long card stays at its top.
    dialog?.querySelector<HTMLElement>("[data-initial-focus]")?.focus({ preventScroll: true });
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Both ends of the click count, so selecting text past the edge closes nothing.
      onMouseDown={(event) => void (pressedOutside.current = isOutside(event))}
      onClick={(event) => {
        if (closeOnOutsideClick && pressedOutside.current && isOutside(event)) onClose();
      }}
    >
      {children}
    </dialog>
  );
}

/** The dimmed area around a dialog belongs to its element, so only the position tells them apart. */
function isOutside({ target, currentTarget, clientX, clientY }: MouseEvent<HTMLDialogElement>): boolean {
  if (target !== currentTarget) return false;
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect();
  return clientX < left || clientX > right || clientY < top || clientY > bottom;
}
