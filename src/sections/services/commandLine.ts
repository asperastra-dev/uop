/** Splits arguments the way people write them. Quotes group words, and a
 * backslash is an ordinary character, because Windows paths are full of them. */
export function splitArgs(text: string): string[] {
  const args: string[] = [];
  let current: string | null = null;
  let quote: string | null = null;
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      current ??= "";
    } else if (/\s/.test(char)) {
      if (current !== null) args.push(current);
      current = null;
    } else {
      current = (current ?? "") + char;
    }
  }
  if (quote) throw new Error(`The arguments have a ${quote} without a matching one.`);
  if (current !== null) args.push(current);
  return args;
}

/** The reverse of `splitArgs`. */
export function joinArgs(args: string[]): string {
  return args.map(quoteArg).join(" ");
}

function quoteArg(arg: string): string {
  if (arg !== "" && !/[\s"']/.test(arg)) return arg;
  // Each run without a double quote goes in double quotes, the rest in single ones.
  return (arg.match(/"+|[^"]+/g) ?? [""]).map((part) => (part.startsWith('"') ? `'${part}'` : `"${part}"`)).join("");
}
