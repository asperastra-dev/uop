import type { Lamp, Status } from "../status";

/** Each state has a shape of its own, so it does not depend on colour. */
export function StatusLamp({ lamp }: { lamp: Lamp }) {
  return (
    <svg className={`lamp ${lamp}`} aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      {lamp === "on" && <circle cx="6" cy="6" r="5" fill="currentColor" stroke="none" />}
      {lamp === "busy" && <><circle cx="6" cy="6" r="4" /><path d="M6 2a4 4 0 0 0 0 8z" fill="currentColor" stroke="none" /></>}
      {(lamp === "ring" || lamp === "off") && <circle cx="6" cy="6" r="4" />}
      {lamp === "failed" && <path d="M2.500 2.500l7 7M9.500 2.500l-7 7" />}
      {lamp === "unknown" && <path d="M2 6h8" />}
    </svg>
  );
}

export function StatusCell({ lamp, label, note, quotes }: Pick<Status, "lamp" | "label" | "note" | "quotes">) {
  return (
    <div className="status">
      <StatusLamp lamp={lamp} />
      <div>
        <strong>{label}</strong>
        {note && <div className={quotes ? "note quote mono" : "note"} title={quotes ? note : undefined}>{note}</div>}
      </div>
    </div>
  );
}
