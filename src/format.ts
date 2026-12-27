import type { Counts } from "./api";

const UNITS = ["B", "KB", "MB", "GB", "TB"];

export function formatSize(bytes: number): string {
  let value = bytes;
  let unit = 0;
  // 999.5 would round up to a four-digit number, so it moves on to the next unit.
  while (value >= 999.5 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit > 0 && value < 9.95 ? 1 : 0;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
}

export function formatDate(ms: number, now = new Date()): string {
  const date = new Date(ms);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // Rounded, because a day with a clock change is not 24 hours long.
  const days = Math.round((midnight(now) - midnight(date)) / 86_400_000);
  if (days === 0) {
    return `Today, ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
  }
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

/** The two largest units, such as "2 h 5 min". Empty for less than a minute. */
export function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const parts = [[Math.floor(minutes / 1440), "d"], [Math.floor(minutes / 60) % 24, "h"], [minutes % 60, "min"]] as const;
  const first = parts.findIndex(([n]) => n > 0);
  return first < 0 ? "" : parts.slice(first, first + 2).filter(([n]) => n > 0).map(([n, unit]) => `${n} ${unit}`).join(" ");
}

export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Such as "2 projects and 1 model". Empty when there is nothing. */
export function listed({ projects, models, services, library }: Counts): string {
  const parts = [[projects, "project"], [models, "model"], [services, "service"], [library, "library entry", "library entries"]] as const;
  return new Intl.ListFormat("en-GB").format(parts.filter(([n]) => n > 0).map(([n, one, many]) => count(n, one, many)));
}

/** The last folder of a Windows or Unix path. */
export function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? "";
}

/** The end of a long path, which is what tells entries apart. */
export function shortPath(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  const separator = path.includes("\\") ? "\\" : "/";
  return parts.length > 3 ? ["…", ...parts.slice(-2)].join(separator) : path;
}

/** The first letters of the first two words. */
export function initials(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.slice(0, 2).map((word) => [...word][0]!.toUpperCase()).join("");
}

/** `http://localhost:3000/` as `localhost:3000`. Secure addresses keep their scheme. */
export function shortAddress(address: string): string {
  return address.replace(/^http:\/\//, "").replace(/\/$/, "");
}

/** A web link without what every link has. */
export const shortLink = (link: string) => link.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

/** Removes the colour codes that programs print for terminals. */
export function stripAnsi(text: string): string {
  return text.replace(/\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\))/g, "").replace(/\r\n?/g, "\n");
}
