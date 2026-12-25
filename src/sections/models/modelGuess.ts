import { folderName } from "../../format";

const FORMATS: Record<string, string> = {
  gguf: "GGUF", ggml: "GGML", safetensors: "Safetensors", onnx: "ONNX", pt: "PyTorch", pth: "PyTorch",
};

/** The usual spelling of a format, or the text itself when it is not a known one. */
export const knownFormat = (format: string) => FORMATS[format.toLowerCase()] ?? format;

/** What a file name such as `qwen3-8b-Q4_K_M.gguf` says about the model. */
export function guessModel(path: string) {
  const file = folderName(path);
  const extension = /\.([a-z]+)$/i.exec(file)?.[1]?.toLowerCase() ?? "";
  const format = FORMATS[extension] ?? "";
  const name = format ? file.slice(0, -extension.length - 1) : file;
  const quantization =
    /(?:^|[-_.])(I?Q\d(?:_[A-Z0-9]+)*|BF16|F16|F32|FP16|INT[48]|[48]bit)(?=$|[-.])/i.exec(name)?.[1] ?? "";
  return { name, format, quantization };
}
