import { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import { useApp } from "../../appState";
import { DetailsDialog } from "../../components/DetailsDialog";
import { ServiceButtons } from "../../components/ServiceButtons";
import { StatusCell } from "../../components/StatusLamp";
import { formatDate, stripAnsi } from "../../format";
import { useAttempt } from "../../useAttempt";
import { ProjectDetails } from "../projects/ProjectDetails";
import { joinArgs } from "./commandLine";
import { LaunchChecks } from "./LaunchChecks";
import { ServiceForm } from "./ServiceForm";

export function ServiceDetails({ id }: { id: string }) {
  const { services, projects, show, close } = useApp();
  const { error, attempt } = useAttempt();
  const service = services.items?.find((s) => s.id === id);
  if (!service) return null;
  const project = projects.items?.find((p) => p.id === service.projectId);
  const remove = async () => {
    await services.remove(id);
    close();
  };
  const last = services.lastLaunch(service.id);
  const { launch } = service;
  const { managed } = services.status(service);
  return (
    <DetailsDialog title={service.name} error={error} onEdit={() => show(<ServiceForm service={service} />)} onRemove={remove} onClose={close}
      removeQuestion={`Remove ${service.name} from UOP? Its program and files stay on disk.`}
      actions={<ServiceButtons {...{ service, services, attempt }} />}>
      <StatusCell {...services.status(service)} />
      <dl className="facts">
        {service.address && <div><dt>Address</dt><dd className="mono">{service.address}</dd></div>}
        {project && (
          <div><dt>Project</dt><dd><button type="button" className="link" onClick={() => show(<ProjectDetails id={project.id} />)}>{project.name}</button></dd></div>
        )}
        {launch && <div><dt>Command</dt><dd className="mono">{joinArgs([launch.program, ...launch.args])}</dd></div>}
        {launch && launch.stopArgs.length > 0 && <div><dt>To stop</dt><dd className="mono">{joinArgs([launch.program, ...launch.stopArgs])}</dd></div>}
        {launch && managed && <div><dt>Working folder</dt><dd className="mono">{launch.workingDirectory ?? project?.path ?? "Home folder"}</dd></div>}
        {launch && launch.env.length > 0 && <div><dt>Variables</dt><dd className="mono">{launch.env.map((v) => v.name).join(", ")}</dd></div>}
        {last && <div><dt>Last launch</dt><dd>{formatDate(last.startedAt)}</dd></div>}
      </dl>
      {launch && !managed && <LaunchChecks service={service} />}
      {last && last.outcome !== "startFailed" && <Output key={last.id} id={service.id} running={last.outcome === "running"} />}
    </DetailsDialog>
  );
}

/** What the last launch printed, followed while the service runs, and what the one before it did. */
function Output({ id, running }: { id: string; running: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const [previous, setPrevious] = useState("");
  const [showsPrevious, setShowsPrevious] = useState(false);
  const box = useRef<HTMLPreElement>(null);
  const atEnd = useRef(true);

  useEffect(() => {
    let current = true;
    const read = () => api.serviceLog(id).then(
      (log) => { if (current) setText(stripAnsi(log)); },
      () => { if (current) setText(""); },
    );
    void read();
    const timer = running ? setInterval(read, 1500) : undefined;
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [id, running]);

  useEffect(() => {
    // Not worth an error, because the output that matters most is there.
    api.serviceLog(id, true).then((log) => setPrevious(stripAnsi(log).trimEnd()), () => {});
  }, [id]);

  // Follow new lines, unless someone scrolled up to read.
  useEffect(() => {
    if (box.current && atEnd.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text, showsPrevious]);

  const show = (value: boolean) => {
    // The end is what matters, also of the other one.
    atEnd.current = true;
    setShowsPrevious(value);
  };

  return (
    <section className="field">
      <div className="panel-head">
        <h3 className="label">{showsPrevious ? "Output of the launch before" : "Output of the last launch"}</h3>
        {previous && <button type="button" className="link" onClick={() => show(!showsPrevious)}>{showsPrevious ? "Show the last launch" : "Show the launch before"}</button>}
      </div>
      <pre className="output mono" ref={box} tabIndex={0} onScroll={({ currentTarget: e }) => {
        atEnd.current = e.scrollHeight - e.scrollTop - e.clientHeight < 24;
      }}>{showsPrevious ? previous : text === null ? "" : text.trimEnd() || "Nothing printed"}</pre>
    </section>
  );
}
