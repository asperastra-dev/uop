import { useEffect, useState } from "react";
import { api, type FoundService, type Project, type Service, type ServiceInput } from "../../api";
import { useApp } from "../../appState";
import { FormDialog } from "../../components/FormDialog";
import { PickList, saveEach } from "../../components/PickList";
import { count, folderName } from "../../format";
import { comparablePath } from "../../overlap";
import { useAttempt } from "../../useAttempt";
import { joinArgs } from "./commandLine";

interface Suggestion {
  key: string;
  name: string;
  command: string;
  note: string;
  ready: boolean;
  input: ServiceInput;
}

function suggestion(project: Project, found: FoundService): Suggestion {
  const { folder, program, args, stopArgs, port, kind, ready } = found;
  const name = folder ? `${project.name}, ${folderName(folder)}` : project.name;
  const command = joinArgs([program, ...args]);
  return {
    key: `${folder ?? project.path}\n${command}`,
    name, command, ready,
    note: ready ? kind : "Packages not installed",
    input: {
      name,
      projectId: project.id,
      address: port ? `http://localhost:${port}` : null,
      launch: { program, args, stopArgs, workingDirectory: folder, env: [] },
    },
  };
}

/** Whether a saved service starts the same, perhaps with more arguments such as another port. */
function isSame(service: Service, { projectId, launch }: ServiceInput, project: Project | undefined): boolean {
  if (service.projectId !== projectId || !service.launch || !launch || !project) return false;
  const folder = (l: typeof launch) => comparablePath(l.workingDirectory ?? project.path);
  return service.launch.program === launch.program && folder(service.launch) === folder(launch)
    && launch.args.every((arg, i) => service.launch!.args[i] === arg);
}

/** Offers what the files of the saved projects tell how to start. */
export function ServiceSuggestions() {
  const { services, projects: { items: projects }, close } = useApp();
  const [found, setFound] = useState<Suggestion[] | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const { error, attempt } = useAttempt();

  // Once: the dialog shows what there was when it opened.
  useEffect(() => void attempt(async () => {
    const all = await api.findServices();
    setFound(all.flatMap(({ projectId, services: list }) => {
      const project = projects?.find((p) => p.id === projectId);
      return project ? list.map((s) => suggestion(project, s)) : [];
    }));
  }), []);

  const isSaved = ({ input }: Suggestion) =>
    services.items?.some((s) => isSame(s, input, projects?.find((p) => p.id === input.projectId))) ?? false;
  const selected = found?.filter((s) => chosen.has(s.key) && !isSaved(s)) ?? [];

  return (
    <FormDialog title="Find services in projects" submitLabel={selected.length > 0 ? `Add ${count(selected.length, "service")}` : "Add services"}
      disabled={selected.length === 0} onClose={close} error={error}
      onSubmit={(isClosed) => saveEach(selected, "service", (input) => services.save(null, input), isClosed)}>
      <p className="muted">
        UOP reads package.json and Docker Compose files in your projects. Nothing is started. Ports are the usual ones, so check them after adding.
      </p>
      <div role="status" className="search-status">
        {!found && !error && <p className="muted">Searching…</p>}
        {found?.length === 0 && <p className="muted">No project has such a file. Add a service by hand instead.</p>}
      </div>
      {found && found.length > 0 && (
        <PickList chosen={chosen} onChange={setChosen}
          items={found.map((s) => ({ key: s.key, name: s.name, detail: s.command, title: s.command, note: s.note, added: isSaved(s) }))} />
      )}
    </FormDialog>
  );
}
