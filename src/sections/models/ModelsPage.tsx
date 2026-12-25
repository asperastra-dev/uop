import { useState } from "react";
import { api, type Model } from "../../api";
import { useApp } from "../../appState";
import { modifiedText, sizeText } from "../../components/Size";
import { useSort } from "../../components/SortHeader";
import { useAttempt } from "../../useAttempt";
import { LoadedList, LoadedMark } from "./Loaded";
import { ModelDetails } from "./ModelDetails";
import { ModelForm } from "./ModelForm";
import { ModelImport } from "./ModelImport";

/** The date of a file is usually the day it was downloaded. */
type Column = "name" | "size" | "date";

export function ModelsPage() {
  const { models, measurements, loaded, show } = useApp();
  const onAdd = () => show(<ModelForm />);
  const onImport = () => show(<ModelImport />);
  const [query, setQuery] = useState("");
  const { error, attempt } = useAttempt();
  const items = models.items ?? [];
  const needle = query.trim().toLocaleLowerCase();
  const { header, sorted } = useSort<Column>({ by: "size", down: true }, ["size", "date"]);
  const of = (m: Model) => measurements.of("model", m.id);
  const matching = items.filter((m) =>
    [m.name, m.path, m.quantization, m.format, ...m.types].join("\n").toLocaleLowerCase().includes(needle));
  const shown = sorted(matching, (by, a, b) => {
    if (by === "name") return a.name.localeCompare(b.name);
    if (by === "size") return (of(a)?.sizeBytes ?? 0) - (of(b)?.sizeBytes ?? 0);
    return (of(a)?.modifiedAt ?? 0) - (of(b)?.modifiedAt ?? 0);
  });

  return (
    <div className="page">
      <header className="page-head">
        <h1>Local Models</h1>
        {items.length > 0 && (
          <div className="actions">
            <input type="search" className="input search" aria-label="Search models" placeholder="Search models"
              value={query} onChange={(e) => setQuery(e.target.value)} />
            <button type="button" className="button" disabled={measurements.busy}
              onClick={() => void measurements.measure(items.map(({ id }) => ({ kind: "model", id })))}>Refresh</button>
            <button type="button" className="button" onClick={onImport}>Import from folder</button>
            <button type="button" className="button primary" onClick={onAdd}>Add model</button>
          </div>
        )}
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {loaded.items.length > 0 && (
        <section className="panel" aria-labelledby="loaded-now">
          <h2 id="loaded-now">Loaded now</h2>
          <LoadedList />
        </section>
      )}
      {models.items && items.length === 0 && (
        <div className="panel empty">
          <h2>No models yet</h2>
          <p>Add a model file or folder to keep track of its size, type and quantization.</p>
          <div className="actions">
            <button type="button" className="button primary" onClick={onImport}>Import from folder</button>
            <button type="button" className="button" onClick={onAdd}>Add model</button>
          </div>
        </div>
      )}
      {items.length > 0 && shown.length === 0 && <p className="muted">No model matches “{query.trim()}”.</p>}
      {shown.length > 0 && (
        <div className="panel table-wrap">
          <table className="wide">
            <thead>
              <tr>{header("name", "Model")}<th scope="col">Type</th><th scope="col">Quantization</th>{header("size", "Size")}{header("date", "File date")}
                <th scope="col" className="end">Actions</th></tr>
            </thead>
            <tbody>
              {shown.map((model) => {
                const m = of(model);
                const missing = m?.status === "missing";
                return (
                  <tr key={model.id}>
                    <th scope="row">
                      <button type="button" className="name truncate" onClick={() => show(<ModelDetails id={model.id} />)}>{model.name}</button>
                      <div className="path mono truncate" title={model.path}>{model.path}</div>
                      <LoadedMark id={model.id} />
                    </th>
                    <td>{model.types.length > 0 ? <ul className="tags">{model.types.map((t) => <li key={t}>{t}</li>)}</ul> : <span className="muted">Not set</span>}</td>
                    <td className={model.quantization ? "mono" : "muted"}>{model.quantization || "Unknown"}</td>
                    <td className={`size ${missing ? "error" : "mono"}`}>{sizeText(m)}</td>
                    <td className="size muted">{!missing && modifiedText(m)}</td>
                    <td><div className="actions end">
                      <button type="button" className="button" disabled={missing} aria-label={`Open the folder of ${model.name}`}
                        onClick={() => void attempt(() => api.openModelFolder(model.id))}>Open Folder</button>
                    </div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
