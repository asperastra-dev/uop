import type { Section } from "../../appState";
import { DiskSummary } from "../../components/DiskSummary";
import { DiskPage } from "./DiskPage";

export const disk: Section = {
  id: "disk",
  name: "Disk Usage",
  icon: "disk",
  Page: DiskPage,
  homeOrder: 1,
  tile: ({ entries, measurements }) => (entries.length > 0
    ? { note: "", body: <DiskSummary entries={entries} measurements={measurements} />, wide: true }
    : null),
};
