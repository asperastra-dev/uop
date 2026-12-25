import type { LoadedModel } from "../../api";
import { useApp } from "../../appState";
import { StatusLamp } from "../../components/StatusLamp";
import { formatSize } from "../../format";
import { ModelDetails } from "./ModelDetails";

/** Such as "5.6 GB of memory, all on the GPU". Empty when the server does not tell. */
export function memoryText({ memoryBytes, gpuBytes }: LoadedModel): string {
  if (memoryBytes === null) return "";
  const size = `${formatSize(memoryBytes)} of memory`;
  if (gpuBytes === null) return size;
  if (gpuBytes === 0) return `${size}, none on the GPU`;
  return gpuBytes >= memoryBytes ? `${size}, all on the GPU` : `${size}, ${formatSize(gpuBytes)} on the GPU`;
}

/** Marks a model that is in memory. Shows nothing for the others. */
export function LoadedMark({ id }: { id: string }) {
  const { loaded } = useApp();
  const servers = [...new Set(loaded.of(id).map((m) => m.runtime))];
  if (servers.length === 0) return null;
  return <div className="loaded-mark"><StatusLamp lamp="on" />Loaded in {servers.join(" and ")}</div>;
}

/** Everything in memory, also what is not saved in UOP. `short` is for a narrow place. */
export function LoadedList({ short = false }: { short?: boolean }) {
  const { loaded, models, show } = useApp();
  if (loaded.items.length === 0) return null;
  return (
    <ul className="lines loaded" aria-label="Loaded now">
      {loaded.items.map((m) => {
        const saved = models.items?.find(({ id }) => id === m.modelId);
        // The same model is often there in several quantizations.
        const facts = short
          ? [m.runtime, m.memoryBytes !== null && formatSize(m.memoryBytes)]
          : [saved?.quantization, memoryText(m), `${m.runtime}, port ${m.port}`];
        return (
          <li key={`${m.port} ${m.name}`}>
            <StatusLamp lamp="on" />
            {saved
              ? <button type="button" className="name truncate" onClick={() => show(<ModelDetails id={saved.id} />)}>{saved.name}</button>
              : <strong className="truncate">{m.name}</strong>}
            <span className="muted">{facts.filter(Boolean).join(" · ")}</span>
          </li>
        );
      })}
    </ul>
  );
}
