import { useEffect } from "react";
import { api } from "../../api";
import { useApp } from "../../appState";
import { DetailsDialog } from "../../components/DetailsDialog";
import { modifiedText, sizeText } from "../../components/Size";
import { useAttempt } from "../../useAttempt";
import { memoryText } from "./Loaded";
import { ModelForm } from "./ModelForm";

export function ModelDetails({ id }: { id: string }) {
  const { models, measurements, loaded, show, close } = useApp();
  const { error, attempt } = useAttempt();
  const { refresh } = loaded;
  // The search opens this over any page, also where nobody watches what is loaded.
  useEffect(() => void refresh(), [refresh]);
  const model = models.items?.find((m) => m.id === id);
  if (!model) return null;
  const measurement = measurements.of("model", id);
  const remove = async () => {
    await models.remove(id);
    close();
  };
  return (
    <DetailsDialog title={model.name} error={error} onEdit={() => show(<ModelForm model={model} />)} onRemove={remove} onClose={close}
      removeQuestion={`Remove ${model.name} from UOP? The model files stay on disk.`}
      actions={
        <button type="button" className="button primary"
          onClick={() => void attempt(() => api.openModelFolder(model.id))}>Open Folder</button>
      }>
      <dl className="facts">
        {loaded.of(id).map((m) => (
          <div key={`${m.port} ${m.name}`}>
            <dt>Loaded in</dt>
            <dd>{m.runtime}, port {m.port}{m.memoryBytes !== null && <div className="muted">{memoryText(m)}</div>}</dd>
          </div>
        ))}
        <div><dt>Path</dt><dd className="mono">{model.path}</dd></div>
        <div><dt>Size</dt><dd>{sizeText(measurement)}</dd></div>
        <div><dt>Modified</dt><dd>{modifiedText(measurement)}</dd></div>
        <div><dt>Type</dt><dd>{model.types.join(", ") || "Not set"}</dd></div>
        <div><dt>Quantization</dt><dd>{model.quantization || "Unknown"}</dd></div>
        <div><dt>Format</dt><dd>{model.format || "Unknown"}</dd></div>
      </dl>
    </DetailsDialog>
  );
}
