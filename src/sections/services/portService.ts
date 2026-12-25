import type { Listener, Origin, Project, Service, ServiceInput } from "../../api";
import { comparablePath } from "../../overlap";

/** Where `localhost` leads. The rest of 127.0.0.0/8 is local too, but has to be named. */
const isLocalhost = (address: string) => address === "127.0.0.1" || address === "::1";
const isAnywhere = (address: string) => address === "0.0.0.0" || address === "::";

/** Whether a connection to `host` arrives at a listener on `address`. */
function leadsTo(host: string, address: string): boolean {
  if (host === address) return true;
  if (isAnywhere(address)) return host === "localhost" || host === "::1" || host.startsWith("127.");
  return host === "localhost" && isLocalhost(address);
}

/** Host and port of an address. `null` for a text that is none, which a data file edited by hand can hold. */
export function target(address: string | null): { host: string; port: number } | null {
  if (!address || !URL.canParse(address)) return null;
  const { hostname, port, protocol } = new URL(address);
  return { host: hostname.replace(/^\[|\]$/g, ""), port: Number(port) || (protocol === "https:" ? 443 : 80) };
}

/** What listens where the address leads. */
export function listenerAt(address: string | null, listeners: Listener[]): Listener | undefined {
  const to = target(address);
  return to ? listeners.find((l) => l.port === to.port && leadsTo(to.host, l.address)) : undefined;
}

/** The saved service whose address leads to this listener. */
export function serviceAt(listener: Listener, services: Service[]): Service | undefined {
  return services.find((service) => listenerAt(service.address, [listener]) !== undefined);
}

/** Whether a browser can show the address. */
export const isWebAddress = (address: string) => /^https?:/i.test(address);

/** What can be told about a listener, as a start for the form. */
export function serviceFrom({ port, address, processName }: Listener, origin: Origin, projects: Project[]): ServiceInput {
  const folder = origin.folder;
  // With projects inside projects, the innermost one is meant.
  const project = folder === null ? undefined : projects
    .filter((p) => comparablePath(folder).startsWith(comparablePath(p.path)))
    .sort((a, b) => b.path.length - a.path.length)[0];
  const inProjectRoot = project && folder && comparablePath(folder) === comparablePath(project.path);
  const host = isLocalhost(address) || isAnywhere(address) ? "localhost" : address.includes(":") ? `[${address}]` : address;
  return {
    name: project?.name ?? processName?.replace(/\.exe$/i, "") ?? "",
    projectId: project?.id ?? null,
    address: `${origin.protocol}://${host}:${port}`,
    launch: origin.program
      ? { program: origin.program, args: origin.args, stopArgs: [], workingDirectory: inProjectRoot ? null : folder, env: [] }
      : null,
  };
}
