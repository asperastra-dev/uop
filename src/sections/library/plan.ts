import type { Item } from "../../api";
import { startText } from "./entryText";

/** When it will be done, as far as LLM Scheduler has said. */
export function planText({ task }: Item): string {
  if (!task) return "Not scheduled";
  return task.startsAt ? startText(task.startsAt) : "Waiting for a time";
}
