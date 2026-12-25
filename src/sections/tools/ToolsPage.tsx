import { pickFile, type Tool, type ToolReport } from "../../api";
import { useApp } from "../../appState";
import { useAttempt } from "../../useAttempt";

export const TOOL_NAMES: Record<Tool, string> = {
  python: "Python", node: "Node.js", git: "Git", gitHubCli: "GitHub CLI", docker: "Docker", rust: "Rust", uv: "uv", vsCode: "VS Code",
  ollama: "Ollama", lmStudio: "LM Studio", hermes: "Hermes Agent", claudeCode: "Claude Code", codex: "Codex",
};

export function toolText({ state, version }: ToolReport): string {
  if (state === "notFound") return "Not found";
  return version ?? "Version unknown";
}

function hint({ state, chosen }: ToolReport): string {
  if (state === "versionUnknown") return "The program is there but did not tell its version";
  if (state === "found") return chosen ? "Chosen by you" : "";
  return chosen ? "Nothing at the path you chose" : "";
}

export function ToolsPage() {
  const { tools } = useApp();
  const { error, attempt } = useAttempt();
  const choose = (tool: Tool) => attempt(async () => {
    const path = await pickFile(`Choose the ${TOOL_NAMES[tool]} program`);
    if (path) await tools.choose(tool, path);
  });
  // One that was chosen keeps its place, because its path needs a correction.
  const absent = tools.reports?.filter((r) => r.state === "notFound" && !r.chosen) ?? [];
  const present = tools.reports?.filter((r) => !absent.includes(r)) ?? [];
  const shownError = error ?? tools.error;

  const row = (report: ToolReport) => {
    const { tool, state, path, chosen } = report;
    const name = TOOL_NAMES[tool];
    return (
      <tr key={tool}>
        <th scope="row">{name}</th>
        <td className={state === "found" ? "mono" : "muted"}>{(path || state !== "notFound") && toolText(report)}</td>
        <td>
          {path && <div className="path mono">{path}</div>}
          {hint(report) && <span className="note">{hint(report)}</span>}
          {chosen && (
            <button type="button" className="link" disabled={tools.checking} aria-label={`Detect ${name} automatically`}
              onClick={() => void attempt(() => tools.choose(tool, null))}>Detect automatically</button>
          )}
        </td>
        <td className="end">
          <button type="button" className="link" disabled={tools.checking} aria-label={`${path ? "Change" : "Choose"} the ${name} program`}
            onClick={() => void choose(tool)}>{path ? "Change" : "Choose program"}</button>
        </td>
      </tr>
    );
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>Tools</h1>
        <button type="button" className="button" disabled={tools.checking} onClick={() => void tools.refresh()}>
          {tools.checking ? "Checking" : "Refresh"}
        </button>
      </header>
      {shownError && <p className="error" role="alert">{shownError}</p>}
      {tools.reports && (
        <div className="panel table-wrap">
          <table className="wide tools">
            <thead>
              <tr><th scope="col">Tool</th><th scope="col">Version</th><th scope="col">Program</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr>
            </thead>
            {present.length > 0 && <tbody>{present.map(row)}</tbody>}
            {absent.length > 0 && (
              <tbody>
                <tr><th scope="rowgroup" colSpan={4} className="apart">Not found <span className="note">Not installed, or in a place UOP does not know</span></th></tr>
                {absent.map(row)}
              </tbody>
            )}
          </table>
        </div>
      )}
    </div>
  );
}
