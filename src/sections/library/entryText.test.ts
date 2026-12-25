import { expect, test } from "vitest";
import { readEntry, startText } from "./entryText";

test.each([
  ["https://a.dev/x", "", "https://a.dev/x"],
  ["Watch https://a.dev/x tonight", "Watch tonight", "https://a.dev/x"],
  ["youtube.com/watch?v=1", "", "youtube.com/watch?v=1"],
  ["www.a.dev", "", "www.a.dev"],
  ["Learn Node.js, see notes.txt or v1.2", "Learn Node.js, see notes.txt or v1.2", null],
  ["Try and/or drop it", "Try and/or drop it", null],
])("%s is read as a title and a link", (text, title, link) => {
  expect(readEntry(text)).toMatchObject({ title, link });
});

test("a start is told by its day", () => {
  const now = new Date(2026, 11, 24, 9);
  expect(startText("2026-12-24 18:00:00", now)).toBe("Today, 18:00");
  expect(startText("2026-12-25 08:30:00", now)).toBe("Fri 25 Dec, 08:30");
  expect(startText("soon", now)).toBe("soon");
});
