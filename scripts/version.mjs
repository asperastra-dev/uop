// The version of UOP is in several files. This changes or compares all of them.
//   node scripts/version.mjs set 0.2.0
//   node scripts/version.mjs check          the files agree and CHANGELOG.md tells what is new
//   node scripts/version.mjs check v0.2.0   the same for a release: the tag fits and updates are set up
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { notesFor } from "./notes.mjs";

const root = new URL("../", import.meta.url);
/** Each pattern has the version as its second group. */
const PLACES = [
  ["package.json", /(^\s*"version": ")([^"]+)/m],
  ["package-lock.json", /(^\{\s*"name": "uop",\s*"version": ")([^"]+)/],
  ["package-lock.json", /("": \{\s*"name": "uop",\s*"version": ")([^"]+)/],
  ["src-tauri/tauri.conf.json", /(^\s*"version": ")([^"]+)/m],
  ["src-tauri/Cargo.toml", /(^version = ")([^"]+)/m],
  ["src-tauri/Cargo.lock", /(^name = "uop"\r?\nversion = ")([^"]+)/m],
];
const read = (file) => readFileSync(new URL(file, root), "utf8");

function fail(problems) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}

function set(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) fail(["Give the version as three numbers, such as 0.2.0."]);
  for (const [file, pattern] of PLACES) {
    writeFileSync(new URL(file, root), read(file).replace(pattern, (_, before) => before + version));
  }
  console.log(`UOP is ${version} everywhere now. Tell what is new in CHANGELOG.md.`);
}

function check(tag) {
  const found = PLACES.map(([file, pattern]) => [file, read(file).match(pattern)?.[2]]);
  const version = found[0][1];
  const problems = found.filter(([, v]) => v !== version).map(([file, v]) => `${file} has version ${v}, but package.json has ${version}.`);
  if (!notesFor(version)) problems.push(`CHANGELOG.md has nothing about ${version}.`);
  if (tag !== undefined) {
    if (tag !== `v${version}`) problems.push(`The tag is ${tag}, but the version is ${version}.`);
    const { pubkey, endpoints } = JSON.parse(read("src-tauri/tauri.conf.json")).plugins.updater;
    if (!pubkey || endpoints.length === 0) {
      problems.push("Updates are not set up: put pubkey and endpoints into src-tauri/tauri.conf.json. Whoever installs this release would never get the next one.");
    }
  }
  if (problems.length > 0) fail(problems);
  console.log(`Version ${version} is fine.`);
}

const [command, argument] = process.argv.slice(2);
if (command === "set") set(argument);
else if (command === "check") check(argument);
else fail([`Use ${fileURLToPath(import.meta.url)} set <version> or check [tag].`]);
