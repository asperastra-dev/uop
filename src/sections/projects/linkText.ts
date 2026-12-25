import type { ProjectLink } from "../../api";
import { shortLink } from "../../format";

/** Reads one link per line, with an optional name before it. */
export function parseLinks(text: string): ProjectLink[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const words = line.trim().split(/\s+/);
    const url = words.pop();
    if (!url) return [];
    if (!/[.:]/.test(url)) throw new Error(`“${line.trim()}” has no link. Write it as Docs https://example.com.`);
    return [{ name: words.join(" ") || shortLink(url), url }];
  });
}

/** The reverse of `parseLinks`. */
export function formatLinks(links: ProjectLink[]): string {
  return links.map(({ name, url }) => (name === shortLink(url) ? url : `${name} ${url}`)).join("\n");
}

export const parseCommands = (text: string) => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
