# UOP · Unified Overview Panel

Project specification for the first desktop release.

## Product goal

UOP is a local desktop dashboard for organizing projects and model files, launching local services, and seeing what is running on the current machine. It brings paths, sizes, versions, and service status into one configurable window.

Windows, macOS, and Linux are the target desktop platforms. The first implementation can be developed on Windows. The desktop release requires verification on all three platforms. Interface copy, source-code comments, and project documentation are written in English.

## Navigation and home

The left sidebar contains Home, Projects, Local Models, Local Services, Library, Tools, Disk Usage, and Settings. Occupied Ports is a view within Local Services.

Home shows illustrated tiles for the sections the user chooses to display. Each tile opens its section and can show a short summary. Projects can show the most recently modified project and its date. Local Models can show the model count and total size. Local Services can show how many saved services are running when their status can be confirmed.

Settings lets users show or hide a section independently in the sidebar and on Home. Hiding a section preserves its records. Home and Settings stay accessible from the sidebar. Settings also has a switch, off at first, that opens UOP when the user signs in to the computer. Tools and Disk Usage start hidden on Home.

Settings also offers different designs. Designs differ in their drawings as well as their colors, and each has a light and a dark side. Light or dark follows the system unless the user chooses one.

Ctrl+K, or ⌘K on macOS, opens a search over projects, models, services, library entries, and occupied ports from any section. Choosing a result opens that entry, or Occupied Ports filtered to that port.

## Projects

- Add an existing project folder, give it a name, and optionally select a cover image. Edit the card or remove it from UOP. Removing the card leaves the folder and its files on disk. Its services stay without a project and keep its folder as their working folder, or are removed with it, all or none: a running one is refused.
- Import several projects at once from a folder that holds them. UOP lists what it recognizes, and the user ticks what to add.
- Show the cover, name, path, and folder size in the grid. Long paths may be shortened visually, with the full path available in the details.
- Sort the projects by the user's own order, by the last modified date, by size, or by name. The choice is remembered. The own order is changed by dragging a card, or with the arrow keys on its grip, and applies to the whole list, not to search results.
- Show the last modified date and a plain-text launch guide in the details. Provide **Open Folder** and links to any associated service cards. A saved service supplies the runnable command for projects that need one.
- Show what Git knows about a project folder that is in a repository: how many files are not committed, how many commits of the current branch no remote has, and the last commit. UOP reads this when it opens, when the user comes back to its window, and on **Refresh**. It only reads the local repository: it never contacts a server and never changes anything.
- Derive the last modified date from accessible project files, using their modification times. Skip version-control metadata, common dependency directories, and build outputs when looking for the date. Folder size measures the files present, including dependencies and build outputs.
- A project can have links, such as its repository or documentation, and commands. Links open in the browser. Commands can be copied, and UOP does not run them. The search finds both.

## Local Models

- Add and edit entries for existing local model files or directories. Show the name, path, size, quantization, and model type in the list. Provide **Open Folder**.
- Model type describes the intended use, such as chat, code, vision, or embeddings. A model can have multiple types. File format, such as GGUF, is a separate optional field in the details. Quantization can be entered manually and can remain unknown.
- Entries can be added by hand or imported from a folder. The model folders of Ollama, LM Studio, and Hugging Face are offered when they exist.
- The table can be sorted by name, size, and file date, which is usually the day of the download.
- Show which models are in memory now, in which server, and how much memory they take when the server tells. UOP asks the servers of Ollama, LM Studio, llama.cpp, vLLM, and SGLang on this computer, including those that WSL or a container publishes here, while Home or Local Models is on screen. It never loads or unloads a model. A model is matched to a saved one by the end of its path or by its name; without a certain match, it is shown under the name that the server uses. Nothing is shown when nothing is loaded.
- Availability and size are checked against the configured path when the catalog is refreshed.

## Local Services

- A service can belong to a project or stand on its own. Examples include a website, API, local admin panel, bot, and background process.
- A service has a name, an optional address, and optional launch settings. An address is HTTP(S), or `tcp://` with a port for a service without a web page, such as a database. Launch settings contain a program, its arguments, a working directory, environment variables, and optional arguments to stop it, for a program that leaves something running elsewhere, such as Docker containers. A service can have an address, launch settings, or both.
- **Open** opens a saved HTTP(S) address in the system browser. It works for services started from a terminal or another app as well as those started by UOP.
- UOP can look through the saved projects for services to add, from `package.json` and Docker Compose files. The user ticks what to add.
- **Launch** starts the saved command on explicit user action. A project may link multiple services, each with its own command and optional address. Report startup errors with the service.
- Before a launch, the details of a service show the program that would start, whether its folder exists, and whether its port is free or which process holds it. These checks inform and do not block the launch.
- At the first start a welcome window introduces projects, models, services and the guide for an AI, each with a picture. Settings can show it again.
- Closing the main window leaves UOP running with an icon in the tray, which opens the window again or quits UOP. The first time, a notification says so. The user can turn this off in Settings, and then closing the window quits UOP.
- Tell the user with a notification when a service launched by UOP ends on its own with a failure, also while the window is closed. A click on it shows the service. A normal end and a stop from UOP are not reported. The user can turn this off in Settings.
- Closing the main window or quitting UOP leaves services launched by UOP running. Services can be stopped explicitly, after a confirmation.
- When UOP reopens, recover the running status of services it can verify it previously launched. **Stop** is available only for verified UOP-managed processes, including those from an earlier session, and for a service with arguments to stop it while its address answers. Prevent duplicate launches when a running instance is known.
- A running service that UOP launched shows how long it has been running since that launch, also after UOP was closed and opened again. For a service that was started elsewhere the time is not known.
- **Restart** stops a service and launches it again, after a confirmation. If it does not stop, nothing is launched.
- A launched service with an address is **Starting** until the address answers for the first time, for at most 30 minutes. It is **Building** while its output says that Cargo or Docker is building, also without an address. Both show the last line of the output.
- For a service that cannot be identified as UOP-managed, show address reachability when it can be checked. Reachability alone cannot identify the process behind the address. Display an unknown status when the available evidence is insufficient.
- Keep the last launch of each service: its start time, its result, the exit code when available, and the end of its output. The output of the launch before that is kept too. Distinguish a start failure, a running process, a successful exit, and a failure exit. Nothing else of earlier launches is kept.

### Occupied Ports

- List TCP listeners on the current machine, including those started outside UOP. Show the listening address, port, PID, and process name when the operating system makes them available.
- Provide refresh and search by port or process. A listener with unavailable process details remains visible with those fields marked unknown. This view only inspects the local machine.
- **Add as Service** opens the service form with what the listener and its process tell: name, project, address, and launch settings. A listener that belongs to a saved service shows that service instead.

## Library

- Library keeps what is worth watching, going through, or remembering. An entry has a title or a link, and optionally a note, the minutes it takes, and a project.
- An entry is something to do or a note, and can be changed from one to the other. The section has three lists: To do, Notes, and Done.
- A note is only kept to be found again, such as a prompt or an instruction. It keeps its lines, can be copied in one click, and is never scheduled or done.
- Notes are listed next to the open one, which is changed in place and saves itself after a short pause. They can be pinned to the top, searched, and filtered by project. An empty note is not saved, and a note that could not be saved stays on screen with the reason.
- The field at the top of To do adds an entry with Enter. Without a title, an entry is called by its link or the first line of its note.
- Links open in the system browser, HTTP(S) only. There are no folders, tags, or reminders in UOP.
- **Schedule** creates a task without a time in LLM Scheduler, over its local API, after showing what is sent. The user can set the minutes and the first and last day. LLM Scheduler finds the time and shows the reminders.
- UOP confirms that LLM Scheduler is what answers before it sends anything. While it is closed, the form offers to launch it if it is a saved service, and nothing is lost. Sending again after a lost answer must not create a second task, and a similar task that the user made there is never taken for one from UOP. LLM Scheduler is also found when its usual port was taken and it had to use another.
- An entry shows whether its task waits for a time or when it starts. Done goes both ways: a task finished there marks the entry as done, and an entry marked as done finishes its task. Opening one again opens the other, unless the time of the task has passed. Then the finished task stays, and the entry can be scheduled anew. While LLM Scheduler is closed, UOP remembers what it still has to tell. If the task was deleted there, the entry can be scheduled again.

## Tools

- Show the detected version and executable path for common developer and AI tools: Python, Node.js, Git, GitHub CLI, Docker, Rust, uv, VS Code, Ollama, LM Studio, Hermes Agent, Claude Code, and Codex. One table lists them, and those that were not found come last. Allow refresh and manual path selection when a tool is installed outside the locations resolved by the app.
- Distinguish between a tool that was not found and an executable whose version could not be read. The displayed version refers to the displayed executable.

## Disk Usage

- Show measured sizes for the registered project and model paths. Let users sort entries by size and recalculate measurements. Flag cached values and unavailable or incomplete measurements.
- Run scans in the background. Skip symbolic links and directory junctions inside scanned folders so scanning stays within the selected tree. Treat totals across entries as sums of measured entries. Overlapping paths can refer to the same files.

## Updates

- UOP looks for a newer version shortly after it opens and then every six hours, also while it is only in the tray. Settings has a switch for this, a **Check now** button, the running version and the time of the last check.
- A newer version shows as **Update to** its number above Settings in the sidebar. If nobody is looking at UOP then, a notification tells about it, once per version. UOP never installs anything by itself and shows no window about it.
- The update window tells what is new. **Install** downloads the version, checks its signature, installs it and opens UOP again. The download can be cancelled. Data stays, and services keep running. If it fails, UOP goes on as before and offers the download page.
- The update window has the license of the new version. When its words are not those of the running version, the user has to tick **I accept the new license terms** before **Accept and install** works. This also covers versions that were skipped. With **Later** the old version stays, under its old terms.
- Only a file that is signed for exactly the offered version is installed. The private key is never in the repository.
- People get an installer on Windows, a `.deb` or an AppImage on Linux, and a `.dmg` on macOS, because a bare program file cannot update itself.
- A copy that was not installed cannot replace itself. It tells about the new version and opens its download page.
- The request holds nothing about the user or the data.

## License

- UOP is free to use, also for the user's own paid work, but must not be sold. Its code can be read, but it is not open source, and code of others is only taken after an agreement about it.
- Selling it or making it part of a commercial product needs a separate license, which people ask for at asperastra.dev@gmail.com.
- The installer for Windows shows the license and goes on only after **I Agree**. An update does not show it there, because UOP has asked before if the terms are new.
- Settings shows the license of UOP and the licenses of everything that is in the program. The build gathers them and fails when a library has a license that nobody has checked.

## Without the internet

UOP is a local program. Only looking for updates and getting them needs the internet. When that fails, nothing appears except a line in Settings, and UOP tries again after 15 minutes. Everything else works as before: projects, sizes, Git state, models, services, ports, tools, the library, and LLM Scheduler on the same computer. A service that needs the internet itself fails like any other: its log and a notification say so. Links open in the browser, which reports that it is offline.

## Stack and data storage

- **Tauri 2** for the desktop shell and system integration. **React with TypeScript** for the interface. **Rust** for persistence, folder scans, the process lifecycle, port discovery, and tool detection.
- Use one shared interface and shared application logic. Keep platform-specific process and port behavior behind the Rust boundary. Have the frontend request a launch by saved service ID so the Rust side loads and validates the stored command.
- Store data in the standard per-user application data location for each OS. Settings includes **Open Data Folder**. Store absolute local paths for projects and models, and relative paths for app-managed cover files.
- Export all projects with their covers, models, services, the library, and the settings to one file, and import such a file. Left out are the values of environment variables, the chosen tool paths, and the links between library entries and tasks in LLM Scheduler. The export names the projects whose cover could not be read. An import adds what is missing and never changes or removes existing entries. It offers the settings from the file, and uses them only when the user asks for it.
- Before anything is added, an import shows every new entry, the commands of its services, and paths that do not exist on this computer. The user adds them or goes back.
- An import also reads pasted text, so that the answer of an AI can be used directly. `docs/ai-guide.md` tells an AI how to write it. Settings, the empty Home page and the welcome window have a button that copies this guide. A mistake is reported with the entry that it is in.
- Use a schema version in the JSON files and write replacements safely so an interrupted save leaves a readable state. If a data file is malformed, report the error and preserve it for recovery. Missing project, model, or executable paths can be corrected without losing the entry.

| Data item | Contents |
| --- | --- |
| `projects.json` | Projects in the user's order: names, paths, cover references, and launch guides |
| `models.json` | Model names, paths, types, quantization, and optional format |
| `services.json` | Service names, optional project links, addresses, and launch settings with environment variables as plain text |
| `settings.json` | Design, light or dark, section visibility, the order of projects, the tray and notifications, whether to look for updates, whether the welcome window was shown, and manually configured tool paths |
| `launch-history.json` | The last launch of each service and its outcome |
| `covers/` | Copies of images selected as project covers |
| `logs/` | Output of the last two launches of each service, limited in size |

## Version control

Use Git with `main` as the default branch. Track source, documentation, build configuration, and dependency lockfiles. A tag such as `v0.2.0` builds UOP for Windows, Linux and macOS on GitHub and leaves the files in a draft release, which someone publishes by hand.

Keep generated builds, dependency directories, and machine-specific user data outside version control.

## Release checks

1. Add a project with an image, close and reopen UOP, and verify that the card, path, size, date, and launch guide are available.
2. Add a model with a type and quantization. Verify that a missing path is reported and can be corrected.
3. Launch a project service, open it in the browser, and find its listening port. Quit UOP and verify that the service is still reachable. Reopen UOP, verify that it recognizes the managed service, stop it, and check the outcome in its details. Start a standalone service outside UOP and verify that its port appears and its saved address opens.
4. Verify the executable path and version for an installed tool, and check the states for missing tools and unavailable versions.
5. Recalculate disk usage and verify that a missing or inaccessible folder leaves the rest of the dashboard usable.
6. Hide a section on Home or in the sidebar, restart UOP, and restore the section with its data intact.
7. Run the core checks on Windows, macOS, and Linux, including paths with spaces and non-ASCII characters.
8. Update an installed older version to a newer one on Windows, macOS, and Linux. Verify that UOP opens again as the new version with its data, that a service launched before is still running and recognized, and that a file with a wrong signature is refused.

## Decisions to make during implementation

- Choose the supported OS versions and which desktop platforms ship together in the first public release.
- Confirm whether occupied UDP endpoints are needed alongside TCP listeners.

## Deferred ideas

Trackers, prompt and agent cards, information trees, quick actions, and additional per-project commands are candidates for later releases.
