// Puts what the builds made into one folder for a release, with latest.json, which tells installed copies of UOP about it.
//   node scripts/collect-release.mjs <folder with one folder per build> <new folder> <address of the repository>
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { notesFor } from "./notes.mjs";

const [from, to, repository] = process.argv.slice(2);
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

/** The folder of a build, the file in it that updates UOP, its name in the release and the systems it is for.
 *  The name without a kind of package is what a copy asks for that was not installed. It only learns that there is a new version. */
const UPDATES = [
  ["windows", /-setup\.exe$/, null, ["windows-x86_64-nsis", "windows-x86_64"]],
  ["linux", /\.AppImage$/, null, ["linux-x86_64-appimage", "linux-x86_64"]],
  ["linux", /\.deb$/, null, ["linux-x86_64-deb"]],
  ["macos-arm", /\.app\.tar\.gz$/, `UOP_${version}_aarch64.app.tar.gz`, ["darwin-aarch64-app", "darwin-aarch64"]],
  ["macos-intel", /\.app\.tar\.gz$/, `UOP_${version}_x64.app.tar.gz`, ["darwin-x86_64-app", "darwin-x86_64"]],
];
/** What people download on macOS. It cannot update UOP. */
const IMAGES = [["macos-arm", /\.dmg$/], ["macos-intel", /\.dmg$/]];

function find(build, pattern) {
  const names = readdirSync(join(from, build), { recursive: true }).filter((name) => pattern.test(name));
  if (names.length !== 1) throw new Error(`${build} should have one file like ${pattern}, but has ${names.length}.`);
  return join(from, build, names[0]);
}

mkdirSync(to);
const platforms = {};
for (const [build, pattern, newName, targets] of UPDATES) {
  const file = find(build, pattern);
  const name = newName ?? basename(file);
  copyFileSync(file, join(to, name));
  const entry = {
    signature: readFileSync(`${file}.sig`, "utf8").trim(),
    url: `${repository}/releases/download/v${version}/${name}`,
  };
  for (const target of targets) platforms[target] = entry;
}
for (const [build, pattern] of IMAGES) {
  const file = find(build, pattern);
  copyFileSync(file, join(to, basename(file)));
}
// UOP asks the user to accept the terms when they are not those of the installed version.
const license = readFileSync(new URL("../LICENSE", import.meta.url), "utf8");
const latest = { version, notes: notesFor(version), license, pub_date: new Date().toISOString(), platforms };
writeFileSync(join(to, "latest.json"), JSON.stringify(latest, null, 2));
console.log(readdirSync(to).join("\n"));
