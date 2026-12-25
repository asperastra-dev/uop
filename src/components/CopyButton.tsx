import { useEffect, useState } from "react";

const SHOWN_MS = 1500;

interface Props {
  text: string;
  /** What is copied, for people who do not see what is next to the button. */
  label: string;
  primary?: boolean;
  /** Whether the label is on the button too. */
  long?: boolean;
  attempt: (work: () => Promise<unknown>) => Promise<void>;
}

export function CopyButton({ text, label, primary = false, long = false, attempt }: Props) {
  const [copies, setCopies] = useState(0);
  useEffect(() => {
    if (copies === 0) return;
    const timer = setTimeout(() => setCopies(0), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [copies]);
  const copy = () => attempt(async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      throw new Error("The system did not let UOP use the clipboard.");
    }
    setCopies((n) => n + 1);
  });
  return (
    <button type="button" className={`button copy ${long ? "long" : ""} ${primary ? "primary" : ""}`} aria-label={copies > 0 ? "Copied" : `Copy ${label}`}
      onClick={() => void copy()}>{copies > 0 ? "Copied" : long ? `Copy ${label}` : "Copy"}</button>
  );
}
