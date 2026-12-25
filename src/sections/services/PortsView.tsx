import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, type Listener } from "../../api";
import { useApp } from "../../appState";
import { count } from "../../format";
import { useAttempt } from "../../useAttempt";
import { serviceAt, serviceFrom } from "./portService";
import { ServiceDetails } from "./ServiceDetails";
import { ServiceForm } from "./ServiceForm";

/** Listeners on every interface can be reached from other machines, unlike local ones. */
function scope(address: string): string {
  if (address === "0.0.0.0" || address === "::") return "All networks";
  return address === "::1" || address.startsWith("127.") ? "This computer" : "One network";
}

export function PortsView({ tabs }: { tabs: ReactNode }) {
  const { services, projects, show, pageQuery } = useApp();
  const [ports, setPorts] = useState<Listener[] | null>(null);
  const [query, setQuery] = useState(pageQuery);
  const [loading, setLoading] = useState(false);
  const { error, attempt } = useAttempt();

  const refresh = useCallback(async () => {
    setLoading(true);
    await attempt(async () => setPorts(await api.listPorts()));
    setLoading(false);
  }, [attempt]);
  useEffect(() => void refresh(), [refresh]);

  const add = (listener: Listener) => attempt(async () => {
    const origin = await api.listenerOrigin(listener);
    show(<ServiceForm draft={serviceFrom(listener, origin, projects.items ?? [])} />);
  });

  const needle = query.trim().toLowerCase();
  const shown = (ports ?? []).filter((p) =>
    [String(p.port), String(p.pid ?? ""), p.processName ?? ""].some((text) => text.toLowerCase().includes(needle)));

  return (
    <div className="page">
      <header className="page-head">
        <h1>Local Services</h1>
        <div className="actions">
          <input type="search" className="input search" aria-label="Search by port or process" placeholder="Port or process"
            value={query} onChange={(e) => setQuery(e.target.value)} />
          <button type="button" className="button" disabled={loading} onClick={() => void refresh()}>Refresh</button>
        </div>
      </header>
      {tabs}
      {error && <p className="error" role="alert">{error}</p>}
      {ports && (
        <p className="muted" role="status">
          {needle ? `${shown.length} of ${count(ports.length, "TCP listener")}` : `${count(ports.length, "TCP listener")} on this computer`}
        </p>
      )}
      {shown.length > 0 && (
        <div className="panel table-wrap">
          <table className="wide">
            <thead>
              <tr><th scope="col">Port</th><th scope="col">Process</th><th scope="col">PID</th><th scope="col">Address</th><th scope="col">Open to</th>
                <th scope="col" className="end">Service</th></tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const service = serviceAt(p, services.items ?? []);
                return <tr key={`${p.address} ${p.port} ${p.pid}`}>
                  <th scope="row" className="mono port">{p.port}</th>
                  <td className={p.processName ? "" : "muted"}>{p.processName ?? "Unknown"}</td>
                  <td className={p.pid ? "mono" : "muted"}>{p.pid ?? "Unknown"}</td>
                  <td className="mono">{p.address}</td>
                  <td className="muted">{scope(p.address)}</td>
                  <td><div className="actions end">
                    {service
                      ? <button type="button" className="name truncate" onClick={() => show(<ServiceDetails id={service.id} />)}>{service.name}</button>
                      : <button type="button" className="button" aria-label={`Add port ${p.port} as a service`}
                          onClick={() => void add(p)}>Add as Service</button>}
                  </div></td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
