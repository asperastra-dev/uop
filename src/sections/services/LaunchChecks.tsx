import { useEffect, useState } from "react";
import { api, type LaunchCheck, type Listener, type Service } from "../../api";
import { StatusLamp } from "../../components/StatusLamp";
import { listenerAt, target } from "./portService";

/** What would keep a service from starting, looked up before it is launched. */
export function LaunchChecks({ service }: { service: Service }) {
  const [check, setCheck] = useState<LaunchCheck | null>(null);
  const [listeners, setListeners] = useState<Listener[] | null>(null);
  useEffect(() => {
    let current = true;
    // One that fails leaves its lines out. The launch itself says what is wrong.
    api.checkLaunch(service.id).then((found) => { if (current) setCheck(found); }, () => {});
    api.listPorts().then((found) => { if (current) setListeners(found); }, () => {});
    return () => void (current = false);
  }, [service]);

  if (!check) return null;
  const port = target(service.address)?.port;
  const taken = listeners && listenerAt(service.address, listeners);
  const line = (name: string, ok: boolean, text: string, mono = false) => (
    <li>
      <StatusLamp lamp={ok ? "on" : "failed"} />
      <span>{name}</span>
      <span className={`${ok ? "muted" : "error"} ${mono ? "mono" : ""}`}>{text}</span>
    </li>
  );
  return (
    <section className="field">
      <h3 className="label">Before launch</h3>
      <ul className="checks">
        {check.program ? line("Program", true, check.program, true) : line("Program", false, `“${service.launch!.program}” was not found`)}
        {check.folderFound ? line("Folder", true, check.folder, true) : line("Folder", false, `${check.folder} does not exist`)}
        {port !== undefined && listeners && (taken
          ? line(`Port ${port}`, false, `Taken by ${taken.processName ?? "an unknown program"}${taken.pid ? `, PID ${taken.pid}` : ""}`)
          : line(`Port ${port}`, true, "Free"))}
      </ul>
    </section>
  );
}
