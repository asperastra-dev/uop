import { useState, type ReactNode } from "react";
import type { Service } from "../../api";
import { useApp } from "../../appState";
import { ServiceButtons } from "../../components/ServiceButtons";
import { StatusCell } from "../../components/StatusLamp";
import { shortAddress } from "../../format";
import { useAttempt } from "../../useAttempt";
import { PortsView } from "./PortsView";
import { ServiceDetails } from "./ServiceDetails";
import { ServiceForm } from "./ServiceForm";
import { ServiceSuggestions } from "./ServiceSuggestions";

export function ServicesPage() {
  const { pageQuery } = useApp();
  // Only the search brings a query, and only for a port.
  const [view, setView] = useState<"saved" | "ports">(pageQuery ? "ports" : "saved");
  const tab = (id: typeof view, label: string) => (
    <button type="button" className="tab" aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>
  );
  const tabs = <div className="tabs" role="group" aria-label="View">{tab("saved", "Saved services")}{tab("ports", "Occupied Ports")}</div>;
  return view === "ports" ? <PortsView tabs={tabs} /> : <SavedServices tabs={tabs} />;
}

function SavedServices({ tabs }: { tabs: ReactNode }) {
  const { services, projects, show } = useApp();
  const onAdd = () => show(<ServiceForm />);
  const onFind = () => show(<ServiceSuggestions />);
  const hasProjects = (projects.items?.length ?? 0) > 0;
  const [query, setQuery] = useState("");
  const { error, attempt } = useAttempt();
  const items = services.items ?? [];
  const projectName = (s: Service) => projects.items?.find((p) => p.id === s.projectId)?.name ?? "Standalone";
  const needle = query.trim().toLocaleLowerCase();
  const shown = items.filter((s) =>
    `${s.name}\n${projectName(s)}\n${s.address ?? ""}`.toLocaleLowerCase().includes(needle));

  return (
    <div className="page">
      <header className="page-head">
        <h1>Local Services</h1>
        {items.length > 0 && (
          <div className="actions">
            <input type="search" className="input search" aria-label="Search services" placeholder="Search services"
              value={query} onChange={(e) => setQuery(e.target.value)} />
            {hasProjects && <button type="button" className="button" onClick={onFind}>Find in projects</button>}
            <button type="button" className="button primary" onClick={onAdd}>Add service</button>
          </div>
        )}
      </header>
      {tabs}
      {error && <p className="error" role="alert">{error}</p>}
      {services.items && items.length === 0 && (
        <div className="panel empty">
          <h2>No services yet</h2>
          <p>Save a website, API or bot to launch it here, open its address and see whether it is running.</p>
          <div className="actions">
            <button type="button" className="button primary" onClick={onAdd}>Add service</button>
            {hasProjects && <button type="button" className="button" onClick={onFind}>Find in projects</button>}
          </div>
        </div>
      )}
      {items.length > 0 && shown.length === 0 && <p className="muted">No service matches “{query.trim()}”.</p>}
      {shown.length > 0 && (
        <div className="panel table-wrap">
          <table className="wide">
            <thead>
              <tr><th scope="col">Service</th><th scope="col">Address</th><th scope="col">Status</th><th scope="col" className="end">Actions</th></tr>
            </thead>
            <tbody>
              {shown.map((service) => (
                <tr key={service.id}>
                  <th scope="row">
                    <button type="button" className="name truncate" onClick={() => show(<ServiceDetails id={service.id} />)}>{service.name}</button>
                    <div className="note truncate">{projectName(service)}</div>
                  </th>
                  <td className="mono truncate address" title={service.address ?? undefined}>{service.address && shortAddress(service.address)}</td>
                  <td><StatusCell {...services.status(service)} /></td>
                  <td><div className="actions end"><ServiceButtons {...{ service, services, attempt }} /></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
