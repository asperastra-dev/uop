import type { Measurement } from "../api";
import { formatDate, formatSize } from "../format";

export function sizeText(m: Measurement | undefined): string {
  if (!m) return "Measuring";
  if (m.status === "missing") return "Not found";
  // The unread part can only add to the size.
  return m.status === "incomplete" ? `≥ ${formatSize(m.sizeBytes)}` : formatSize(m.sizeBytes);
}

export function modifiedText(m: Measurement | undefined): string {
  if (!m) return "Measuring";
  if (m.status === "missing") return "Folder not found";
  return m.modifiedAt === null ? "Date unknown" : formatDate(m.modifiedAt);
}

export function Meter({ value, max }: { value: number; max: number }) {
  return (
    <div className="meter" aria-hidden="true">
      {value > 0 && <div style={{ width: `${(value / max) * 100}%` }} />}
    </div>
  );
}
