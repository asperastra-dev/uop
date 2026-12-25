import { useState } from "react";
import { pickFolder, pickImage, type CoverChange, type Project } from "../../api";
import { useApp } from "../../appState";
import { Cover } from "../../components/Cover";
import { FormDialog } from "../../components/FormDialog";
import { folderName } from "../../format";
import { useAttempt } from "../../useAttempt";
import { formatLinks, parseCommands, parseLinks } from "./linkText";

/** Adds a project, or edits the one it is given. */
export function ProjectForm({ project }: { project?: Project }) {
  const { projects, coverOf, close } = useApp();
  const [name, setName] = useState(project?.name ?? "");
  const [path, setPath] = useState(project?.path ?? "");
  const [launchGuide, setLaunchGuide] = useState(project?.launchGuide ?? "");
  const [links, setLinks] = useState(formatLinks(project?.links ?? []));
  const [commands, setCommands] = useState(project?.commands.join("\n") ?? "");
  const [cover, setCover] = useState<CoverChange>({ kind: "keep" });
  const { error, attempt } = useAttempt();

  const chooseFolder = () =>
    attempt(async () => {
      const picked = await pickFolder("Choose a project folder", path || undefined);
      if (!picked) return;
      setPath(picked);
      setName((current) => current || folderName(picked));
    });

  const chooseCover = () =>
    attempt(async () => {
      const source = await pickImage();
      if (source) setCover({ kind: "replace", source });
    });

  const submit = async () => projects.save(project?.id ?? null, {
    name, path: path.trim(), launchGuide, links: parseLinks(links), commands: parseCommands(commands), cover,
  });

  const shownCover = cover.kind === "keep" && project ? coverOf(project) : null;

  return (
    <FormDialog title={project ? "Edit project" : "Add project"} submitLabel={project ? "Save" : "Add project"}
      onSubmit={submit} onClose={close} error={error}>
      <div className="field">
        <label htmlFor="project-path">Folder</label>
        <div className="row">
          <input id="project-path" className="input grow" value={path} required spellCheck={false}
            onChange={(e) => setPath(e.target.value)} />
          <button type="button" className="button" onClick={chooseFolder}>Browse</button>
        </div>
      </div>
      <div className="field">
        <label htmlFor="project-name">Name</label>
        <input id="project-name" className="input" value={name} required onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <span className="label">Cover image</span>
        <div className="cover-field">
          <div className="thumb"><Cover name={name} src={shownCover} /></div>
          <div className="field">
            <div className="row">
              <button type="button" className="button" onClick={chooseCover}>Choose image</button>
              {(shownCover || cover.kind === "replace") && (
                <button type="button" className="button" onClick={() => setCover({ kind: project?.cover ? "remove" : "keep" })}>
                  Remove
                </button>
              )}
            </div>
            {cover.kind === "replace" && <span className="muted truncate">{folderName(cover.source)}</span>}
          </div>
        </div>
      </div>
      <div className="field">
        <label htmlFor="project-guide">Launch guide</label>
        <textarea id="project-guide" className="input" value={launchGuide}
          placeholder="How to start this project" onChange={(e) => setLaunchGuide(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="project-links">Links</label>
        <textarea id="project-links" className="input short" value={links} spellCheck={false} aria-describedby="project-links-hint"
          placeholder="Docs https://example.com/docs" onChange={(e) => setLinks(e.target.value)} />
        <p className="muted" id="project-links-hint">One per line. A name before the link is optional.</p>
      </div>
      <div className="field">
        <label htmlFor="project-commands">Commands</label>
        <textarea id="project-commands" className="input mono short" value={commands} spellCheck={false} aria-describedby="project-commands-hint"
          placeholder="npm run build" onChange={(e) => setCommands(e.target.value)} />
        <p className="muted" id="project-commands-hint">One per line, to copy into a terminal. UOP does not run them, and saves them as plain text.</p>
      </div>
    </FormDialog>
  );
}
