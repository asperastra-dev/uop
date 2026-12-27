import type { Launch, Service, ServiceCheck } from "./api";
import { formatDate, formatDuration } from "./format";

export type Lamp = "on" | "busy" | "ring" | "off" | "failed" | "unknown";

/** Milliseconds. After that a silent address is more likely a wrong one. */
const STARTING_LIMIT = 30 * 60_000;

export interface Status {
  lamp: Lamp;
  label: string;
  note: string;
  /** The note is what the service printed last. */
  quotes?: boolean;
  /** Running, and verified as started by UOP. */
  managed: boolean;
  /** Running or at least answering, with a way for UOP to stop it. */
  stoppable: boolean;
}

/** What the evidence supports: a verified process first, then the address, then the last launch. */
export function serviceStatus(service: Service, last: Launch | undefined, check: ServiceCheck | undefined): Status {
  const reachable = check?.reachable;
  if (last?.outcome === "running") {
    // A check from before a restart says nothing about this launch.
    const progress = check?.progress?.launchId === last.id ? check.progress : null;
    const line = progress?.lastLine;
    const ran = Date.now() - last.startedAt;
    const isStarting = service.address !== null && last.readyAt === null && reachable !== null && ran < STARTING_LIMIT;
    if (progress?.building || isStarting) {
      return {
        lamp: "busy", label: progress?.building ? "Building" : "Starting", managed: true, stoppable: true,
        note: line ?? "Nothing answers at the address yet", quotes: Boolean(line),
      };
    }
    const waiting = service.address !== null && reachable === false;
    const pid = last.process ? `PID ${last.process.pid}` : "";
    // Stays up to date, because the check of the services draws it again every few seconds.
    const time = formatDuration(ran);
    return { lamp: "on", label: time ? `Running for ${time}` : "Running", note: waiting ? `${pid}, address not answering` : pid, managed: true, stoppable: true };
  }
  const known = (lamp: Lamp, label: string, note: string): Status => ({ lamp, label, note, managed: false, stoppable: false });
  // Containers can outlive the command that started them, and its stop command still ends them.
  if (reachable) return { ...known("ring", "Reachable", "Not started by UOP"), stoppable: (service.launch?.stopArgs.length ?? 0) > 0 };
  if (last && last.outcome !== "unknown") {
    const { lamp, label, note } = launchResult(last);
    return known(lamp, lamp === "failed" ? label : "Stopped", note);
  }
  // Only a service that UOP can launch is expected on this computer.
  if (reachable === false) return known("off", service.launch ? "Not running" : "Not reachable", "Nothing answers at the address");
  return known("unknown", "Unknown", service.address ? "Could not check the address" : "Not launched from UOP yet");
}

export function launchResult(launch: Launch): { lamp: Lamp; label: string; note: string } {
  // It always follows other words, so “Today” starts small.
  const ended = launch.endedAt ? formatDate(launch.endedAt).replace(/^[TY]/, (c) => c.toLowerCase()) : "";
  switch (launch.outcome) {
    case "running":
      return { lamp: "on", label: "Running", note: launch.process ? `PID ${launch.process.pid}` : "" };
    case "succeeded":
      return { lamp: "off", label: "Finished", note: `Exit code 0, ${ended}` };
    case "stopped":
      return { lamp: "off", label: "Stopped", note: `From UOP, ${ended}` };
    case "failed":
      return {
        lamp: "failed",
        label: "Failed",
        note: `${launch.exitCode === null ? "Ended by the system" : `Exit code ${launch.exitCode}`}, ${ended}`,
      };
    case "startFailed":
      return { lamp: "failed", label: "Did not start", note: launch.error ?? "" };
    case "unknown":
      return { lamp: "unknown", label: "Unknown", note: ended ? `Ended ${ended}` : "Ended while UOP was closed" };
  }
}
