# Development

How UOP is built, tested and released, and where things are in the code. [SPEC.md](SPEC.md) describes what the program does.

## Run it

You need [Node.js](https://nodejs.org) 24.15 or newer, [Rust](https://rustup.rs), and the
[Tauri system packages](https://v2.tauri.app/start/prerequisites/) for your OS. On Windows that is
"Desktop development with C++" from the Visual Studio Build Tools.

```sh
npm install
npm run tauri dev
```

`npm run build:app` makes the finished program, `src-tauri/target/release/uop` (`uop.exe` on Windows), without an installer. Quit that program from
its icon in the tray before you build it again, because closing the window leaves it running. **Settings > Startup and background** can open it whenever you sign in, as long as the file stays where it is. A development build opens next to it.

`npm run tauri build` makes an installer in `src-tauri/target/release/bundle`.

## Test it

```sh
npm test
cd src-tauri && cargo test
```

## Make a release

Installed copies of UOP look for `latest.json` in the latest release on GitHub. `updates.rs` does that. The address and the public key
are under `plugins.updater` in `src-tauri/tauri.conf.json`. The private key and its password are only in the secrets of the repository,
`TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, and with the author. Without them, UOP can never update the copies that people have.

A fork needs an address and keys of its own: `npm run tauri signer generate -- -w <a file outside this folder>` makes a pair and asks for a password.
Put the text of the `.pub` file into `pubkey`, the address of your repository into `endpoints`, and the other two into the secrets.

For every release:

1. `npm run set-version 0.2.0`, write what is new into [CHANGELOG.md](../CHANGELOG.md), and commit both.
2. `git tag v0.2.0` and `git push origin main v0.2.0`. `.github/workflows/release.yml` builds for all systems and makes a draft release.
3. Try the files of the draft and press **Publish release**. Do not mark it as a pre-release: GitHub leaves those out of the latest release, so nobody would get the update.

`npm run try-update` tries an update on your computer before there is any release. It builds two versions of a separate program, UOP Update Test,
and says what to press. On Windows, quit UOP from the tray first.

To only get the files for all systems, open **Actions > Release > Run workflow** on GitHub. They stay with that run, and nothing is released.

## Licenses

`scripts/licenses.mjs` gathers the licenses of the libraries and fonts in the program at every build, for **Settings > About**. A build stops when a library has a license
that is not in its list `KNOWN`. Read that license first: UOP must stay free to be sold by its owner, so no GPL or AGPL, for example.

`src-tauri/tauri.windows.conf.json` puts `LICENSE` into the installer. It is only for Windows, because Tauri would also build it into the macOS image, with a tool that Apple no longer maintains.

`latest.json` of a release holds the text of `LICENSE`. UOP compares it with its own, word by word, and has the user accept a new one before the update. So every change of a word there asks
everyone once: make it only when it matters. `npm run try-update -- --new-license` shows how that looks.

## Where things are

- `src/` is the React interface. `src/api.ts` is the only file that calls the Rust side.
- `src/sections/` has one folder per section. Its `index.tsx` says what the section adds to the sidebar and to Home.
- `src/appState.ts` describes what sections share. They read it with `useApp()`.
- `docs/ai-guide.md` tells an AI how to write a file for **Settings > Data > Import**. The app copies it from there. When the format changes, change the guide too: a test imports its example
- `src/themes/` holds the designs. To add one, copy `panel.css`, change its values, import it in `main.tsx`, list it in `themes.ts`
  and choose its pictures in `drawings.tsx`.
- `src-tauri/src/` is the Rust side: `storage.rs` saves the JSON files, `entries.rs` is what all lists of entries share, and
  `projects.rs`, `models.rs`, `services.rs` and `library.rs` hold the rules for each kind. `scan.rs` measures folders, `discover.rs` finds
  projects, models and services to add, `transfer.rs` exports, previews and imports everything, `ports.rs` and `tools.rs` inspect the machine. `git.rs` reads the state of a repository,
  `runtimes.rs` asks the servers that run models what is in memory, `background.rs` keeps UOP in the tray and tells about services that failed, `notify.rs` shows notifications, `updates.rs` finds and installs newer versions. To detect another tool,
  add it to `tools.rs`, `api.ts` and `ToolsPage.tsx`.
- `src-tauri/src/launcher.rs` starts and stops services and remembers the last launch of each. `process.rs` is the part that differs between systems.
  `progress.rs` reads from the output of a service whether it is still being built. To add another build tool, add its words there, but only ones that nothing else prints.

## Search

`Ctrl+K` (`⌘K` on macOS) finds projects with their links and commands, models, services, library entries, occupied ports and pages. A section says what can be found in it with `find` in its `index.tsx`.

## Library and LLM Scheduler

`useAutosave.ts` saves the open note: after a pause in typing, and at once when the note, the section or the window is left.

Library entries, both things to do and notes, are in `library.json`. **Schedule** hands one to LLM Scheduler, which listens on `127.0.0.1:27821` (27822 on Linux and macOS).
If that port was taken, UOP looks at the ports of its processes.
`scheduler.rs` checks `/api/health`, adds the task with `POST /api/tasks/` and later reads the tasks to see what became of it. An entry keeps what LLM Scheduler said last (`task.done`), so UOP can tell which side has changed: a change there is taken over, a change here is sent with `PUT /api/tasks/{id}`.
Before a task is sent, the entry remembers it in `sending` until the answer comes, so a second try finds the first one instead of adding another.
A task is recognised by its number and creation time, because LLM Scheduler can use the number of a deleted task again.

## Add a section

1. Make a folder in `src/sections/` with a page and an `index.tsx` that exports a `Section`, and add it to `registry.tsx`.
   The sidebar, Home and the switches in Settings follow from there.
2. If it saves entries, add a Rust file with an `Entry` and an `Entries` list, its commands in `lib.rs`, their calls in `api.ts`,
   and its state in `App.tsx`. To export it as well, add it to `transfer.rs`.

A new field in saved data needs a serde default and nothing else. To rename or move one, give the file a migration, see `storage.rs`.

## How services behave

- A service keeps running when UOP closes. After a restart UOP recognises it by its PID and exact start time, and only then offers **Stop**.
- **Stop** ends the service with every process it started. On Linux and macOS it first asks and waits up to 5 seconds. Windows has no
  general way to ask a program without a window, so there it ends at once.
- A program can leave something running elsewhere, like the containers of `docker compose up`. Its service has **Arguments to stop it**,
  such as `compose stop`. **Stop** runs the program with those first and then ends the process. If that fails, nothing is ended and it can be tried again.
  It is also offered when only the address still answers, because containers can outlive the command.
- The output of the last launch goes to `logs/` in the data folder. The next launch moves it to `.previous.log`, unless it is empty. While UOP is open, a log over 10 MB is cut to its last 1 MB.
- The environment variables of a service are saved as plain text in `services.json`. An exported file has their names without the values.
