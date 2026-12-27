import { expect, test } from "vitest";
import { folderName, formatDate, formatDuration, formatSize, initials, shortPath } from "./format";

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

test("a duration has its two largest units", () => {
  const [minute, hour, day] = [60_000, 3_600_000, 86_400_000];
  expect([-5, 59_999, minute, 59 * minute, hour, 2 * hour + 5 * minute, day + 59 * minute, 3 * day + 4 * hour + 7 * minute].map(formatDuration)).toEqual([
    "", "", "1 min", "59 min", "1 h", "2 h 5 min", "1 d", "3 d 4 h",
  ]);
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
