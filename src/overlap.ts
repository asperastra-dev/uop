/** A path in a form where two spellings of one place are equal. Always ends in a slash. */
export function comparablePath(path: string): string {
  const windows = /^([a-z]:|\\\\)/i.test(path);
  const slashes = windows ? path.replaceAll("\\", "/").toLowerCase() : path;
  return `${slashes.replace(/\/+$/, "")}/`;
}

/** Whether any path is the same as another or lies inside it. */
export function hasOverlap(paths: string[]): boolean {
  const normal = paths.map(comparablePath);
  return normal.some((a, i) => normal.some((b, j) => i !== j && b.startsWith(a)));
}
