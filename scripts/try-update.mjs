// Tries an update on this computer, without GitHub: builds this version and the next one, signs them with a key made for
// this, and offers the next one on a local address. The program is called "UOP Update Test" and has its own data, so an
// installed UOP is not touched. On Windows, quit the UOP from npm run build:app first, because its file is in the way.
//   npm run try-update
//   npm run try-update -- --new-license   the next one has other terms, which have to be accepted
import { spawnSync } from "node:child_process";
import { createReadStream, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = 8777;
const root = fileURLToPath(new URL("../", import.meta.url));
const target = join(root, "src-tauri", "target");
const work = join(target, "try-update");
const [bundles, folder, pattern, updates] = {
  win32: ["nsis", "nsis", /-setup\.exe$/, "windows"],
  linux: ["appimage", "appimage", /\.AppImage$/, "linux"],
  darwin: ["app", "macos", /\.app\.tar\.gz$/, "darwin"],
}[process.platform];
const arch = { x64: "x86_64", arm64: "aarch64" }[process.arch];

function tauri(args, env = {}) {
  const cli = join(root, "node_modules", "@tauri-apps", "cli", "tauri.js");
  const { status } = spawnSync(process.execPath, [cli, ...args], { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });
  if (status !== 0) throw new Error(`tauri ${args[0]} did not work.`);
}

const now = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const next = now.replace(/\d+$/, (patch) => Number(patch) + 1);

rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const key = join(work, "test.key");
tauri(["signer", "generate", "--ci", "-w", key]);
const signing = { TAURI_SIGNING_PRIVATE_KEY: readFileSync(key, "utf8"), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "" };

/** What npm run build:app and npm run tauri build made. The test builds would remove it. */
const OWN = [join(target, "release", process.platform === "win32" ? "uop.exe" : "uop"), join(target, "release", "bundle")];
const asideOf = (path) => `${path}.before-try-update`;

function setAside() {
  // Left by a try that was interrupted. What was built since then is newer and stays.
  for (const path of OWN) {
    if (!existsSync(asideOf(path))) continue;
    fill(asideOf(path), path);
    rmSync(asideOf(path), { recursive: true, force: true });
  }
  const [program, installers] = OWN;
  // A copy, because Cargo has the same file under a second name and may write into it.
  if (existsSync(program)) copyFileSync(program, asideOf(program));
  if (existsSync(installers)) renameSync(installers, asideOf(installers));
}

/** Moves what is missing in the other place, and leaves what is there. */
function fill(from, to) {
  if (!existsSync(to)) renameSync(from, to);
  else if (lstatSync(from).isDirectory()) for (const name of readdirSync(from)) fill(join(from, name), join(to, name));
}

/** After the builds, when only the test's own files are in the way. */
function putBack() {
  for (const path of OWN) {
    if (!existsSync(asideOf(path))) continue;
    rmSync(path, { recursive: true, force: true });
    renameSync(asideOf(path), path);
  }
}

/** Builds one version and gives the path of its file. */
function build(version) {
  const config = join(work, `${version}.json`);
  writeFileSync(config, JSON.stringify({
    version,
    productName: "UOP Update Test",
    mainBinaryName: "uop-update-test",
    identifier: "app.uop.desktop.update-test",
    bundle: { createUpdaterArtifacts: true },
    plugins: {
      updater: {
        pubkey: readFileSync(`${key}.pub`, "utf8"),
        endpoints: [`http://127.0.0.1:${PORT}/releases/latest/download/latest.json`],
        dangerousInsecureTransportProtocol: true,
      },
    },
  }));
  const made = join(target, "release", "bundle", folder);
  rmSync(made, { recursive: true, force: true });
  tauri(["build", "--bundles", bundles, "--config", config], signing);
  const name = readdirSync(made).find((n) => pattern.test(n));
  const file = join(work, `${version}-${name.replaceAll(" ", "-")}`);
  copyFileSync(join(made, name), file);
  copyFileSync(join(made, `${name}.sig`), `${file}.sig`);
  return file;
}

let first, second;
setAside();
try {
  first = build(now);
  second = build(next);
} finally {
  putBack();
}

const license = readFileSync(join(root, "LICENSE"), "utf8") + (process.argv.includes("--new-license") ? "\nThis line is only a test of new terms.\n" : "");
const latest = JSON.stringify({
  version: next,
  notes: "This is only a test. After it, Settings shows the new version.",
  license,
  platforms: { [`${updates}-${arch}`]: { signature: readFileSync(`${second}.sig`, "utf8"), url: `http://127.0.0.1:${PORT}/update` } },
});

createServer((request, response) => {
  const isFile = request.url === "/update";
  if (!isFile && !request.url.endsWith("/latest.json")) return response.writeHead(404).end();
  console.log(isFile ? "The update is being downloaded." : "UOP asked for the latest version.");
  if (!isFile) return response.end(latest);
  response.writeHead(200, { "content-length": statSync(second).size });
  createReadStream(second).pipe(response);
}).listen(PORT, "127.0.0.1", () => {
  console.log(`
Ready. Leave this window open and
1. open ${first}
2. start UOP Update Test and wait ten seconds
3. press "Update to ${next}" above Settings, then the button that installs it
Then Settings > Updates shows ${next}. To see UOP without a server, press Ctrl+C here and then "Check now" there.
Afterwards uninstall UOP Update Test like any other program.`);
});
