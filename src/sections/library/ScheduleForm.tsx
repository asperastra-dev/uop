import { useEffect, useState } from "react";
import { api, type Item } from "../../api";
import { useApp } from "../../appState";
import { FormDialog } from "../../components/FormDialog";
import { useAttempt } from "../../useAttempt";
import { describe } from "./entryText";

const USUAL_MINUTES = 30;
const LOOK_EVERY_MS = 2000;

/** Makes a task in LLM Scheduler, which finds the time for it. */
export function ScheduleForm({ item }: { item: Item }) {
  const { library, projects, services, close } = useApp();
  const [minutes, setMinutes] = useState(String(item.minutes ?? USUAL_MINUTES));
  const [notBefore, setNotBefore] = useState("");
  const [deadline, setDeadline] = useState("");
  const [running, setRunning] = useState<boolean | null>(null);
  const { error, attempt } = useAttempt();
  const description = describe(item, projects.items?.find((p) => p.id === item.projectId)?.name);
  const service = services.items?.find((s) => s.launch && /llm\s*scheduler/i.test(s.name));

  // Goes on looking, so the form is ready as soon as LLM Scheduler is.
  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      const answer = await api.schedulerRunning().catch(() => false);
      if (closed) return;
      setRunning(answer);
      timer = setTimeout(() => void look(), LOOK_EVERY_MS);
    };
    void look();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, []);

  const submit = async () => {
    if (notBefore && deadline && deadline < notBefore) throw new Error("The last day is before the first one.");
    await library.schedule(item.id, {
      description, minutes: Number(minutes), notBefore: notBefore || null, deadline: deadline || null,
    });
  };
  const launching = service && (services.busy(service.id) === "launching" || services.lastLaunch(service.id)?.outcome === "running");

  return (
    <FormDialog title="Send to LLM Scheduler" submitLabel="Send" disabled={!running} onSubmit={submit} onClose={close} error={error}>
      {running === false && (
        <div className="notice" role="status">
          <p>{launching ? "LLM Scheduler is starting." : "LLM Scheduler is not running. Start it to go on."}</p>
          {service && !launching && (
            <button type="button" className="button" onClick={() => void attempt(() => services.launch(service.id))}>Launch</button>
          )}
        </div>
      )}
      <div className="field">
        <label htmlFor="schedule-minutes">Minutes it takes</label>
        <input id="schedule-minutes" className="input" type="number" min={1} max={1440} required value={minutes}
          onChange={(e) => setMinutes(e.target.value)} />
      </div>
      <div className="row pair">
        <div className="field grow">
          <label htmlFor="schedule-first">Not before</label>
          <input id="schedule-first" className="input" type="date" value={notBefore} onChange={(e) => setNotBefore(e.target.value)} />
        </div>
        <div className="field grow">
          <label htmlFor="schedule-last">Last day</label>
          <input id="schedule-last" className="input" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <span className="label">What it gets</span>
        <p className="output">{[item.title, description].filter(Boolean).join("\n")}</p>
        <p className="muted">It becomes a task without a time. If LLM Scheduler uses a cloud model, its provider sees this text.</p>
      </div>
    </FormDialog>
  );
}
