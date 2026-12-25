import { useApp, type Section } from "../../appState";
import { sizeText } from "../../components/Size";
import { totalSize } from "../../disk";
import { count, formatSize } from "../../format";
import { LoadedList } from "./Loaded";
import { ModelDetails } from "./ModelDetails";
import { ModelImport } from "./ModelImport";
import { ModelsPage } from "./ModelsPage";

const SHOWN = 5;

export const models: Section = {
  id: "models",
  name: "Local Models",
  icon: "models",
  Page: ModelsPage,
  note: ({ models: { items } }) => (items ? String(items.length) : ""),
  homeOrder: 4,
  tile: ({ models: { items }, entries }) => (items?.length ? {
    note: `${count(items.length, "model")}, ${formatSize(totalSize(entries.filter((e) => e.kind === "model")))}`,
    body: <><LoadedList short /><LargestModels /></>,
  } : null),
  find: ({ models: { items }, show }) => (items ?? []).map((m) => ({
    key: m.id,
    name: m.name,
    detail: [m.quantization, m.format].filter(Boolean).join(", "),
    words: `${m.types.join(" ")} ${m.path}`,
    open: () => show(<ModelDetails id={m.id} />),
  })),
  start: {
    label: "Import models",
    dialog: () => <ModelImport />,
    hasEntries: ({ models: { items } }) => (items?.length ?? 0) > 0,
  },
  problems: ({ models: { error, load } }) => [{ file: "models", error, onFixed: load }],
};

function LargestModels() {
  const { models: { items }, measurements, show } = useApp();
  const size = (id: string) => measurements.of("model", id)?.sizeBytes ?? 0;
  const largest = [...(items ?? [])].sort((a, b) => size(b.id) - size(a.id)).slice(0, SHOWN);
  return (
    <ul className="recent plain">
      {largest.map((model) => (
        <li key={model.id}>
          <button type="button" onClick={() => show(<ModelDetails id={model.id} />)}>
            <strong className="truncate">{model.name}</strong>
            {/* The same model is often there in several of them. */}
            <span className="muted">{model.quantization || model.format}</span>
            <span className="mono">{sizeText(measurements.of("model", model.id))}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
