import type { Item, ItemInput } from "../../api";
import { shortLink } from "../../format";

/** Longer first lines are cut in a title. */
const MAX_TITLE = 255;

const LINK = /^https?:\/\/\S+$/i;
/** Like `example.com/a`, but not `notes.txt`, `v1.2` or `Node.js`. */
const BARE_LINK = /^(www\.\S+\.\S+|[\w-]+(\.[\w-]+)*\.[a-z]{2,}\/\S*)$/i;

/** Reads what was typed or pasted: a link, a text, or a text with a link in it. */
export function readEntry(text: string): ItemInput {
  const words = text.trim().split(/\s+/);
  const link = words.find((w) => LINK.test(w)) ?? words.find((w) => BARE_LINK.test(w)) ?? null;
  return { kind: "toDo", title: words.filter((w) => w !== link).join(" "), link, note: "", minutes: null, projectId: null };
}

/** The note without a first line that says the same as the title. */
export function noteBody({ title, note }: Item): string {
  const [first = "", ...rest] = note.split("\n");
  return first.split(/\s+/).join(" ").trim() === title ? rest.join("\n").trim() : note;
}

/** The title someone gave a note. Empty when UOP took it from the link or the first line. */
export function ownTitle({ title, link, note }: Item): string {
  const taken = link ? shortLink(link) : note.trim().split("\n", 1).join().slice(0, MAX_TITLE);
  return title.trim() === taken.trim() ? "" : title;
}

/** Whether UOP can open it. The Rust side has the same rule. */
export function isLink(text: string): boolean {
  try {
    const url = new URL(text.includes("://") ? text : `https://${text}`);
    return /^https?:$/.test(url.protocol) && url.hostname !== "";
  } catch {
    return false;
  }
}

export const copyText = ({ title, link, note }: Pick<Item, "title" | "link" | "note">) => note || link || title;

/** What LLM Scheduler gets to read next to the title. */
export function describe(item: Item, projectName?: string): string {
  return [item.link, item.note, projectName && `Project: ${projectName}`].filter(Boolean).join("\n");
}

/** `2026-12-25 18:00:00`, which is local time, as `Fri 25 Dec, 18:00`. */
export function startText(startsAt: string, now = new Date()): string {
  const date = new Date(startsAt.replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return startsAt;
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === now.toDateString()) return `Today, ${time}`;
  const year = date.getFullYear() === now.getFullYear() ? undefined : "numeric" as const;
  const day = date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year });
  return `${day.replace(",", "")}, ${time}`;
}
