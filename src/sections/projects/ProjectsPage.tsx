import { useState } from "react";
import { api } from "../../api";
import { useApp } from "../../appState";
import { Cover } from "../../components/Cover";
import { Icon } from "../../components/Icon";
import { Meter, modifiedText, sizeText } from "../../components/Size";
import { shortPath } from "../../format";
import { useArrange } from "../../useArrange";
import { useAttempt } from "../../useAttempt";
import { ProjectDetails } from "./ProjectDetails";
import { GitLine } from "./GitLine";
import { ProjectForm } from "./ProjectForm";
import { ProjectImport } from "./ProjectImport";
import { inOrder, knownOrder, ORDERS } from "./projectOrder";

export function ProjectsPage() {
  const { projects: catalog, measurements, git, settings, changeSettings, coverOf, show } = useApp();
  const onAdd = () => show(<ProjectForm />);
  const onImport = () => show(<ProjectImport />);
  const [query, setQuery] = useState("");
  const { error, attempt } = useAttempt();
  const projects = catalog.items ?? [];
  const needle = query.trim().toLocaleLowerCase();
  const order = knownOrder(settings.projectOrder);
  const shown = inOrder(order, projects, measurements).filter((p) => `${p.name}\n${p.path}`.toLocaleLowerCase().includes(needle));
  // Only the whole list in its own order has places to choose.
  const canArrange = order === "own" && needle === "" && projects.length > 1;
  const arrange = useArrange(projects.map((p) => p.id), canArrange, (ids) =>
    void attempt(() => catalog.arrange(ids)));
  const refresh = () => {
    void measurements.measure(projects.map(({ id }) => ({ kind: "project", id })));
    void git.refresh();
  };
  const largest = Math.max(1, ...projects.map((p) => measurements.of("project", p.id)?.sizeBytes ?? 0));

  return (
    <div className="page">
      <header className="page-head">
        <h1>Projects</h1>
        {projects.length > 0 && (
          <div className="actions">
            <input type="search" className="input search" aria-label="Search projects" placeholder="Search projects"
              value={query} onChange={(e) => setQuery(e.target.value)} />
            <select className="input" aria-label="Sort projects" value={order} onChange={(e) => changeSettings({ projectOrder: e.target.value })}>
              {ORDERS.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
            <button type="button" className="button" disabled={measurements.busy || git.busy} onClick={refresh}>Refresh</button>
            <button type="button" className="button" onClick={onImport}>Import from folder</button>
            <button type="button" className="button primary" onClick={onAdd}>Add project</button>
          </div>
        )}
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {catalog.items && projects.length === 0 && (
        <div className="panel empty">
          <h2>No projects yet</h2>
          <p>Add a folder to see its size, when it last changed and how to start it.</p>
          <div className="actions">
            <button type="button" className="button primary" onClick={onImport}>Import from folder</button>
            <button type="button" className="button" onClick={onAdd}>Add project</button>
          </div>
        </div>
      )}
      {projects.length > 0 && shown.length === 0 && <p className="muted">No project matches “{query.trim()}”.</p>}
      <div className={`grid ${canArrange ? "arrange" : ""}`} {...arrange.grid}>
        {shown.map((project, place) => {
          const m = measurements.of("project", project.id);
          return (
            <article className="card" key={project.id} {...arrange.card(project.id)}>
              <button type="button" className="card-open" aria-label={`${project.name}, details`} onClick={() => show(<ProjectDetails id={project.id} />)}>
                <div className="card-cover"><Cover name={project.name} src={coverOf(project)} /></div>
                <div className="card-title">
                  <strong className="truncate">{project.name}</strong>
                  <span className="mono">{sizeText(m)}</span>
                </div>
              </button>
              {canArrange && (
                <button type="button" className="grip" aria-label={`Move ${project.name}, ${place + 1} of ${shown.length}`} title="Drag, or use the arrow keys"
                  onKeyDown={(e) => arrange.onGripKey(e, project.id)}><Icon name="grip" /></button>
              )}
              <Meter value={m?.sizeBytes ?? 0} max={largest} />
              <div className="path mono truncate" title={project.path}>{shortPath(project.path)}</div>
              <GitLine state={git.of(project.id)} />
              <div className="card-foot">
                <span className={m?.status === "missing" ? "error" : "muted"}>{modifiedText(m)}</span>
                <button type="button" className="button" data-no-drag disabled={m?.status === "missing"}
                  onClick={() => void attempt(() => api.openProjectFolder(project.id))}>
                  Open Folder
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
