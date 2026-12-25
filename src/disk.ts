import type { Measurement, Model, Project } from "./api";
import type { Kind, Measurements } from "./useMeasurements";

export interface DiskEntry {
  kind: Kind;
  id: string;
  name: string;
  path: string;
  m: Measurement | undefined;
}

export function diskEntries(projects: Project[], models: Model[], measurements: Measurements): DiskEntry[] {
  const of = (kind: Kind) => ({ id, name, path }: Project | Model): DiskEntry =>
    ({ kind, id, name, path, m: measurements.of(kind, id) });
  return [...projects.map(of("project")), ...models.map(of("model"))];
}

export const totalSize = (entries: DiskEntry[]) => entries.reduce((sum, { m }) => sum + (m?.sizeBytes ?? 0), 0);
