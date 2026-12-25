import { useApp, type Section } from "../../appState";
import { TOOL_NAMES, ToolsPage, toolText } from "./ToolsPage";

export const tools: Section = {
  id: "tools",
  name: "Tools",
  icon: "tools",
  Page: ToolsPage,
  homeOrder: 5,
  tile: ({ tools: { reports } }) => reports && {
    note: `${reports.filter((t) => t.state !== "notFound").length} detected`,
    body: <Versions />,
  },
};

function Versions() {
  const { tools: { reports } } = useApp();
  return (
    <ul className="lines">
      {reports?.filter((r) => r.state !== "notFound").map((report) => (
        <li key={report.tool}>
          <strong>{TOOL_NAMES[report.tool]}</strong>
          <span className={report.state === "found" ? "mono" : "muted"}>{toolText(report)}</span>
        </li>
      ))}
    </ul>
  );
}
