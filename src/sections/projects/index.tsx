import { useApp, type Section } from "../../appState";
import { Cover } from "../../components/Cover";
import { api } from "../../api";
import { modifiedText } from "../../components/Size";
import { shortLink, shortPath } from "../../format";
import { ProjectDetails } from "./ProjectDetails";
import { ProjectImport } from "./ProjectImport";
import { ProjectsPage } from "./ProjectsPage";
import { inOrder } from "./projectOrder";

const SHOWN = 5;

export const projects: Section = {
  id: "projects",
  name: "Projects",
  icon: "projects",
  Page: ProjectsPage,
  note: ({ projects: { items } }) => (items ? String(items.length) : ""),
  homeOrder: 3,
  tile: ({ projects: { items } }) => (items?.length ? { note: "Recently modified", body: <RecentProjects /> } : null),
  find: ({ projects: { items }, show, close }) => (items ?? []).flatMap((p) => {
    const open = () => show(<ProjectDetails id={p.id} />);
    return [
      { key: p.id, name: p.name, detail: shortPath(p.path), words: p.path, open },
      ...p.links.map(({ name, url }, i) => ({
        // If it does not open, the card is where to see and correct it.
        key: `${p.id} link ${i}`, name, detail: `${p.name} · ${shortLink(url)}`, open: () => void api.openProjectLink(p.id, url).then(close, open),
      })),
      ...p.commands.map((command, i) => ({ key: `${p.id} command ${i}`, name: command, detail: p.name, open })),
    ];
  }),
  start: {
    label: "Import projects",
    dialog: () => <ProjectImport />,
    hasEntries: ({ projects: { items } }) => (items?.length ?? 0) > 0,
  },
  problems: ({ projects: { error, load } }) => [{ file: "projects", error, onFixed: load }],
};

function RecentProjects() {
  const { projects: { items }, measurements, coverOf, show } = useApp();
  const recent = inOrder("recent", items ?? [], measurements).slice(0, SHOWN);
  return (
    <ul className="recent">
      {recent.map((project) => (
        <li key={project.id}>
          <button type="button" onClick={() => show(<ProjectDetails id={project.id} />)}>
            <span className="thumb"><Cover name={project.name} src={coverOf(project)} /></span>
            <strong className="truncate">{project.name}</strong>
            <span className="muted">{modifiedText(measurements.of("project", project.id))}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
