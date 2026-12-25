// The licenses of everything that ends up in the program, for Settings > About. They ask to be passed on with it.
// A build fails when a library has a license that is not in KNOWN. Read that license before you add it, because UOP must stay free to be sold.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
/** All of them allow a program that is sold. MPL-2.0 asks that changes to the library itself stay public, and UOP changes none. */
const KNOWN = [
  "0BSD", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "CC0-1.0", "ISC", "LLVM-exception", "MIT", "MIT-0", "MPL-2.0", "OFL-1.1",
  "Unicode-3.0", "Unlicense", "Zlib",
];
const LICENSE_FILE = /^(licen[sc]e|copying|copyright|notice|unlicen[sc]e)/i;

const mit = (holders) => `MIT License

Copyright (c) ${holders}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** `{ own, libraries, texts }`. A library names its texts by their place in `texts`, because many share one. */
export function licenses() {
  const target = process.env.TAURI_ENV_TARGET_TRIPLE || /^host: (.+)$/m.exec(run("rustc", ["-vV"]))[1];
  const libraries = [...crates(target), ...packages(), ...others(target)];
  const unknown = libraries.filter(({ license }) => !license || idsOf(license).some((id) => !KNOWN.includes(id)));
  if (unknown.length > 0) {
    throw new Error(`Check these licenses first, see scripts/licenses.mjs: ${unknown.map((l) => `${l.name} (${l.license})`).join(", ")}`);
  }
  for (const library of libraries) if (library.texts.length === 0) library.texts = standIn(library, libraries);

  const texts = [...new Set(libraries.flatMap((l) => l.texts))];
  const place = new Map(texts.map((text, i) => [text, i]));
  return {
    own: read(join(root, "LICENSE")),
    libraries: libraries
      .map(({ name, version, license, page, texts }) => ({ name, version, license, page, texts: texts.map((text) => place.get(text)) }))
      .sort((a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en")),
    texts,
  };
}

/** Only what is in the program itself, not what builds or tests it. */
function crates(target) {
  const { packages, resolve } = JSON.parse(run("cargo", [
    "metadata", "--format-version", "1", "--locked", "--filter-platform", target, "--manifest-path", join(root, "src-tauri", "Cargo.toml"),
  ]));
  const nodes = new Map(resolve.nodes.map((node) => [node.id, node]));
  const used = new Set([resolve.root]);
  // A set also visits what is added on the way.
  for (const id of used) {
    for (const { pkg, dep_kinds } of nodes.get(id).deps) if (dep_kinds.some(({ kind }) => kind === null)) used.add(pkg);
  }
  used.delete(resolve.root);
  return packages.filter(({ id }) => used.has(id)).map((p) => ({
    name: p.name,
    version: p.version,
    license: p.license,
    page: `https://crates.io/crates/${p.name}/${p.version}`,
    repository: p.repository,
    authors: p.authors.map((author) => author.replace(/\s*<.*>/, "")),
    texts: textsIn(dirname(p.manifest_path)),
  }));
}

function packages() {
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  return Object.entries(lock.packages).filter(([path, p]) => path && !p.dev && !p.optional).map(([path, p]) => ({
    name: path.replace(/^.*node_modules\//, ""),
    version: p.version,
    license: p.license,
    page: `https://www.npmjs.com/package/${path.replace(/^.*node_modules\//, "")}/v/${p.version}`,
    authors: [],
    texts: textsIn(join(root, path)),
  }));
}

/** What no list of dependencies names. */
function others(target) {
  const rust = /^release: (.+)$/m.exec(run("rustc", ["-vV"]))[1];
  const list = [{
    name: "Rust standard library", version: rust, license: "MIT OR Apache-2.0", page: "https://www.rust-lang.org", authors: [],
    texts: [mit("The Rust Project Contributors")],
  }];
  if (target.includes("windows")) {
    list.push({
      name: "Microsoft Edge WebView2 SDK", version: "", license: "BSD-3-Clause", page: "https://www.nuget.org/packages/Microsoft.Web.WebView2", authors: [],
      texts: [read(fileURLToPath(new URL("licenses/webview2.txt", import.meta.url)))],
    });
  }
  return list;
}

/** Some libraries name their license but have no text of it. */
function standIn(library, all) {
  const sibling = all.find((l) => l.texts.length > 0 && l.repository && l.repository === library.repository && l.license === library.license);
  if (sibling) return sibling.texts;
  const ids = idsOf(library.license);
  if (ids.includes("MIT")) return [mit(library.authors.join(", ") || `the authors of ${library.name}`)];
  // These two have no names in them, so the text of any other library is the same.
  const same = all.find((l) => l.texts.length === 1 && ["MPL-2.0", "Apache-2.0"].includes(l.license) && ids.includes(l.license));
  if (same) return same.texts;
  throw new Error(`${library.name} has no text for ${library.license}. Put one into scripts/licenses.mjs.`);
}

const idsOf = (license) => license.split(/[\s()/]+/).filter((id) => id && !["OR", "AND", "WITH"].includes(id));

function textsIn(folder) {
  if (!existsSync(folder)) throw new Error(`${basename(folder)} is not installed. Run npm install.`);
  const files = readdirSync(folder, { withFileTypes: true }).filter((f) => f.isFile() && LICENSE_FILE.test(f.name));
  return [...new Set(files.map((f) => read(join(folder, f.name))).filter(Boolean))];
}

/** The same text with other line ends or spaces around it is one text. */
const read = (file) => readFileSync(file, "utf8").replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").replace(/^\n+|\s+$/g, "");

const run = (program, args) => execFileSync(program, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"] });

/** For Vite: `import("virtual:licenses")` gives them. They are gathered when that is loaded, so in development only on a click. */
export function licensesPlugin() {
  const name = "virtual:licenses";
  return {
    name: "licenses",
    resolveId: (id) => (id === name ? `\0${name}` : undefined),
    load: (id) => (id === `\0${name}` ? `export default JSON.parse(${JSON.stringify(JSON.stringify(licenses()))});` : undefined),
  };
}
