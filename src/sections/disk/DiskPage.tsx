import { useApp } from "../../appState";
import { DiskSummary } from "../../components/DiskSummary";
import { Meter, sizeText } from "../../components/Size";
import { useSort } from "../../components/SortHeader";
import type { DiskEntry } from "../../disk";
import { formatDate } from "../../format";
import { hasOverlap } from "../../overlap";
import { ModelForm } from "../models/ModelForm";
import { ProjectForm } from "../projects/ProjectForm";

type Column = "name" | "kind" | "size";

export function DiskPage() {
  const { projects, models, entries, measurements, show } = useApp();
  const loaded = projects.items !== null && models.items !== null;
  const { header, sorted } = useSort<Column>({ by: "size", down: true }, ["size"]);
  const sizeOf = (e: DiskEntry) => e.m?.sizeBytes ?? 0;
  const largest = Math.max(1, ...entries.map(sizeOf));
  const rows = sorted(entries, (by, a, b) => (by === "size" ? sizeOf(a) - sizeOf(b) : a[by].localeCompare(b[by])));

  return (
    <div className="page">
      <header className="page-head">
        <h1>Disk Usage</h1>
        {entries.length > 0 && (
          <div className="actions">
            {measurements.measuredAt && !measurements.busy && (
              <span className="muted">Measured {formatDate(measurements.measuredAt).toLowerCase()}</span>
            )}
            <button type="button" className="button" disabled={measurements.busy}
              onClick={() => void measurements.measure(entries.map(({ kind, id }) => ({ kind, id })))}>
              Measure again
            </button>
          </div>
        )}
      </header>
      {loaded && entries.length === 0 && (
        <div className="panel empty">
          <h2>Nothing to measure yet</h2>
          <p>UOP measures the projects and models you add.</p>
          <div className="actions">
            <button type="button" className="button primary" onClick={() => show(<ProjectForm />)}>Add project</button>
            <button type="button" className="button" onClick={() => show(<ModelForm />)}>Add model</button>
          </div>
        </div>
      )}
      {entries.length > 0 && (
        <>
          <section className="panel" aria-label="Total">
            <DiskSummary entries={entries} measurements={measurements} />
            {hasOverlap(entries.map((e) => e.path)) && (
              <p className="muted">Some entries lie inside others, so the total counts their files more than once.</p>
            )}
          </section>
          <div className="panel table-wrap">
            <table className="wide">
              <thead>
                <tr>{header("name", "Name")}{header("kind", "Kind")}<th scope="col">Compared to the largest</th>{header("size", "Size")}</tr>
              </thead>
              <tbody>
                {rows.map(({ kind, id, name, path, m }) => {
                  const again = m && measurements.isPending(kind, id);
                  return (
                    <tr key={id}>
                      <th scope="row">
                        <div className="truncate">{name}</div>
                        <div className="path mono truncate" title={path}>{path}</div>
                      </th>
                      <td className="muted">{kind === "project" ? "Project" : "Model"}</td>
                      <td style={{ width: "32%" }}><Meter value={m?.sizeBytes ?? 0} max={largest} /></td>
                      <td style={{ width: 190 }}>
                        <span className={m?.status === "missing" ? "error" : "mono"}>{sizeText(m)}</span>
                        {again && <div className="muted">Earlier value, measuring</div>}
                        {!again && m?.status === "incomplete" && <div className="muted">Some files could not be read</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
