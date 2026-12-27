# For coding agents

UOP (Unified Overview Panel) is a local desktop dashboard for projects, AI model files, services and ports, notes, tools and disk usage.
Rust (Tauri 2) does the work, React with TypeScript shows it. It runs on Windows, Linux and macOS.

This file is about changing the code. To fill UOP with someone's projects and models, read [docs/ai-guide.md](docs/ai-guide.md) instead.

## Read first

- [docs/SPEC.md](docs/SPEC.md): what the program does, and what was decided.
- [docs/development.md](docs/development.md): how to build and release it, where things are in the code, how to add a section.

## Commands

```sh
npm install
npm test                          # interface tests
npm run build                     # type check and build of the interface
cd src-tauri && cargo test        # Rust tests
npm run tauri dev                 # run it
npm run build:app                 # the finished program, without an installer
```

Run the tests of the side you changed. For one test: `npx vitest run -t "part of its name"` or `cargo test part_of_its_name`.

## Where things are

- `src/`: the interface. Only `api.ts` calls Rust. `sections/` has one folder per section, `components/` what they share, `themes/` the designs.
- `src/App.test.tsx`: the interface tests. They answer the calls to Rust themselves.
- `src-tauri/src/`: the Rust side. `lib.rs` has the commands that the interface can call. Tests are at the end of the file that they check.
- `scripts/`: licenses, version numbers and releases.

## Rules

- `npm run tauri dev` uses the same data folder as the installed UOP, so these are the user's real entries. Do not change or delete them to try something out.
- UOP is local. Only finding and getting updates needs the internet, and nothing about the user is sent anywhere.
- A service is started by its saved id. The interface never sends a command to run.
- A new field in saved data needs a serde default, so that older files still open. An import only adds entries.
- What differs between systems stays in Rust, behind `cfg`. Think of all three systems, and of paths with spaces and non-English letters.
- Shortcuts have to work on keyboards without Latin letters.
- Everything has to look right in both designs, Panel and Quiet, each light and dark, and in a narrow window. Use the variables of the themes, not fixed colors.
- Texts in the program, comments and docs are in simple English. When behavior changes, change `docs/` too, and `docs/ai-guide.md` when the import format changes.
- Ask before you add a library. Its license has to allow selling UOP, so no GPL or AGPL, and the build stops at a license it does not know.
- Do not change `LICENSE` unless the user asks for it. Every changed word makes all installed copies ask people to accept the new terms.
- No file names that differ only by upper and lower case.

## Before a commit

- Commit, push, tag or release only when the user asks for it. A tag `v*` starts a release build.
- Keep the git name and email that are set in this repository, and add no other names to the message.
- This repository is public. Look through the change for names, private emails, paths of a home folder, keys and tokens, also in tests and pictures.
- UOP is not open source, and code from others needs an agreement first: [CONTRIBUTING.md](CONTRIBUTING.md). Do not open pull requests or issues on your own.
