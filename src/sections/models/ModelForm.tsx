import { useState } from "react";
import { pickFile, pickFolder, type Model, type ModelInput } from "../../api";
import { useApp } from "../../appState";
import { FormDialog } from "../../components/FormDialog";
import { guessModel } from "./modelGuess";
import { useAttempt } from "../../useAttempt";

const TYPES = ["Chat", "Code", "Vision", "Embeddings", "Image", "Audio"];

/** Adds a model, or edits the one it is given. */
export function ModelForm({ model }: { model?: Model }) {
  const { models, close } = useApp();
  const [input, setInput] = useState<ModelInput>({
    name: model?.name ?? "",
    path: model?.path ?? "",
    types: model?.types ?? [],
    quantization: model?.quantization ?? "",
    format: model?.format ?? "",
  });
  const { error, attempt } = useAttempt();
  const set = (change: Partial<ModelInput>) => setInput((all) => ({ ...all, ...change }));

  const choose = (pick: () => Promise<string | null>) => attempt(async () => {
    const path = await pick();
    if (!path) return;
    const guess = guessModel(path);
    // Fill the gaps only. What someone typed is never replaced.
    setInput((all) => ({
      ...all,
      path,
      name: all.name || guess.name,
      format: all.format || guess.format,
      quantization: all.quantization || guess.quantization,
    }));
  });

  // Types saved by hand or by another build stay on offer.
  const types = [...TYPES, ...input.types.filter((t) => !TYPES.includes(t))];

  return (
    <FormDialog title={model ? "Edit model" : "Add model"} submitLabel={model ? "Save" : "Add model"}
      onSubmit={() => models.save(model?.id ?? null, { ...input, path: input.path.trim() })} onClose={close} error={error}>
      <div className="field">
        <label htmlFor="model-path">File or folder</label>
        <input id="model-path" className="input" value={input.path} required spellCheck={false}
          onChange={(e) => set({ path: e.target.value })} />
        <div className="row">
          <button type="button" className="button" onClick={() => void choose(() => pickFile("Choose a model file", input.path || undefined))}>Choose file</button>
          <button type="button" className="button" onClick={() => void choose(() => pickFolder("Choose a model folder", input.path || undefined))}>Choose folder</button>
        </div>
      </div>
      <div className="field">
        <label htmlFor="model-name">Name</label>
        <input id="model-name" className="input" value={input.name} required onChange={(e) => set({ name: e.target.value })} />
      </div>
      <div className="field" role="group" aria-labelledby="model-types">
        <span className="label" id="model-types">Type</span>
        <div className="choices">
          {types.map((type) => (
            <label className="choice small" key={type}>
              <input type="checkbox" checked={input.types.includes(type)} onChange={(e) =>
                set({ types: e.target.checked ? [...input.types, type] : input.types.filter((t) => t !== type) })} />
              {type}
            </label>
          ))}
        </div>
      </div>
      <div className="row pair">
        <div className="field grow">
          <label htmlFor="model-quantization">Quantization</label>
          <input id="model-quantization" className="input" value={input.quantization} placeholder="Unknown" spellCheck={false}
            onChange={(e) => set({ quantization: e.target.value })} />
        </div>
        <div className="field grow">
          <label htmlFor="model-format">Format</label>
          <input id="model-format" className="input" value={input.format} placeholder="GGUF" spellCheck={false}
            onChange={(e) => set({ format: e.target.value })} />
        </div>
      </div>
    </FormDialog>
  );
}
