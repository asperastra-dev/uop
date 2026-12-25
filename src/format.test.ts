import { expect, test } from "vitest";
import { folderName, formatDate, formatSize, initials, shortPath } from "./format";

test("sizes keep at most three digits", () => {
  expect([0, 999, 1000, 1536, 10 * 1024, 1023 * 1024 ** 2, 1.2 * 1024 ** 3].map(formatSize)).toEqual([
    "0 B", "999 B", "1.0 KB", "1.5 KB", "10 KB", "1.0 GB", "1.2 GB",
  ]);
});

test("dates are relative for two days", () => {
  const now = new Date(2026, 11, 23, 0, 30);
  expect(formatDate(new Date(2026, 11, 23, 0, 5).getTime(), now)).toBe("Today, 00:05");
  expect(formatDate(new Date(2026, 11, 22, 23, 59).getTime(), now)).toBe("Yesterday");
  expect(formatDate(new Date(2026, 11, 2).getTime(), now)).toBe("2 Dec");
  expect(formatDate(new Date(2025, 0, 5).getTime(), now)).toBe("5 Jan 2025");
});

test("folder names come from both kinds of path", () => {
  expect(folderName("C:\\Dev\\Môj projekt\\")).toBe("Môj projekt");
  expect(folderName("/home/me/demo")).toBe("demo");
});

test("a short path keeps the end, which differs", () => {
  expect(shortPath("C:\\Users\\Me\\Documents\\GitHub\\api")).toBe("…\\GitHub\\api");
  expect(shortPath("/home/me/dev/web")).toBe("…/dev/web");
  expect(shortPath("C:\\Dev\\api")).toBe("C:\\Dev\\api");
});

test("initials come from the first two words", () => {
  expect(["Chess Graph AI Lab", "uop", "Eat & Meet", "RIS-AssetData", "úloha", "–"].map(initials))
    .toEqual(["CG", "U", "EM", "RA", "Ú", ""]);
});
