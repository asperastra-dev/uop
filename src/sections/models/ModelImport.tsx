import { useEffect, useState } from "react";
import { api, type ModelInput, type Place } from "../../api";
import { useApp } from "../../appState";
import { ImportForm } from "../../components/ImportForm";
import { formatSize } from "../../format";
import { guessModel, knownFormat } from "./modelGuess";

export function ModelImport() {
  const { models, close } = useApp();
  const [places, setPlaces] = useState<Place[]>([]);
  // These are shortcuts. Without them a folder can still be chosen.
  useEffect(() => void api.modelPlaces().then(setPlaces, () => {}), []);
  return (
    <ImportForm<ModelInput> noun="model" places={places} saved={(models.items ?? []).map((m) => m.path)}
      onSave={(input) => models.save(null, input)} onClose={close}
      hint="Choose a folder with model files. UOP also reads the folders of Ollama, LM Studio and Hugging Face."
      search={async (folder) => {
        const found = await api.findModels(folder);
        return {
          ...found,
          items: found.items.map((model) => {
            const guess = guessModel(model.path);
            const name = model.name || guess.name;
            const quantization = model.quantization || guess.quantization;
            const format = knownFormat(model.format) || guess.format;
            const note = [quantization, model.sizeBytes === null ? format : formatSize(model.sizeBytes)].filter(Boolean).join(", ");
            return { name, path: model.path, note: note || "Folder", likely: true, input: { name, path: model.path, types: [], quantization, format } };
          }),
        };
      }} />
  );
}
