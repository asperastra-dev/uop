import { totalSize, type DiskEntry } from "../disk";
import { count, formatSize } from "../format";
import { DRAWINGS } from "../themes/drawings";
import { useTheme } from "../themes/themes";
import type { Measurements } from "../useMeasurements";

/** Entries of one kind that were found on disk, largest first. */
export interface DiskGroup {
  kind: DiskEntry["kind"];
  own: DiskEntry[];
  size: number;
}

export interface DiskReading {
  groups: DiskGroup[];
  size: number;
  /** The size as text, marked when some files could not be read. */
  total: string;
  note: string;
}

/** The total of all entries, drawn the way the current design does it. */
export function DiskSummary({ entries, measurements }: { entries: DiskEntry[]; measurements: Measurements }) {
  const { Disk } = DRAWINGS[useTheme()];
  return <Disk {...readDisk(entries, measurements)} />;
}

function readDisk(entries: DiskEntry[], measurements: Measurements): DiskReading {
  const present = entries.filter(({ m }) => m && m.status !== "missing");
  const missing = entries.filter(({ m }) => m?.status === "missing").length;
  const incomplete = present.some(({ m }) => m!.status === "incomplete");
  const groups = (["project", "model"] as const).map((kind) => {
    const own = present.filter((e) => e.kind === kind).sort((a, b) => b.m!.sizeBytes - a.m!.sizeBytes);
    return { kind, own, size: totalSize(own) };
  }).filter(({ own }) => own.length > 0);
  const size = totalSize(present);
  const across = groups.map(({ kind, own }) => count(own.length, kind)).join(" and ") || "no folders";
  return {
    groups,
    size,
    total: `${incomplete ? "≥ " : ""}${formatSize(size)}`,
    note: entries.some((e) => measurements.isPending(e.kind, e.id))
      ? `Measuring, ${entries.filter(({ m }) => m).length} of ${entries.length} done`
      : `measured across ${across}${missing ? `, ${missing} not found` : ""}`,
  };
}
