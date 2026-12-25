import { readFileSync } from "node:fs";

/** What CHANGELOG.md says about a version, without its heading. Empty when there is nothing. */
export function notesFor(version) {
  const text = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const part = text.split(/^## /m).find((p) => p.split("\n", 1)[0].trim() === version);
  return part ? part.slice(part.indexOf("\n")).trim() : "";
}
