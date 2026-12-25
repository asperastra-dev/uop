import { useCallback, useRef, useState } from "react";
import { api, type Measurement } from "./api";

export type Kind = "project" | "model";

export interface Target {
  kind: Kind;
  id: string;
}

const key = ({ kind, id }: Target) => `${kind}:${id}`;
const measureOne = { project: api.measureProject, model: api.measureModel };

/** Sizes and dates of projects and models, measured in the background. */
export function useMeasurements() {
  const [results, setResults] = useState<Record<string, Measurement | undefined>>({});
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [measuredAt, setMeasuredAt] = useState<number | null>(null);
  const queue = useRef<Target[]>([]);
  const running = useRef(false);

  // One path at a time: parallel scans of one disk only slow each other down.
  const measure = useCallback(async (targets: Target[]) => {
    const waiting = new Set(queue.current.map(key));
    queue.current.push(...targets.filter((t) => !waiting.has(key(t))));
    const publish = () => setPending(new Set(queue.current.map(key)));
    publish();
    if (running.current) return;
    running.current = true;
    while (queue.current.length > 0) {
      const target = queue.current[0]!;
      try {
        const result = await measureOne[target.kind](target.id);
        setResults((all) => ({ ...all, [key(target)]: result }));
        setMeasuredAt(Date.now());
      } catch {
        // The entry was removed while it waited.
      }
      queue.current.shift();
      publish();
    }
    running.current = false;
  }, []);

  const forget = useCallback((target: Target) => setResults((all) => ({ ...all, [key(target)]: undefined })), []);

  return {
    /** `undefined` while the first measurement is still running. */
    of: (kind: Kind, id: string) => results[key({ kind, id })],
    isPending: (kind: Kind, id: string) => pending.has(key({ kind, id })),
    busy: pending.size > 0,
    /** When the latest measurement ended. */
    measuredAt,
    measure,
    forget,
  };
}

export type Measurements = ReturnType<typeof useMeasurements>;
