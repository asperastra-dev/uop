import { api, type ProjectInput } from "../../api";
import { useApp } from "../../appState";
import { ImportForm } from "../../components/ImportForm";
import { folderName } from "../../format";

export function ProjectImport() {
  const { projects, close } = useApp();
  return (
    <ImportForm<ProjectInput> noun="project" saved={(projects.items ?? []).map((p) => p.path)}
      onSave={(input) => projects.save(null, input)} onClose={close}
      hint="Choose the folder where you keep your projects. UOP looks up to three levels deep."
      search={async (folder) => {
        const found = await api.findProjects(folder);
        return {
          ...found,
          items: found.items.map(({ path, kind }) => {
            const name = folderName(path) || path;
            return { name, path, note: kind ?? "Folder", likely: kind !== null, input: { name, path, launchGuide: "", links: [], commands: [], cover: { kind: "keep" } } };
          }),
        };
      }} />
  );
}
