import { expect, test } from "vitest";
import { formatLinks, parseLinks } from "./linkText";

test("links are written one per line, with or without a name", () => {
  const links = parseLinks("Live site https://a.dev/\n\n  https://www.github.com/me/a \n");
  expect(links).toEqual([{ name: "Live site", url: "https://a.dev/" }, { name: "github.com/me/a", url: "https://www.github.com/me/a" }]);
  expect(formatLinks(links)).toBe("Live site https://a.dev/\nhttps://www.github.com/me/a");
  expect(() => parseLinks("Docs somewhere")).toThrow("has no link");
});
