import { useState } from "react";
import { pickFile, pickFolder, type Service, type ServiceInput } from "../../api";
import { joinArgs, splitArgs } from "./commandLine";
import { useApp } from "../../appState";
import { FormDialog } from "../../components/FormDialog";
import { formatEnv, parseEnv } from "./envText";
import { useAttempt } from "../../useAttempt";

interface Props {
  /** The service to edit. Without one the form adds a new service. */
  service?: Service;
  /** What a new service starts with. */
  draft?: Partial<ServiceInput>;
}

export function ServiceForm({ service, draft = {} }: Props) {
  const { services, projects: { items: projects }, close } = useApp();
  const start = service ?? draft;
  const [name, setName] = useState(start.name ?? "");
  const [projectId, setProjectId] = useState(start.projectId ?? null);
  const [address, setAddress] = useState(start.address ?? "");
  const [program, setProgram] = useState(start.launch?.program ?? "");
  const [args, setArgs] = useState(joinArgs(start.launch?.args ?? []));
  const [stopArgs, setStopArgs] = useState(joinArgs(start.launch?.stopArgs ?? []));
  const [folder, setFolder] = useState(start.launch?.workingDirectory ?? "");
  const [env, setEnv] = useState(formatEnv(start.launch?.env ?? []));
  const { error, attempt } = useAttempt();
  const project = projects?.find((p) => p.id === projectId);

  const submit = async () => {
    const parsed = splitArgs(args);
    const stop = splitArgs(stopArgs);
    const variables = parseEnv(env);
    if (!program.trim() && (parsed.length > 0 || stop.length > 0 || variables.length > 0 || folder.trim())) throw new Error("Enter the program to start.");
    const launch = program.trim()
      ? { program, args: parsed, stopArgs: stop, workingDirectory: folder.trim() || null, env: variables }
      : null;
    await services.save(service?.id ?? null, { name, projectId, address: address.trim() || null, launch });
  };

  return (
    <FormDialog title={service ? "Edit service" : "Add service"} submitLabel={service ? "Save" : "Add service"}
      onSubmit={submit} onClose={close} error={error}>
      <div className="field">
        <label htmlFor="service-name">Name</label>
        <input id="service-name" className="input" value={name} required onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="service-project">Project</label>
        <select id="service-project" className="input" value={projectId ?? ""} onChange={(e) => setProjectId(e.target.value || null)}>
          <option value="">Standalone</option>
          {projects?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="service-address">Address</label>
        <input id="service-address" className="input" value={address} placeholder="http://localhost:3000" spellCheck={false}
          aria-describedby="service-address-hint" onChange={(e) => setAddress(e.target.value)} />
        <p className="muted" id="service-address-hint">For a database or another service without a web page, use tcp://localhost:5432.</p>
      </div>
      <fieldset className="group">
        <legend>Launch settings</legend>
        <p className="muted">
          {draft.launch && "Read from the running process, so check it before you launch it from here. "}
          Leave empty for a service that something else starts.
        </p>
        <div className="field">
          <label htmlFor="service-program">Program</label>
          <div className="row">
            <input id="service-program" className="input grow mono" value={program} placeholder="npm" spellCheck={false}
              onChange={(e) => setProgram(e.target.value)} />
            <button type="button" className="button" aria-label="Browse for the program" onClick={() => void attempt(async () => {
              const picked = await pickFile("Choose a program");
              if (picked) setProgram(picked);
            })}>Browse</button>
          </div>
        </div>
        <div className="field">
          <label htmlFor="service-args">Arguments</label>
          <input id="service-args" className="input mono" value={args} placeholder="run dev" spellCheck={false}
            onChange={(e) => setArgs(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="service-stop">Arguments to stop it</label>
          <input id="service-stop" className="input mono" value={stopArgs} placeholder="compose stop" spellCheck={false}
            aria-describedby="service-stop-hint" onChange={(e) => setStopArgs(e.target.value)} />
          <p className="muted" id="service-stop-hint">Only for a program that leaves something running elsewhere, such as Docker containers.</p>
        </div>
        <div className="field">
          <label htmlFor="service-folder">Working folder</label>
          <div className="row">
            <input id="service-folder" className="input grow" value={folder} spellCheck={false}
              placeholder={project ? project.path : "Your home folder"} onChange={(e) => setFolder(e.target.value)} />
            <button type="button" className="button" aria-label="Browse for the working folder" onClick={() => void attempt(async () => {
              const picked = await pickFolder("Choose the working folder", folder || project?.path);
              if (picked) setFolder(picked);
            })}>Browse</button>
          </div>
        </div>
        <div className="field">
          <label htmlFor="service-env">Environment variables</label>
          <textarea id="service-env" className="input mono short" value={env} placeholder="PORT=3000" spellCheck={false}
            aria-describedby="service-env-hint" onChange={(e) => setEnv(e.target.value)} />
          <p className="muted" id="service-env-hint">One NAME=value per line. UOP saves them as plain text.</p>
        </div>
      </fieldset>
    </FormDialog>
  );
}
