import { useId, useState } from "react";
import { AI_GUIDE } from "../aiGuide";
import { useApp } from "../appState";
import { CopyButton } from "../components/CopyButton";
import { Dialog } from "../components/Dialog";
import { useAttempt } from "../useAttempt";
import { GuidePicture, ModelsPicture, ProjectsPicture, ServicesPicture } from "./welcomePictures";

const STEPS = [
  {
    Picture: ProjectsPicture,
    title: "Your projects in one place",
    text: "Add the folders you work on. UOP shows their size, the last change and what is not committed yet. Notes on how to start each one stay with it.",
  },
  {
    Picture: ModelsPicture,
    title: "AI models on your disk",
    text: "See which models you have, how much room they take, and which one Ollama, LM Studio, llama.cpp, vLLM or SGLang has in memory right now.",
  },
  {
    Picture: ServicesPicture,
    title: "Start and stop what runs here",
    text: "Launch a site, a bot or a database with one button. UOP tells you when one of them fails, and shows which program holds a port.",
  },
  {
    Picture: GuidePicture,
    title: "Let an AI fill it in",
    text: "Copy the guide into Claude, ChatGPT or another AI and say what to add. Then import what it writes: you see everything before it is added. The guide and Import are in Settings, under Data.",
  },
];

/** What UOP is for. It opens by itself once, and again from Settings. */
export function Welcome() {
  const { close } = useApp();
  const titleId = useId();
  const [step, setStep] = useState(0);
  const { error, attempt } = useAttempt();
  const { Picture, title, text } = STEPS[step]!;
  const isLast = step === STEPS.length - 1;
  return (
    <Dialog labelledBy={titleId} onClose={close}>
      <Picture />
      <div className="dialog-body">
        <div className="welcome-text" aria-live="polite">
          <h2 id={titleId}>{title}</h2>
          <p>{text}</p>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-foot">
          <div className="steps start" role="img" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
            {STEPS.map((s, i) => <i key={s.title} className={i === step ? "on" : ""} />)}
          </div>
          {step === 0 && <button type="button" className="button" onClick={close}>Skip</button>}
          {step > 0 && <button type="button" className="button" onClick={() => setStep(step - 1)}>Back</button>}
          {isLast && <CopyButton text={AI_GUIDE} label="guide for an AI" long attempt={attempt} />}
          {/* One button for both, so that it keeps the focus. */}
          <button type="button" className="button primary" data-initial-focus onClick={() => (isLast ? close() : setStep(step + 1))}>
            {isLast ? "Start" : "Next"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
