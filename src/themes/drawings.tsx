import type { ComponentType, ReactNode } from "react";
import type { DiskReading } from "../components/DiskSummary";
import { formatSize } from "../format";
import type { Lamp } from "../status";
import type { ThemeId } from "./themes";

interface Drawings {
  Disk: ComponentType<DiskReading>;
  /** Next to each service on Home. The status is always written out as well. */
  Service: ComponentType<{ lamp: Lamp }>;
  /** A small sample for Settings. */
  preview: ReactNode;
}

export const DRAWINGS: Record<ThemeId, Drawings> = {
  panel: { Disk: Strip, Service: Bars, preview: <div className="dial on" /> },
  quiet: { Disk: Lines, Service: () => null, preview: <div className="meter"><div style={{ width: "70%" }} /></div> },
};

const NAMES = { project: "Projects", model: "Models" };

function Total({ total, note }: DiskReading) {
  return (
    <div className="total">
      <strong>{total}</strong>
      <span className="muted" role="status">{note}</span>
    </div>
  );
}

function Legend({ groups }: DiskReading) {
  return (
    <ul className="legend">
      {groups.map(({ kind, size }) => (
        <li key={kind}><i className={kind} aria-hidden="true" />{NAMES[kind]} <span className="mono">{formatSize(size)}</span></li>
      ))}
    </ul>
  );
}

const sizeOf = ({ m }: DiskReading["groups"][number]["own"][number]) => m?.sizeBytes ?? 0;

/** One bar for everything, cut into entries. */
function Strip(reading: DiskReading) {
  return (
    <>
      <Total {...reading} />
      <div className="strip" aria-hidden="true">
        {reading.groups.flatMap(({ kind, own }) => own.map((e) => (
          <div key={e.id} className={kind} style={{ flex: `${sizeOf(e)} 1 0` }} title={`${e.name}, ${formatSize(sizeOf(e))}`} />
        )))}
      </div>
      <Legend {...reading} />
    </>
  );
}

/** The largest entries, each with a thin line. */
function Lines(reading: DiskReading) {
  const largest = reading.groups.flatMap(({ own }) => own).sort((a, b) => sizeOf(b) - sizeOf(a)).slice(0, 5);
  return (
    <>
      <Total {...reading} />
      <ul className="size-lines">
        {largest.map((e) => (
          <li key={e.id}>
            <span className="truncate">{e.name}</span>
            <span className="mono">{formatSize(sizeOf(e))}</span>
            <div className="meter" aria-hidden="true"><div className={e.kind} style={{ width: `${(sizeOf(e) / (sizeOf(largest[0]!) || 1)) * 100}%` }} /></div>
          </li>
        ))}
      </ul>
      <Legend {...reading} />
    </>
  );
}

/** Nine bars, lit while UOP runs the service, and some of them while it starts. */
function Bars({ lamp }: { lamp: Lamp }) {
  return <span className={`dial ${lamp}`} aria-hidden="true" />;
}
