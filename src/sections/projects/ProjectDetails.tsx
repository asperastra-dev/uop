import { useState } from "react";
import { api } from "../../api";
import { useApp } from "../../appState";
import { CopyButton } from "../../components/CopyButton";
import { Cover } from "../../components/Cover";
import { DetailsDialog } from "../../components/DetailsDialog";
import { ServiceButtons } from "../../components/ServiceButtons";
import { modifiedText, sizeText } from "../../components/Size";
import { StatusLamp } from "../../components/StatusLamp";
import { count, formatDate } from "../../format";
import { useAttempt } from "../../useAttempt";
import { ServiceDetails } from "../services/ServiceDetails";
import { ServiceForm } from "../services/ServiceForm";
import { gitText } from "./GitLine";
import { ProjectForm } from "./ProjectForm";

export function ProjectDetails({ id }: { id: string }) {
  const { projects, services, measurements, git, coverOf, show, close } = useApp();
  const { error, attempt } = useAttempt();
  const [withServices, setWithServices] = useState(false);
  const project = projects.items?.find((p) => p.id === id);
  if (!project) return null;
  const measurement = measurements.of("project", id);
  const repository = git.of(id);
  const linked = services.items?.filter((s) => s.projectId === project.id) ?? [];
  const remove = async () => {
    await projects.remove(id, withServices);
    close();
    // Any that are left are standalone now.
    await services.load();
  };
  return (
    <DetailsDialog title={project.name} cover={<Cover name={project.name} src={coverOf(project)} />} error={error}
      onEdit={() => show(<ProjectForm project={project} />)} onRemove={remove} onClose={close}
      removeQuestion={`Remove ${project.name} from UOP? The folder and its files stay on disk.`}
      removeOption={linked.length > 0 && (
        <label className="check">
          <input type="checkbox" checked={withServices} onChange={(e) => setWithServices(e.target.checked)} />
          Also remove its {count(linked.length, "service")}. Otherwise they stay without a project.
        </label>
      )}
      actions={
        <button type="button" className="button primary"
          onClick={() => void attempt(() => api.openProjectFolder(project.id))}>Open Folder</button>
      }>
      <dl className="facts">
        <div><dt>Folder</dt><dd className="mono">{project.path}</dd></div>
        <div><dt>Size</dt><dd>{sizeText(measurement)}</dd></div>
        <div><dt>Modified</dt><dd>{modifiedText(measurement)}</dd></div>
        <div><dt>Git</dt><dd>{repository?.branch && `${repository.branch}: `}{gitText(repository)}</dd></div>
        {repository?.lastCommit && (
          <div><dt>Last commit</dt><dd>{formatDate(repository.lastCommit.at)}: {repository.lastCommit.subject}</dd></div>
        )}
      </dl>
      {project.launchGuide && (
        <section className="field">
          <h3 className="label">Launch guide</h3>
          <p className="guide">{project.launchGuide}</p>
        </section>
      )}
      {project.links.length > 0 && (
        <section className="field">
          <h3 className="label">Links</h3>
          <ul className="links">
            {project.links.map(({ name, url }) => (
              <li key={`${name} ${url}`}>
                <button type="button" className="button" title={url} onClick={() => void attempt(() => api.openProjectLink(id, url))}>
                  <span className="truncate">{name}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {project.commands.length > 0 && (
        <section className="field">
          <h3 className="label">Commands</h3>
          <ul className="lines">
            {project.commands.map((command, i) => (
              <li key={i}>
                <code className="mono grow truncate" title={command}>{command}</code>
                <CopyButton text={command} label={command} attempt={attempt} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="field">
        <div className="panel-head">
          <h3 className="label">Services</h3>
          <button type="button" className="link" onClick={() => show(<ServiceForm draft={{ projectId: id }} />)}>Add service</button>
        </div>
        {linked.length > 0 ? (
          <ul className="lines">
            {linked.map((service) => {
              const { lamp, label } = services.status(service);
              return (
                <li key={service.id}>
                  <StatusLamp lamp={lamp} />
                  <button type="button" className="name truncate" onClick={() => show(<ServiceDetails id={service.id} />)}>{service.name}</button>
                  <span className="muted">{label}</span>
                  <ServiceButtons {...{ service, services, attempt }} />
                </li>
              );
            })}
          </ul>
        ) : <p className="muted">None linked</p>}
      </section>
    </DetailsDialog>
  );
}
