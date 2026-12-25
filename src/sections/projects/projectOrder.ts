import type { Project } from "../../api";
import type { Measurements } from "../../useMeasurements";

/** The ids are saved in the settings, so they must never change. */
export const ORDERS = [
  { id: "own", name: "My order" },
  { id: "recent", name: "Recently modified" },
  { id: "size", name: "Largest first" },
  { id: "name", name: "Name" },
] as const;

export type ProjectOrder = (typeof ORDERS)[number]["id"];

/** An order from a newer build shows as the own one. */
export const knownOrder = (id: string): ProjectOrder => ORDERS.find((o) => o.id === id)?.id ?? "own";

export function inOrder(order: ProjectOrder, projects: Project[], measurements: Measurements): Project[] {
  if (order === "own") return projects;
  if (order === "name") return [...projects].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  // One that is not measured yet, or has no date, comes last.
  const value = ({ id }: Project) => {
    const m = measurements.of("project", id);
    return (order === "size" ? m?.sizeBytes : m?.modifiedAt) ?? 0;
  };
  return [...projects].sort((a, b) => value(b) - value(a));
}
