import type { Variable } from "../../api";

/** Reads one `NAME=value` per line, as in a .env file. Comments and empty lines are skipped. */
export function parseEnv(text: string): Variable[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return [];
    const at = trimmed.indexOf("=");
    if (at < 1) throw new Error(`“${trimmed}” is not a variable. Write it as NAME=value.`);
    const value = trimmed.slice(at + 1).trim();
    const quoted = /^(["'])(.*)\1$/.exec(value);
    return [{ name: trimmed.slice(0, at).trim(), value: quoted ? quoted[2]! : value }];
  });
}

/** The reverse of `parseEnv`. Quotes keep what the reading would strip. */
export function formatEnv(env: Variable[]): string {
  return env.map(({ name, value }) => `${name}=${/^\s|\s$|^["']/.test(value) ? `"${value}"` : value}`).join("\n");
}
