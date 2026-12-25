import { expect, test } from "vitest";
import { joinArgs, splitArgs } from "./sections/services/commandLine";
import { formatEnv, parseEnv } from "./sections/services/envText";
import { stripAnsi } from "./format";
import { guessModel } from "./sections/models/modelGuess";
import { hasOverlap } from "./overlap";
import { serviceAt, serviceFrom } from "./sections/services/portService";

test("arguments split like in a terminal and survive a round trip", () => {
  expect(splitArgs(`run dev --name="two words" 'say "hi"' C:\\dev ""`)).toEqual(
    ["run", "dev", "--name=two words", 'say "hi"', "C:\\dev", ""],
  );
  for (const args of [[], [""], ["a b", "it's", 'say "hi"', `both ' and "`, "C:\\a b\\"]]) {
    expect(splitArgs(joinArgs(args))).toEqual(args);
  }
  expect(() => splitArgs('open "quote')).toThrow("without a matching one");
});

test("a model file name fills in what it says", () => {
  expect(guessModel("D:\\models\\qwen3-8b-instruct-Q4_K_M.gguf")).toEqual(
    { name: "qwen3-8b-instruct-Q4_K_M", format: "GGUF", quantization: "Q4_K_M" },
  );
  expect(guessModel("/m/llama-3.2-3b.fp16.safetensors")).toMatchObject({ format: "Safetensors", quantization: "fp16" });
  expect(guessModel("/m/Qwen2.5-7B")).toEqual({ name: "Qwen2.5-7B", format: "", quantization: "" });
});

test("overlap means the same folder or one inside another", () => {
  expect(hasOverlap(["C:\\Dev\\app", "c:\\dev\\App\\models\\x.gguf"])).toBe(true);
  expect(hasOverlap(["/dev/app", "/dev/app-two", "/dev/App"])).toBe(false);
});

test("variables read like a .env file and survive a round trip", () => {
  expect(parseEnv('# web\n\nPORT=3000\r\nURL = http://x/?a=b\nNAME="two words "\nEMPTY=')).toEqual([
    { name: "PORT", value: "3000" }, { name: "URL", value: "http://x/?a=b" },
    { name: "NAME", value: "two words " }, { name: "EMPTY", value: "" },
  ]);
  const env = [" x", '"quoted"', "it's", "'", "a # b"].map((value, i) => ({ name: `V${i}`, value }));
  expect(parseEnv(formatEnv(env))).toEqual(env);
  expect(() => parseEnv("PORT 3000")).toThrow("NAME=value");
});

test("terminal colours are removed", () => {
  expect(stripAnsi("\u001b[32m➜\u001b[0m Local:\r\nready")).toBe("➜ Local:\nready");
});

test("a port gets an address that leads to it", () => {
  const addressOf = (address: string, protocol: "http" | "tcp" = "http") =>
    serviceFrom({ port: 5432, address, pid: null, processName: null }, { protocol, program: null, args: [], folder: null }, []).address;
  expect(addressOf("127.0.0.1", "tcp")).toBe("tcp://localhost:5432");
  expect(addressOf("::")).toBe("http://localhost:5432");
  expect(addressOf("127.0.0.2")).toBe("http://127.0.0.2:5432");
  expect(addressOf("fe80::1")).toBe("http://[fe80::1]:5432");

  const saved = { id: "1", name: "DB", projectId: null, address: "tcp://localhost:5432", launch: null };
  const at = (address: string) => serviceAt({ port: 5432, address, pid: null, processName: null }, [saved]);
  expect(at("0.0.0.0")).toBe(saved);
  expect(at("127.0.0.2")).toBeUndefined();
});

test("no two files differ only in case or extension", () => {
  // Windows and macOS would take `./App` for either of App.tsx and app.ts.
  const names = Object.keys(import.meta.glob("./**/*.{ts,tsx}")).map((f) => f.toLowerCase().replace(/\.tsx?$/, ""));
  expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
});
