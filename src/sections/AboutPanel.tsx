import { useApp } from "../appState";
import { LicensesDialog } from "./LicensesDialog";

export function AboutPanel() {
  const { show } = useApp();
  return (
    <section className="panel">
      <h2>About</h2>
      <div className="row">
        <p className="muted grow">
          Made by Asperastra. You may use UOP for free, also for your own work, but not sell it. To sell it or to make it part of a product,
          write to <span className="mono">asperastra.dev@gmail.com</span>. UOP is built with the work of many others.
        </p>
        <button type="button" className="button" onClick={() => show(<LicensesDialog />)}>Licenses</button>
      </div>
    </section>
  );
}
