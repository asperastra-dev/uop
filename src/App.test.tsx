import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Item, Launch, Listener, Measurement, Model, Project, Service, ServiceCheck, Settings, UpdateStatus } from "./api";
import { App } from "./App";

const demo: Project = { id: "1", name: "Demo", path: "C:\\Dev\\demo", cover: null, launchGuide: "Run it", links: [], commands: [] };
const upToDate: UpdateStatus = { version: "0.1.0", isSetUp: true, canInstall: true, found: null, checkedAt: Date.now(), problem: null };
const newer = { version: "0.2.0", notes: "", license: null, isNewLicense: false };
const measured: Measurement = { status: "complete", sizeBytes: 2048, modifiedAt: Date.now() };

/** Stands in for the Rust side. `handlers` replace single commands. */
function backend(handlers: Record<string, (args: any) => unknown> = {}) {
  const calls: { cmd: string; args: any }[] = [];
  const settings: Settings = { theme: "panel", colorMode: "system", hiddenInSidebar: [], hiddenOnHome: [], projectOrder: "own", keepInTray: true, notifyFailures: true, checkUpdates: true, seenWelcome: true };
  const all: Record<string, (args: any) => unknown> = {
    load_settings: () => settings,
    save_settings: () => null,
    data_folder: () => "C:\\Data",
    list_projects: () => [demo],
    measure_project: () => measured,
    project_git: () => null,
    list_models: () => [],
    model_places: () => [],
    measure_model: () => measured,
    loaded_models: () => [],
    list_services: () => [],
    list_library: () => [],
    scheduler_running: () => false,
    follow_scheduler: () => {
      throw { code: "io", message: "LLM Scheduler is not running." };
    },
    check_services: () => [],
    list_launches: () => [],
    list_ports: () => [],
    detect_tools: () => [],
    autostart: () => ({ available: true, enabled: false }),
    update_status: () => upToDate,
    ...handlers,
  };
  Object.assign(window, { __TAURI_INTERNALS__: { metadata: { currentWindow: { label: "main" } } } });
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    return all[cmd]?.(args) ?? null;
  }, { shouldMockEvents: true });
  return calls;
}

async function goTo(section: string) {
  const nav = await screen.findByRole("navigation");
  await userEvent.click(within(nav).getByRole("button", { name: new RegExp(`^${section}`) }));
}

test("changing the theme applies and saves it", async () => {
  const calls = backend();
  render(<App />);
  await goTo("Settings");
  await userEvent.click(screen.getByRole("radio", { name: /Quiet/ }));
  await userEvent.click(screen.getByRole("radio", { name: "Dark" }));
  expect(document.documentElement.dataset).toMatchObject({ theme: "quiet", mode: "dark" });
  await waitFor(() =>
    expect(calls.filter((c) => c.cmd === "save_settings").at(-1)?.args.settings).toMatchObject({ theme: "quiet", colorMode: "dark" }),
  );
});

test("an unknown theme falls back but is not overwritten", async () => {
  const calls = backend({
    load_settings: () => ({ theme: "future", colorMode: "light", hiddenInSidebar: [], hiddenOnHome: [] }),
  });
  render(<App />);
  await goTo("Settings");
  expect(document.documentElement.dataset.theme).toBe("panel");
  await userEvent.click(screen.getByRole("checkbox", { name: "Disk Usage on Home" }));
  await waitFor(() => expect(calls.find((c) => c.cmd === "save_settings")?.args.settings.theme).toBe("future"));
});

test("hiding a section works separately in the sidebar and on Home", async () => {
  backend();
  render(<App />);
  await goTo("Settings");
  await userEvent.click(screen.getByRole("checkbox", { name: "Disk Usage in the sidebar" }));
  const nav = screen.getByRole("navigation");
  expect(within(nav).queryByRole("button", { name: "Disk Usage" })).toBeNull();
  await userEvent.click(within(nav).getByRole("button", { name: "Home" }));
  expect(screen.getByRole("heading", { name: "Disk Usage" })).toBeVisible();
});

test("a rejected project keeps the form open with the reason", async () => {
  backend({ save_project: () => { throw { code: "invalid", message: "This folder does not exist." }; } });
  render(<App />);
  await goTo("Projects");
  await userEvent.click(await screen.findByRole("button", { name: "Add project" }));
  const form = screen.getByRole("dialog");
  await userEvent.type(within(form).getByLabelText("Folder"), "C:\\gone");
  await userEvent.type(within(form).getByLabelText("Name"), "Gone");
  await userEvent.click(within(form).getByRole("button", { name: "Add project" }));
  expect(await within(form).findByRole("alert")).toHaveTextContent("This folder does not exist.");
  expect(within(form).getByLabelText("Name")).toHaveValue("Gone");
});

test("a missing folder is reported and the project can still be edited", async () => {
  backend({ measure_project: () => ({ status: "missing", sizeBytes: 0, modifiedAt: null }) });
  render(<App />);
  await goTo("Projects");
  expect(await screen.findByText("Folder not found")).toBeVisible();
  expect(screen.getByRole("button", { name: "Open Folder" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Demo, details" }));
  // Never on Remove, where a stray Enter would count.
  expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" })).toHaveFocus();
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(screen.getByLabelText("Folder")).toHaveValue(demo.path);
});

test("a click next to a card closes it, but a form stays open", async () => {
  backend();
  render(<App />);
  await goTo("Projects");
  const open = async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Demo, details" }));
    return screen.getByRole("dialog");
  };
  const outside = { clientX: 5, clientY: 5 };
  const card = await open();
  // Selecting text inside and letting go outside.
  fireEvent.mouseDown(within(card).getByRole("heading", { name: "Demo" }));
  fireEvent.click(card, outside);
  expect(card).toBeInTheDocument();
  fireEvent.mouseDown(card, outside);
  fireEvent.click(card, outside);
  expect(screen.queryByRole("dialog")).toBeNull();

  await open();
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  const form = screen.getByRole("dialog");
  fireEvent.mouseDown(form, outside);
  fireEvent.click(form, outside);
  expect(form).toBeInTheDocument();
});

test("a project can take its services along when it is removed", async () => {
  const service: Service = { ...web, projectId: demo.id };
  const calls = backend({ list_services: () => [service], check_services: () => [{ id: service.id, reachable: false, progress: null }] });
  render(<App />);
  await goTo("Projects");
  await userEvent.click(await screen.findByRole("button", { name: "Demo, details" }));
  const card = within(screen.getByRole("dialog"));
  await waitFor(() => expect(card.getByRole("button", { name: `Open ${service.name}` })).toBeDisabled());
  await userEvent.click(card.getByRole("button", { name: "Remove" }));
  await userEvent.click(card.getByRole("checkbox", { name: /Also remove its 1 service/ }));
  await userEvent.click(card.getByRole("button", { name: "Remove from UOP" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  // In one call, so that a service that still runs cannot leave half of it removed.
  expect(calls.filter((c) => c.cmd.startsWith("remove_"))).toEqual([{ cmd: "remove_project", args: { id: demo.id, withServices: true } }]);
});

test("an unreadable data file is kept and can be set aside", async () => {
  let broken = true;
  const calls = backend({
    list_projects: () => {
      if (broken) throw { code: "unreadable_data", message: "projects.json could not be read" };
      return [];
    },
    set_aside_data_file: () => { broken = false; return "backup"; },
  });
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("projects.json could not be read");
  await userEvent.click(screen.getByRole("button", { name: "Keep a copy and start fresh" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(calls.find((c) => c.cmd === "set_aside_data_file")?.args).toEqual({ file: "projects" });
});

const web: Service = {
  id: "s1", name: "Web", projectId: "1", address: "http://localhost:3000/",
  launch: { program: "npm", args: ["run", "dev"], stopArgs: [], workingDirectory: null, env: [] },
};
const running: Launch = {
  id: "l1", serviceId: "s1", startedAt: Date.now(), readyAt: Date.now(), endedAt: null,
  outcome: "running", exitCode: null, error: null, process: { pid: 4242 },
};

test("a service can be launched, and stopped only while UOP runs it", async () => {
  let launches: Launch[] = [];
  const calls = backend({
    list_services: () => [web],
    list_launches: () => launches,
    check_services: () => [{ id: "s1", reachable: true, progress: null }],
    launch_service: () => { launches = [running]; return running; },
  });
  render(<App />);
  await goTo("Local Services");
  // Something answers there, but that does not make it UOP's to stop.
  expect(await screen.findByText("Not started by UOP")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Stop Web" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Launch Web" }));
  expect(await screen.findByText("PID 4242")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Launch Web" })).toBeNull();
  expect(screen.getByRole("button", { name: "Stop Web" })).toBeEnabled();

  // Stop asks first, and saying no changes nothing.
  await userEvent.click(screen.getByRole("button", { name: "Stop Web" }));
  expect(screen.getByRole("button", { name: "Keep running" })).toHaveFocus();
  await userEvent.click(screen.getByRole("button", { name: "Keep running" }));
  expect(calls.some((c) => c.cmd === "stop_service")).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Stop Web" }));
  await userEvent.click(screen.getByRole("button", { name: "Stop service" }));
  await waitFor(() => expect(calls.find((c) => c.cmd === "stop_service")?.args).toEqual({ id: "s1" }));

  // It crashes on its own, and the page follows without a click.
  launches = [{ ...running, outcome: "failed", exitCode: 1, endedAt: Date.now() }];
  const checks = calls.filter((c) => c.cmd === "check_services").length;
  await act(() => emit("launches-changed"));
  await waitFor(() => expect(calls.filter((c) => c.cmd === "check_services").length).toBeGreaterThan(checks));
  expect(await screen.findByRole("button", { name: "Launch Web" })).toBeVisible();
});

test("a running service says for how long", async () => {
  const twoHours = Date.now() - 125 * 60_000 - 1000;
  backend({
    list_services: () => [web],
    list_launches: () => [{ ...running, startedAt: twoHours }],
    check_services: () => [{ id: "s1", reachable: true, progress: null }],
  });
  render(<App />);
  // On Home and in the list.
  expect(await screen.findByText("Running for 2 h 5 min")).toBeVisible();
  await goTo("Local Services");
  expect(await screen.findByText("Running for 2 h 5 min")).toBeVisible();
});

test("a service that starts says so, with the last line it printed", async () => {
  let launch: Launch = { ...running, readyAt: null };
  let progress: ServiceCheck["progress"] = { launchId: "l1", building: true, lastLine: "Compiling uop v0.1.2" };
  let reachable = false;
  backend({
    list_services: () => [web],
    list_launches: () => [launch],
    check_services: () => [{ id: "s1", reachable, progress }],
  });
  render(<App />);
  await goTo("Local Services");
  expect(await screen.findByText("Building")).toBeVisible();
  expect(screen.getByText("Compiling uop v0.1.2")).toBeVisible();

  progress = { ...progress, building: false, lastLine: null };
  await act(() => emit("launches-changed"));
  expect(await screen.findByText("Starting")).toBeVisible();
  expect(screen.getByText("Nothing answers at the address yet")).toBeVisible();

  reachable = true;
  launch = { ...launch, readyAt: Date.now() };
  await act(() => emit("launches-changed"));
  expect(await screen.findByText("Running")).toBeVisible();
  // Later silence is something else than a start.
  reachable = false;
  await act(() => emit("launches-changed"));
  expect(await screen.findByText("PID 4242, address not answering")).toBeVisible();
  // Neither is an address that never answers.
  launch = { ...launch, readyAt: null, startedAt: Date.now() - 40 * 60_000 };
  await act(() => emit("launches-changed"));
  expect(await screen.findByText("Running for 40 min")).toBeVisible();
});

test("a service can be restarted with one button", async () => {
  let refuse = true;
  let launches = [running];
  const calls = backend({
    list_services: () => [web],
    list_launches: () => launches,
    stop_service: () => {
      if (refuse) throw { code: "io", message: "The service did not stop." };
      launches = [];
    },
    launch_service: () => { launches = [{ ...running, id: "l2", process: { pid: 5000 } }]; return launches[0]; },
  });
  render(<App />);
  await goTo("Local Services");
  const restart = async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Restart Web" }));
    await userEvent.click(screen.getByRole("button", { name: "Restart service" }));
  };
  await restart();
  // What did not stop is not launched a second time.
  expect(await screen.findByRole("alert")).toHaveTextContent("The service did not stop.");
  expect(calls.some((c) => c.cmd === "launch_service")).toBe(false);
  refuse = false;
  await restart();
  expect(await screen.findByText("PID 5000")).toBeVisible();
  expect(calls.filter((c) => /^(stop|launch)_service$/.test(c.cmd)).map((c) => c.cmd)).toEqual(["stop_service", "stop_service", "launch_service"]);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("the output of the launch before can be read", async () => {
  let before = "Port 3000 is taken\n";
  backend({
    list_services: () => [web],
    list_launches: () => [running],
    service_log: ({ previous }) => (previous ? before : "Listening\n"),
  });
  render(<App />);
  await goTo("Local Services");
  await userEvent.click(await screen.findByRole("button", { name: "Web" }));
  expect(await screen.findByText("Listening")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Show the launch before" }));
  expect(screen.getByText("Port 3000 is taken")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Show the last launch" }));
  expect(screen.getByText("Listening")).toBeVisible();

  // Without one there is nothing to choose.
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  before = "";
  await userEvent.click(screen.getByRole("button", { name: "Web" }));
  expect(await screen.findByText("Listening")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Show the launch before" })).toBeNull();
});

test("a new service sends its arguments split up", async () => {
  const calls = backend({ save_service: ({ input }) => ({ id: "s2", ...input }) });
  render(<App />);
  await goTo("Local Services");
  await userEvent.click(await screen.findByRole("button", { name: "Add service" }));
  const form = screen.getByRole("dialog");
  await userEvent.type(within(form).getByLabelText("Name"), "API");
  await userEvent.selectOptions(within(form).getByLabelText("Project"), "Demo");
  await userEvent.type(within(form).getByLabelText("Program"), "python");
  await userEvent.type(within(form).getByLabelText("Arguments"), 'serve.py "C:\\My Files"');
  await userEvent.type(within(form).getByLabelText("Environment variables"), "PORT=8000{enter}MODE=dev");
  await userEvent.click(within(form).getByRole("button", { name: "Add service" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls.find((c) => c.cmd === "save_service")?.args.input).toEqual({
    name: "API", projectId: "1", address: null,
    launch: { program: "python", args: ["serve.py", "C:\\My Files"], stopArgs: [], workingDirectory: null,
      env: [{ name: "PORT", value: "8000" }, { name: "MODE", value: "dev" }] },
  });
});

test("ports without process details stay visible and can be searched", async () => {
  backend({
    list_ports: () => [
      { port: 3000, address: "127.0.0.1", pid: 7, processName: "node" },
      { port: 5432, address: "0.0.0.0", pid: null, processName: null },
    ],
  });
  render(<App />);
  await goTo("Local Services");
  await userEvent.click(screen.getByRole("button", { name: "Occupied Ports" }));
  expect(await screen.findByRole("row", { name: /5432 Unknown Unknown/ })).toBeVisible();
  await userEvent.type(screen.getByLabelText("Search by port or process"), "node");
  expect(screen.queryByText("5432")).toBeNull();
  expect(screen.getByText("3000")).toBeVisible();
});

test("a missing model is reported and counts towards nothing", async () => {
  const model: Model = { id: "m1", name: "Qwen", path: "D:\\models\\qwen.gguf", types: ["Chat"], quantization: "", format: "GGUF" };
  backend({
    list_models: () => [model],
    measure_model: () => ({ status: "missing", sizeBytes: 0, modifiedAt: null }),
  });
  render(<App />);
  expect(await screen.findByText(/across 1 project, 1 not found/)).toBeVisible();
  await goTo("Local Models");
  const row = await screen.findByRole("row", { name: /Qwen/ });
  expect(within(row).getByText("Not found")).toBeVisible();
  expect(within(row).getByRole("button", { name: "Open the folder of Qwen" })).toBeDisabled();
});

test.each(["panel", "quiet"])("Home in the %s design says what is there", async (theme) => {
  backend({
    load_settings: () => ({ theme, colorMode: "dark", hiddenInSidebar: [], hiddenOnHome: ["tools"] }),
    list_services: () => [web],
    list_launches: () => [running],
  });
  const { container } = render(<App />);
  const main = within(await screen.findByRole("main"));
  expect(await main.findByText(/1 of 1 running/)).toBeVisible();
  expect(await main.findByText("2.0 KB", { selector: "strong" })).toBeVisible();
  expect(main.queryByText("Tools")).toBeNull();
  expect(container.innerHTML).not.toContain("NaN");
});

test("importing adds the ticked projects, skips known ones and keeps failures open", async () => {
  let failing = true;
  const calls = backend({
    "plugin:dialog|open": () => "C:\\Dev",
    find_projects: () => ({
      stoppedEarly: false,
      items: [
        { path: "c:\\dev\\Demo", kind: "Node.js" },
        { path: "C:\\Dev\\api", kind: "Python" },
        { path: "C:\\Dev\\web", kind: "Node.js" },
        { path: "C:\\Dev\\photos", kind: null },
      ],
    }),
    save_project: ({ input }) => {
      if (input.name === "web" && failing) throw { code: "io", message: "The disk is full." };
      return { id: input.name, name: input.name, path: input.path, cover: null, launchGuide: "", links: [], commands: [] };
    },
  });
  render(<App />);
  await goTo("Projects");
  await userEvent.click(await screen.findByRole("button", { name: "Import from folder" }));
  const form = within(screen.getByRole("dialog"));
  expect(form.getByRole("button", { name: "Add projects" })).toBeDisabled();
  await userEvent.click(form.getByRole("button", { name: "Choose folder" }));
  expect(await form.findByRole("checkbox", { name: /Already added/ })).toBeDisabled();
  expect(form.getByRole("checkbox", { name: /photos/ })).not.toBeChecked();
  await userEvent.click(form.getByRole("button", { name: "Add 2 projects" }));
  expect(await form.findByRole("alert")).toHaveTextContent("1 project could not be added. web: The disk is full.");
  failing = false;
  await userEvent.click(form.getByRole("button", { name: "Add 1 project" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls.filter((c) => c.cmd === "save_project").map((c) => c.args.input.name)).toEqual(["api", "web", "web"]);
  expect(screen.getByRole("button", { name: "web, details" })).toBeVisible();
});

test("an empty Home leads to importing models from a known place", async () => {
  const calls = backend({
    list_projects: () => [],
    model_places: () => [{ name: "Ollama", path: "C:\\Users\\a\\.ollama\\models" }],
    find_models: () => ({
      stoppedEarly: false,
      items: [{ path: "C:\\Users\\a\\.ollama\\models\\blobs\\sha256-1", name: "qwen3:8b", quantization: "Q4_K_M", format: "GGUF", sizeBytes: 2048 }],
    }),
    save_model: ({ input }) => ({ id: "m1", ...input }),
  });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Import models" }));
  await userEvent.click(await screen.findByRole("button", { name: "Ollama" }));
  expect(await screen.findByText("Q4_K_M, 2.0 KB")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Add 1 model" }));
  await waitFor(() => expect(calls.find((c) => c.cmd === "save_model")?.args.input).toMatchObject(
    { name: "qwen3:8b", quantization: "Q4_K_M", format: "GGUF", types: [] }));
});

test("a port becomes a service with what its process tells", async () => {
  const calls = backend({
    list_ports: () => [
      { port: 3000, address: "::1", pid: 7, processName: "node.exe" },
      { port: 5173, address: "0.0.0.0", pid: 8, processName: "node.exe" },
    ],
    list_services: () => [web],
    listener_origin: () => ({ protocol: "http", program: "node", args: ["server.js"], folder: "c:\\dev\\Demo" }),
    save_service: ({ input }) => ({ id: "s2", ...input }),
  });
  render(<App />);
  await goTo("Local Services");
  await userEvent.click(screen.getByRole("button", { name: "Occupied Ports" }));
  // Port 3000 belongs to a saved service already.
  expect(await screen.findByRole("button", { name: "Web" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Add port 3000 as a service" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Add port 5173 as a service" }));
  const form = within(await screen.findByRole("dialog"));
  await userEvent.clear(form.getByLabelText("Name"));
  await userEvent.type(form.getByLabelText("Name"), "Site");
  await userEvent.click(form.getByRole("button", { name: "Add service" }));
  await waitFor(() => expect(calls.find((c) => c.cmd === "save_service")?.args.input).toEqual({
    name: "Site", projectId: "1", address: "http://localhost:5173",
    launch: { program: "node", args: ["server.js"], stopArgs: [], workingDirectory: null, env: [] },
  }));
  expect(await screen.findByRole("button", { name: "Site" })).toBeVisible();
});

test("an import shows what it adds, and says what is left to do", async () => {
  let imported = false;
  let broken = true;
  const api = { ...web, id: "s9", name: "API", launch: { ...web.launch!, program: "node", args: ["a b.js"], stopArgs: ["stop"], env: [{ name: "KEY", value: "" }] } };
  const calls = backend({
    "plugin:dialog|open": () => "C:\\uop.json",
    preview_import: () => {
      if (broken) throw { code: "invalid", message: "Project 2 (Shop): missing field `path`." };
      return { number: 5, projects: [{ name: "Shop", path: "C:\\shop", found: false }], models: [], services: [api], library: [], skipped: 3, settings: true };
    },
    import_data: () => {
      imported = true;
      return { added: { projects: 1, models: 0, services: 1, library: 0 }, skipped: 3, needsValues: [{ service: "API", variables: ["KEY"] }],
        settings: { theme: "quiet", colorMode: "dark", hiddenInSidebar: [], hiddenOnHome: [], projectOrder: "name", keepInTray: true, notifyFailures: true, seenWelcome: false } };
    },
    list_projects: () => (imported ? [demo, { ...demo, id: "2", path: "C:\\shop" }] : [demo]),
  });
  render(<App />);
  await goTo("Settings");
  await userEvent.click(screen.getByRole("button", { name: "Import" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByRole("button", { name: "Check text" })).toBeDisabled();
  await userEvent.click(dialog.getByRole("textbox"));
  await userEvent.paste("Here you are: {}");
  await userEvent.click(dialog.getByRole("button", { name: "Check text" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent("Project 2 (Shop): missing field");
  expect(calls.find((c) => c.cmd === "preview_import")?.args.source).toEqual({ kind: "text", text: "Here you are: {}" });

  broken = false;
  await userEvent.click(dialog.getByRole("button", { name: "Choose file" }));
  expect(await dialog.findByText("Not found on this computer")).toBeVisible();
  expect(dialog.getByText(/node "a b\.js"\s+Stop: node stop/)).toHaveTextContent("Variables: KEY");
  expect(dialog.getByText(/3 entries are in UOP already/)).toBeVisible();
  expect(imported).toBe(false);
  await userEvent.click(dialog.getByRole("button", { name: "Add 2 entries" }));
  expect(await dialog.findByText(/Added 1 project and 1 service\./)).toBeVisible();
  expect(calls.find((c) => c.cmd === "import_data")?.args).toEqual({ number: 5 });
  expect(dialog.getByText("API: KEY")).toBeVisible();
  expect(await screen.findByRole("button", { name: /^Projects ?2$/, hidden: true })).toBeInTheDocument();
  // The look here stays, until someone asks for the one in the file.
  expect(document.documentElement.dataset.theme).toBe("panel");
  await userEvent.click(dialog.getByRole("button", { name: "Use the settings from the file" }));
  expect(document.documentElement.dataset).toMatchObject({ theme: "quiet", mode: "dark" });
  await waitFor(() => expect(calls.find((c) => c.cmd === "save_settings")?.args.settings.projectOrder).toBe("name"));
  expect(dialog.queryByRole("button", { name: "Use the settings from the file" })).toBeNull();
});

test("the welcome window opens once and hands out the guide for an AI", async () => {
  const copied = clipboard();
  const fresh = { theme: "panel", colorMode: "system", hiddenInSidebar: [], hiddenOnHome: [], projectOrder: "own", keepInTray: true, notifyFailures: true, seenWelcome: false };
  const calls = backend({ load_settings: () => fresh });
  render(<App />);
  const dialog = within(await screen.findByRole("dialog", { name: "Your projects in one place" }));
  await waitFor(() => expect(calls.find((c) => c.cmd === "save_settings")?.args.settings).toEqual({ ...fresh, seenWelcome: true }));
  for (let i = 0; i < 3; i++) await userEvent.click(dialog.getByRole("button", { name: "Next" }));
  await userEvent.click(dialog.getByRole("button", { name: "Copy guide for an AI" }));
  expect(copied).toHaveBeenCalledWith(expect.stringContaining('"kind": "uop-export"'));
  await userEvent.click(dialog.getByRole("button", { name: "Start" }));
  expect(screen.queryByRole("dialog")).toBeNull();

  await goTo("Settings");
  expect(screen.queryByRole("dialog")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Show the welcome window" }));
  expect(screen.getByRole("dialog", { name: "Your projects in one place" })).toBeVisible();
});

test("exporting names the projects whose picture is not in the file", async () => {
  backend({
    "plugin:dialog|save": () => "C:\\uop.json",
    export_data: () => ({ counts: { projects: 2, models: 0, services: 1, library: 1 }, withoutCover: ["Demo"] }),
  });
  render(<App />);
  await goTo("Settings");
  await userEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(await screen.findByText(/Exported 2 projects, 1 service and 1 library entry, with your settings, to/)).toBeVisible();
  expect(screen.getByText(/could not be read.*Demo/)).toBeVisible();
});

test("Cancel stops an import after the entry being saved", async () => {
  const waiting: (() => void)[] = [];
  const calls = backend({
    "plugin:dialog|open": () => "C:\\Dev",
    find_projects: () => ({ stoppedEarly: false, items: ["a", "b"].map((n) => ({ path: `C:\\Dev\\${n}`, kind: "Rust" })) }),
    save_project: ({ input }) => new Promise((resolve) => waiting.push(() =>
      resolve({ id: input.name, name: input.name, path: input.path, cover: null, launchGuide: "", links: [], commands: [] }))),
  });
  render(<App />);
  await goTo("Projects");
  await userEvent.click(await screen.findByRole("button", { name: "Import from folder" }));
  await userEvent.click(screen.getByRole("button", { name: "Choose folder" }));
  await userEvent.click(await screen.findByRole("button", { name: "Add 2 projects" }));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  // A dialog opened meanwhile is not closed by the import that ends.
  await userEvent.click(screen.getByRole("button", { name: "Add project" }));
  await act(async () => waiting[0]!());
  expect(await screen.findByRole("button", { name: "a, details", hidden: true })).toBeInTheDocument();
  expect(calls.filter((c) => c.cmd === "save_project")).toHaveLength(1);
  expect(screen.getByRole("dialog")).toBeVisible();
});

test("an address broken by hand leaves the rest usable", async () => {
  backend({ list_services: () => [{ ...web, address: "localhost 3000" }] });
  render(<App />);
  expect(await screen.findByRole("button", { name: /No port ?Web/ })).toBeVisible();
  await goTo("Local Services");
  await userEvent.click(screen.getByRole("button", { name: "Occupied Ports" }));
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a page that fails leaves the others usable", async () => {
  backend({ list_models: () => [{ id: "m1", name: "Qwen", path: "C:\\q", types: null, quantization: "", format: "" }] });
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  render(<App />);
  await goTo("Local Models");
  expect(await screen.findByRole("alert")).toHaveTextContent("This page could not be shown.");
  await goTo("Projects");
  expect(await screen.findByText("Demo")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  quiet.mockRestore();
});

test("services found in projects are offered once and saved with how to stop them", async () => {
  const compose = { folder: null, program: "docker", args: ["compose", "up"], stopArgs: ["compose", "stop"], port: null, kind: "Docker Compose", ready: true };
  const node = { ...compose, program: "npm", args: ["run", "dev"], stopArgs: [], port: 3000, kind: "Node.js" };
  const calls = backend({
    // Another port does not make it another service.
    list_services: () => [{ ...web, projectId: demo.id, launch: { ...web.launch!, args: ["run", "dev", "--", "--port", "4000"] } }],
    find_services: () => [{ projectId: demo.id, services: [compose, node, { ...node, folder: `${demo.path}\\site`, ready: false }] }],
    save_service: ({ input }) => ({ id: "new", ...input }),
  });
  render(<App />);
  await goTo("Local Services");
  await userEvent.click(await screen.findByRole("button", { name: "Find in projects" }));
  const form = within(screen.getByRole("dialog"));
  expect(await form.findByRole("checkbox", { name: /Already added/ })).toBeDisabled();
  expect(form.getByRole("checkbox", { name: /Demo, site.*not installed/ })).not.toBeChecked();
  await userEvent.click(form.getByRole("checkbox", { name: /docker compose up/ }));
  await userEvent.click(form.getByRole("button", { name: "Add 1 service" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls.find((c) => c.cmd === "save_service")?.args.input).toEqual({
    name: "Demo", projectId: demo.id, address: null,
    launch: { program: "docker", args: ["compose", "up"], stopArgs: ["compose", "stop"], workingDirectory: null, env: [] },
  });
});

const three = ["Beta", "alpha", "Gamma"].map((name, i) => ({ ...demo, id: `p${i}`, name, path: `C:\\Dev\\${name}` }));
const cardNames = () => screen.getAllByRole("button", { name: /, details$/ }).map((b) => b.getAttribute("aria-label")!.replace(", details", ""));

test("projects keep the order that was chosen with the arrow keys", async () => {
  const calls = backend({ list_projects: () => three });
  render(<App />);
  await goTo("Projects");
  (await screen.findByRole("button", { name: "Move Beta, 1 of 3" })).focus();
  await userEvent.keyboard("{ArrowLeft}{ArrowRight}{ArrowRight}");
  expect(cardNames()).toEqual(["alpha", "Gamma", "Beta"]);
  expect(screen.getByRole("button", { name: "Move Beta, 3 of 3" })).toHaveFocus();
  await waitFor(() => expect(calls.filter((c) => c.cmd === "arrange_projects").map((c) => c.args.ids))
    .toEqual([["p1", "p0", "p2"], ["p1", "p2", "p0"]]));
  // Places in a part of the list would say nothing about the rest.
  await userEvent.type(screen.getByRole("searchbox", { name: "Search projects" }), "a");
  expect(screen.queryByRole("button", { name: /^Move/ })).toBeNull();
});

test("an order that cannot be saved goes back", async () => {
  backend({ list_projects: () => three, arrange_projects: () => { throw { code: "io", message: "The disk is full." }; } });
  render(<App />);
  await goTo("Projects");
  (await screen.findByRole("button", { name: "Move Beta, 1 of 3" })).focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(await screen.findByRole("alert")).toHaveTextContent("The disk is full.");
  expect(cardNames()).toEqual(["Beta", "alpha", "Gamma"]);
});

test("projects can be sorted by date, size and name without losing the own order", async () => {
  const dates: Record<string, number | null> = { p0: 1, p1: null, p2: 3 };
  const sizes: Record<string, number> = { p0: 1, p1: 30, p2: 20 };
  const calls = backend({ list_projects: () => three, measure_project: ({ id }) => ({ ...measured, sizeBytes: sizes[id], modifiedAt: dates[id] }) });
  render(<App />);
  await goTo("Projects");
  const sort = screen.getByRole("combobox", { name: "Sort projects" });
  await userEvent.selectOptions(sort, "Recently modified");
  await waitFor(() => expect(cardNames()).toEqual(["Gamma", "Beta", "alpha"]));
  expect(screen.queryByRole("button", { name: /^Move/ })).toBeNull();
  await userEvent.selectOptions(sort, "Largest first");
  expect(cardNames()).toEqual(["alpha", "Gamma", "Beta"]);
  await userEvent.selectOptions(sort, "Name");
  expect(cardNames()).toEqual(["alpha", "Beta", "Gamma"]);
  await waitFor(() => expect(calls.filter((c) => c.cmd === "save_settings").at(-1)?.args.settings.projectOrder).toBe("name"));
  await userEvent.selectOptions(sort, "My order");
  expect(cardNames()).toEqual(["Beta", "alpha", "Gamma"]);
  expect(calls.some((c) => c.cmd === "arrange_projects")).toBe(false);
});

test("a project card tells what is not committed or pushed", async () => {
  const commit = { at: Date.now(), subject: "Fix the menu" };
  const states: Record<string, unknown> = {
    p0: { branch: "main", changed: 3, unpushed: 2, lastCommit: commit },
    p1: { branch: "main", changed: 0, unpushed: null, lastCommit: commit },
  };
  const calls = backend({
    list_projects: () => three,
    project_git: ({ id }) => { if (id === "p2") throw { code: "io", message: "no" }; return states[id]; },
  });
  render(<App />);
  await goTo("Projects");
  expect(await screen.findByText("3 uncommitted, 2 not pushed")).toBeVisible();
  expect(await screen.findByText("All committed, no remote")).toBeVisible();
  expect(await screen.findByText("Git could not read this folder")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Beta, details" }));
  expect(within(screen.getByRole("dialog")).getByText("main: 3 uncommitted, 2 not pushed")).toBeVisible();
  expect(within(screen.getByRole("dialog")).getByText(/Fix the menu/)).toBeVisible();
  await userEvent.keyboard("{Escape}");

  // Coming back right away checks nothing, Refresh always does.
  const checks = () => calls.filter((c) => c.cmd === "project_git").length;
  fireEvent.focus(window);
  expect(checks()).toBe(3);
  await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(checks()).toBe(6));
});

test("a click on a notification shows its service, but not over an open form", async () => {
  backend({ list_services: () => [web] });
  render(<App />);
  await goTo("Projects");
  await act(() => emit("show-service", web.id));
  expect(await screen.findByRole("dialog", { name: web.name })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await goTo("Projects");
  await userEvent.click(screen.getByRole("button", { name: "Add project" }));
  await userEvent.type(screen.getByLabelText("Name"), "Typed");
  await act(() => emit("show-service", web.id));
  expect(screen.getByLabelText("Name")).toHaveValue("Typed");
});

test("the tray and the notifications can be turned off", async () => {
  const calls = backend();
  render(<App />);
  await goTo("Settings");
  await userEvent.click(screen.getByRole("checkbox", { name: /^Keep UOP in the tray/ }));
  await userEvent.click(screen.getByRole("checkbox", { name: /^Notify me/ }));
  await waitFor(() => expect(calls.filter((c) => c.cmd === "save_settings").at(-1)?.args.settings)
    .toMatchObject({ keepInTray: false, notifyFailures: false }));
});

test("the tools table names each program and can go back to the detected one", async () => {
  const calls = backend({ detect_tools: () => [
    { tool: "uv", state: "notFound", path: null, version: null, chosen: false },
    { tool: "git", state: "found", path: "C:\\Git\\git.exe", version: "2.52.0", chosen: false },
    { tool: "node", state: "notFound", path: "D:\\node.exe", version: null, chosen: true },
  ] });
  render(<App />);
  await goTo("Tools");
  const row = async (name: string) => within((await screen.findByRole("rowheader", { name })).closest("tr")!);
  expect((await row("Git")).getByText("2.52.0")).toBeVisible();
  expect((await row("Git")).getByText("C:\\Git\\git.exe")).toBeVisible();
  expect((await row("uv")).getByRole("button", { name: "Choose the uv program" })).toBeVisible();
  // Its path needs a correction, so it is not among those that were never there.
  expect(screen.getAllByRole("rowheader").map((r) => r.textContent)).toEqual(["Git", "Node.js", expect.stringMatching(/^Not found/), "uv"]);
  expect((await row("Node.js")).getByText("Nothing at the path you chose")).toBeVisible();
  await userEvent.click((await row("Node.js")).getByRole("button", { name: "Detect Node.js automatically" }));
  await waitFor(() => expect(calls.find((c) => c.cmd === "set_tool_path")?.args).toMatchObject({ tool: "node", path: null }));
});

test("models can be sorted by size and by date", async () => {
  const model = (id: string) => ({ id, name: id, path: `C:\\${id}`, types: [], quantization: "", format: "" });
  const facts: Record<string, [number, number]> = { a: [10, 3], b: [30, 1], c: [20, 2] };
  backend({
    list_models: () => ["a", "b", "c"].map(model),
    measure_model: ({ id }) => ({ status: "complete", sizeBytes: facts[id]![0], modifiedAt: facts[id]![1] }),
  });
  render(<App />);
  await goTo("Local Models");
  const names = () => screen.getAllByRole("rowheader").map((r) => within(r).getByRole("button").textContent);
  await waitFor(() => expect(names()).toEqual(["b", "c", "a"]));
  await userEvent.click(screen.getByRole("button", { name: "File date" }));
  expect(names()).toEqual(["a", "c", "b"]);
  await userEvent.click(screen.getByRole("button", { name: "File date" }));
  expect(names()).toEqual(["b", "c", "a"]);
});

test("shows which models are in memory, while someone can see it", async () => {
  const saved = { id: "m1", name: "Qwen3 8B", path: "C:\\q.gguf", types: [], quantization: "Q4_K_M", format: "GGUF" };
  const server = { port: 11434, memoryBytes: null, gpuBytes: null };
  let loaded: unknown[] = [];
  const calls = backend({ list_models: () => [saved], loaded_models: () => loaded });
  render(<App />);
  await goTo("Local Models");
  await screen.findByRole("rowheader");
  expect(screen.queryByText(/^Loaded/)).toBeNull();

  loaded = [
    { ...server, runtime: "Ollama", name: "qwen3:8b", modelId: "m1", memoryBytes: 6 * 1024 ** 3, gpuBytes: 4.5 * 1024 ** 3 },
    { ...server, runtime: "vLLM", port: 8000, name: "qwen4b", modelId: null },
  ];
  await goTo("Projects");
  const checks = () => calls.filter((c) => c.cmd === "loaded_models").length;
  const before = checks();
  await goTo("Tools");
  expect(checks()).toBe(before);
  await goTo("Local Models");
  const list = await screen.findByRole("list", { name: "Loaded now" });
  expect(within(list).getByText("Q4_K_M · 6.0 GB of memory, 4.5 GB on the GPU · Ollama, port 11434")).toBeVisible();
  // One that UOP does not know has no entry to open.
  expect(within(list).getByText("vLLM, port 8000")).toBeVisible();
  expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual(["Qwen3 8B"]);
  expect(within(screen.getByRole("rowheader")).getByText("Loaded in Ollama")).toBeVisible();
  await userEvent.click(within(list).getByRole("button"));
  expect(within(screen.getByRole("dialog")).getByText("Ollama, port 11434")).toBeVisible();
});

test("a service with a stop command can be stopped while its address answers", async () => {
  const compose = { ...web, launch: { ...web.launch!, program: "docker", args: ["compose", "up"], stopArgs: ["compose", "stop"] } };
  let reachable = true;
  const calls = backend({
    list_services: () => [compose, { ...web, id: "s2", name: "Other" }],
    check_services: () => [{ id: "s1", reachable, progress: null }, { id: "s2", reachable: true, progress: null }],
    stop_service: () => { reachable = false; return null; },
  });
  render(<App />);
  await goTo("Local Services");
  await userEvent.click(await screen.findByRole("button", { name: "Stop Web" }));
  expect(screen.queryByRole("button", { name: "Stop Other", hidden: true })).toBeNull();
  expect(screen.getByText(/docker compose stop/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Stop service" }));
  expect(await screen.findByRole("button", { name: "Launch Web" })).toBeEnabled();
  expect(calls.find((c) => c.cmd === "stop_service")?.args).toEqual({ id: "s1" });
});

test("opening with the system follows what the system says", async () => {
  let enabled = false;
  let refuse = true;
  backend({
    autostart: () => ({ available: true, enabled }),
    set_autostart: (args) => {
      if (refuse) throw { code: "io", message: "The system did not allow it." };
      enabled = args.enabled;
      return null;
    },
  });
  render(<App />);
  await goTo("Settings");
  const box = await screen.findByRole("checkbox", { name: /when I sign in/ });
  await waitFor(() => expect(box).toBeEnabled());
  await userEvent.click(box);
  expect(await screen.findByText("The system did not allow it.")).toBeVisible();
  expect(box).not.toBeChecked();
  refuse = false;
  await userEvent.click(box);
  await waitFor(() => expect(box).toBeChecked());
});

// Newer browsers return a promise from it, and jsdom has none.
Element.prototype.scrollIntoView = () => Promise.resolve();

test.each([
  ["Cyrillic", "л", "KeyK", true],
  ["Dvorak", "k", "KeyV", true],
  ["Dvorak, another letter on the K key", "t", "KeyK", false],
])("Ctrl+K follows the keyboard layout: %s", async (_, key, code, opens) => {
  backend({});
  render(<App />);
  await screen.findByRole("button", { name: /^Search/ });
  fireEvent.keyDown(window, { key, code, ctrlKey: true });
  expect(screen.queryByRole("combobox", { name: "Search UOP" }) !== null).toBe(opens);
});

test("Ctrl+K finds services, models and ports and opens them", async () => {
  const port: Listener = { port: 5432, address: "127.0.0.1", pid: 77, processName: "postgres.exe" };
  backend({
    list_services: () => [web],
    list_models: () => [{ id: "m1", name: "Qwen", path: "C:\\q.gguf", types: [], quantization: "Q4_K_M", format: "GGUF" }],
    list_ports: () => [port, { ...port, address: "::1" }, { ...port, port: 3000, pid: 5 }],
  });
  render(<App />);
  await screen.findByRole("button", { name: /^Search/ });
  const find = async (text: string) => {
    await userEvent.keyboard("{Control>}k{/Control}");
    await userEvent.type(await screen.findByRole("combobox", { name: "Search UOP" }), text);
  };
  await find("3000");
  // The port of a saved service is that service.
  await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
  await userEvent.keyboard("{Enter}");
  expect(screen.getByRole("dialog", { name: "Web" })).toBeVisible();
  // Not over another dialog.
  await userEvent.keyboard("{Control>}k{/Control}");
  expect(screen.queryByRole("combobox", { name: "Search UOP" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Close" }));

  await find("q4 qwen");
  await userEvent.click(screen.getByRole("option", { name: /Qwen/ }));
  expect(screen.getByRole("dialog", { name: "Qwen" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Close" }));

  await find("postgres");
  await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
  await userEvent.keyboard("{Enter}");
  expect(await screen.findByRole("searchbox", { name: "Search by port or process" })).toHaveValue("5432");
  await find("nothing like this");
  expect(screen.getByText(/Nothing matches/)).toBeVisible();
});

test("a service card says what would keep it from starting", async () => {
  backend({
    list_services: () => [web],
    check_services: () => [{ id: "s1", reachable: true, progress: null }],
    check_launch: () => ({ folder: "D:\\gone", folderFound: false, program: "C:\\node\\npm.cmd" }),
    list_ports: () => [{ port: 3000, address: "::", pid: 12, processName: "node.exe" }],
  });
  render(<App />);
  await goTo("Local Services");
  await userEvent.click(await screen.findByRole("button", { name: "Web" }));
  const card = within(screen.getByRole("dialog"));
  expect(await card.findByText("Taken by node.exe, PID 12")).toBeVisible();
  expect(card.getByText("D:\\gone does not exist")).toBeVisible();
  expect(card.getByText("C:\\node\\npm.cmd")).toBeVisible();
});

test("a pasted link is kept, and sent to LLM Scheduler once that runs", async () => {
  let running = false;
  let item: Item | null = null;
  const sent = { id: 7, createdAt: "mon", startsAt: null, done: false };
  const calls = backend({
    list_library: () => (item ? [item] : []),
    save_library_item: ({ input }) => (item = { ...input, title: input.title || "example.com/course", id: "i", addedAt: Date.now(), doneAt: null, task: null }),
    scheduler_running: () => running,
    schedule_library_item: ({ schedule }) => (item = { ...item!, minutes: schedule.minutes, task: sent }),
    follow_scheduler: () => [{ ...item!, task: { ...sent, startsAt: "2031-01-03 18:00:00" } }],
  });
  render(<App />);
  await goTo("Library");
  await userEvent.type(await screen.findByRole("textbox", { name: "New entry" }), "Rust course https://example.com/course{Enter}");
  await screen.findByText("Not scheduled");
  expect(calls.find((c) => c.cmd === "save_library_item")?.args)
    .toEqual({ id: null, input: { kind: "toDo", title: "Rust course", link: "https://example.com/course", note: "", minutes: null, projectId: null } });

  await userEvent.click(screen.getByRole("button", { name: "Schedule Rust course" }));
  const form = screen.getByRole("dialog");
  await within(form).findByText(/is not running/);
  expect(within(form).getByRole("button", { name: "Send" })).toBeDisabled();
  running = true;
  await waitFor(() => expect(within(form).getByRole("button", { name: "Send" })).toBeEnabled(), { timeout: 4000 });
  fireEvent.change(within(form).getByLabelText("Not before"), { target: { value: "2031-01-05" } });
  fireEvent.change(within(form).getByLabelText("Last day"), { target: { value: "2031-01-02" } });
  await userEvent.click(within(form).getByRole("button", { name: "Send" }));
  await within(form).findByText("The last day is before the first one.");
  fireEvent.change(within(form).getByLabelText("Not before"), { target: { value: "" } });
  await userEvent.click(within(form).getByRole("button", { name: "Send" }));
  await screen.findByText("Waiting for a time");
  expect(calls.find((c) => c.cmd === "schedule_library_item")?.args.schedule)
    .toEqual({ description: "https://example.com/course", minutes: 30, notBefore: null, deadline: "2031-01-02" });
  expect(screen.queryByRole("button", { name: "Schedule Rust course" })).toBeNull();

  fireEvent.focus(window);
  await screen.findByText("Fri 3 Jan 2031, 18:00");
});

test("done entries move to their own list and can come back", async () => {
  const item: Item = { id: "i", kind: "toDo", title: "Read this", link: null, note: "", minutes: null, projectId: "gone", addedAt: 1, doneAt: null, pinned: false, task: null };
  backend({ list_library: () => [item], set_library_item_done: ({ done }) => ({ ...item, doneAt: done ? 2 : null }) });
  render(<App />);
  await goTo("Library");
  await userEvent.click(await screen.findByRole("button", { name: "Mark Read this as done" }));
  await screen.findByText("Nothing to do here.");
  await userEvent.click(screen.getByRole("button", { name: /^Done/ }));
  await userEvent.click(await screen.findByRole("button", { name: "Move Read this back to do" }));
  await screen.findByText("Nothing is done yet.");
});

test("a finished entry finishes its task, also when LLM Scheduler starts later", async () => {
  let running = false;
  const task = { id: 7, createdAt: "mon", startsAt: "2031-01-03 18:00:00", done: false };
  let item: Item = { id: "i", kind: "toDo", title: "Read this", link: null, note: "", minutes: 30, projectId: null, addedAt: 1, doneAt: null, pinned: false, task };
  const calls = backend({
    list_library: () => [item],
    set_library_item_done: ({ done, leaveTask }) => (item = { ...item, doneAt: done ? 2 : null, task: leaveTask ? null : item.task }),
    follow_scheduler: () => {
      if (!running) throw { code: "io", message: "LLM Scheduler is not running." };
      return [(item = { ...item, task: item.task && { ...item.task, done: item.doneAt !== null } })];
    },
  });
  render(<App />);
  await goTo("Library");
  await userEvent.click(await screen.findByRole("button", { name: "Mark Read this as done" }));
  await userEvent.click(screen.getByRole("button", { name: /^Done/ }));
  await userEvent.click(await screen.findByRole("button", { name: "Read this" }));
  await screen.findByText("Its task will be done as soon as LLM Scheduler runs");
  running = true;
  fireEvent.focus(window);
  await screen.findByText("Its task is done too");

  // Its time is still to come, so the same task opens again.
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Move Read this back to do" }));
  await waitFor(() => expect(item.task?.done).toBe(false));
  expect(calls.filter((c) => c.cmd === "set_library_item_done").at(-1)?.args.leaveTask).toBe(false);
});

test("doing something again after its time leaves the old task done", async () => {
  const task = { id: 7, createdAt: "mon", startsAt: "2020-01-03 18:00:00", done: true };
  const item: Item = { id: "i", kind: "toDo", title: "Read this", link: null, note: "", minutes: 30, projectId: null, addedAt: 1, doneAt: 2, pinned: false, task };
  const calls = backend({ list_library: () => [item], set_library_item_done: () => ({ ...item, doneAt: null, task: null }) });
  render(<App />);
  await goTo("Library");
  await userEvent.click(await screen.findByRole("button", { name: /^Done/ }));
  await userEvent.click(await screen.findByRole("button", { name: "Move Read this back to do" }));
  await waitFor(() => expect(calls.find((c) => c.cmd === "set_library_item_done")?.args).toEqual({ id: "i", done: false, leaveTask: true }));
  await userEvent.click(screen.getByRole("button", { name: /^To do/ }));
  await screen.findByRole("button", { name: "Schedule Read this" });
});

/** jsdom has no clipboard. */
function clipboard() {
  const writeText = vi.fn(async (_: string) => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  return writeText;
}

/** Keeps library entries like the Rust side does. */
function libraryBackend(items: Item[], handlers: Parameters<typeof backend>[0] = {}) {
  const put = (item: Item) => {
    const at = items.findIndex((i) => i.id === item.id);
    if (at < 0) items.push(item);
    else items[at] = item;
    return item;
  };
  const byId = (id: string) => items.find((i) => i.id === id)!;
  return backend({
    list_library: () => [...items],
    save_library_item: ({ id, input }) => put({
      ...(id ? byId(id) : { id: `new${items.length}`, addedAt: Date.now(), doneAt: null, pinned: false, task: null }),
      ...input, title: input.title || input.note.split("\n")[0],
    }),
    set_library_item_pinned: ({ id, pinned }) => put({ ...byId(id), pinned }),
    remove_library_item: ({ id }) => void items.splice(items.findIndex((i) => i.id === id), 1),
    ...handlers,
  });
}

const note = (id: string, text: string, more: Partial<Item> = {}): Item => ({
  id, kind: "note", title: text.split("\n")[0]!, link: null, note: text, minutes: null, projectId: null, addedAt: Number(id), doneAt: null, pinned: false, task: null, ...more,
});
const noteNames = () => screen.getAllByRole("listitem").map((li) => within(li).getByRole("button").getAttribute("aria-label"));
const openNotes = async () => {
  render(<App />);
  await goTo("Library");
  await userEvent.click(screen.getByRole("button", { name: /^Notes/ }));
};

test("a new note saves itself once, keeps its lines and is copied whole", async () => {
  const copied = clipboard();
  const items: Item[] = [];
  const calls = libraryBackend(items);
  await openNotes();
  const text = "Review prompt\nSee https://a.dev/x\n  - be short";
  const field = await screen.findByRole("textbox", { name: "Text" });
  fireEvent.change(field, { target: { value: "Review" } });
  await screen.findByRole("button", { name: "Review" });
  fireEvent.change(field, { target: { value: text } });
  await screen.findByRole("button", { name: "Review prompt" });
  // The editor stayed in place while the note got its id.
  expect(screen.getByRole("textbox", { name: "Text" })).toBe(field);
  expect(items).toHaveLength(1);
  expect(calls.filter((c) => c.cmd === "save_library_item").at(-1)?.args).toMatchObject({ id: "new0", input: { kind: "note", title: "", link: null, note: text } });
  await userEvent.click(screen.getByRole("button", { name: "Copy the note" }));
  await screen.findByRole("button", { name: "Copied" });
  expect(copied).toHaveBeenLastCalledWith(text);

  await userEvent.click(screen.getByRole("button", { name: "Move to To do" }));
  await waitFor(() => expect(items[0]).toMatchObject({ kind: "toDo", note: text }));
  await screen.findByText("No notes yet.");
});

test("a new note stays new while the one before it is still being saved", async () => {
  const items: Item[] = [];
  let answer = () => {};
  const saved = new Promise<void>((resolve) => (answer = resolve));
  libraryBackend(items, {
    ...{ save_library_item: async ({ input }: any) => {
      const item = note(String(items.length + 1), input.note);
      if (items.length === 0) await saved;
      items.push(item);
      return item;
    } },
  });
  await openNotes();
  fireEvent.change(await screen.findByRole("textbox", { name: "Text" }), { target: { value: "First" } });
  await screen.findByText("Saving");
  await userEvent.click(screen.getByRole("button", { name: "New note" }));
  answer();
  await screen.findByRole("button", { name: "First" });
  // Remove would take the first note away here.
  expect(screen.getByRole("textbox", { name: "Text" })).toHaveValue("");
  expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: "Text" }), { target: { value: "Second" } });
  await screen.findByRole("button", { name: "Second" });
  await userEvent.click(screen.getByRole("button", { name: "Remove" }));
  await userEvent.click(screen.getByRole("button", { name: "Remove note" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Second" })).toBeNull());
  expect(screen.getByRole("button", { name: "First" })).toBeInTheDocument();
});

test("an edit is saved at once when another note or section is opened", async () => {
  const items = [note("1", "Old"), note("2", "New")];
  libraryBackend(items);
  await openNotes();
  fireEvent.change(await screen.findByRole("textbox", { name: "Text" }), { target: { value: "New text" } });
  await userEvent.click(screen.getByRole("button", { name: "Old" }));
  await waitFor(() => expect(items[1]!.note).toBe("New text"), { timeout: 200 });
  expect(screen.getByRole("textbox", { name: "Text" })).toHaveValue("Old");
  fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Named" } });
  await goTo("Projects");
  await waitFor(() => expect(items[0]).toMatchObject({ title: "Named", note: "Old" }), { timeout: 200 });
});

test("a note that cannot be saved stays on screen, and an empty one keeps its last text", async () => {
  const items = [note("1", "Text")];
  let full = true;
  libraryBackend(items, {
    ...{ save_library_item: ({ input }: any) => {
      if (full) throw { code: "io", message: "The disk is full." };
      return (items[0] = { ...items[0]!, ...input, title: input.note });
    } },
  });
  await openNotes();
  const field = await screen.findByRole("textbox", { name: "Text" });
  fireEvent.change(field, { target: { value: "More" } });
  await screen.findByText("The disk is full.");
  await userEvent.click(screen.getByRole("button", { name: "Move to To do" }));
  await screen.findByText(/nothing else was done/);
  expect(field).toHaveValue("More");
  full = false;
  fireEvent.change(field, { target: { value: "More text" } });
  await screen.findByText("Saved");
  fireEvent.change(field, { target: { value: "" } });
  await screen.findByText("An empty note is not saved");
  expect(items[0]!.note).toBe("More text");
});

test("notes are pinned, searched, filtered by project and found from everywhere", async () => {
  const items = [note("1", "Alpha\nffmpeg"), note("2", "Beta", { projectId: "1" }), note("3", "Gamma", { projectId: "gone" })];
  const calls = libraryBackend(items);
  await openNotes();
  await screen.findByRole("button", { name: "Alpha" });
  expect(noteNames()).toEqual(["Gamma", "Beta", "Alpha"]);
  await userEvent.click(screen.getByRole("button", { name: "Alpha" }));
  await userEvent.click(screen.getByRole("button", { name: "Pin" }));
  await screen.findByRole("button", { name: "Unpin" });
  expect(noteNames()).toEqual(["Alpha", "Gamma", "Beta"]);

  const link = screen.getByRole("textbox", { name: "Link" });
  await userEvent.type(link, "not a link{Enter}");
  await screen.findByText(/Enter a link such as/);
  await userEvent.clear(link);
  await userEvent.type(link, "a.dev/x{Enter}");
  await userEvent.click(await screen.findByRole("button", { name: "Open link" }));
  expect(calls.at(-1)).toMatchObject({ cmd: "open_library_link", args: { id: "1" } });

  await userEvent.type(screen.getByRole("searchbox", { name: "Search notes" }), "FFMPEG");
  expect(noteNames()).toEqual(["Alpha"]);
  await userEvent.clear(screen.getByRole("searchbox", { name: "Search notes" }));
  const filter = screen.getByRole("combobox", { name: "Notes of a project" });
  await userEvent.selectOptions(filter, "Demo");
  expect(noteNames()).toEqual(["Beta"]);
  await userEvent.selectOptions(filter, "No project");
  expect(noteNames()).toEqual(["Alpha", "Gamma"]);

  await userEvent.click(screen.getByRole("button", { name: "Remove" }));
  await userEvent.click(screen.getByRole("button", { name: "Remove note" }));
  await waitFor(() => expect(items.map((i) => i.id)).toEqual(["2", "3"]));

  await goTo("Projects");
  await userEvent.keyboard("{Control>}k{/Control}");
  await userEvent.type(await screen.findByRole("combobox", { name: "Search UOP" }), "Beta{Enter}");
  expect(await screen.findByRole("textbox", { name: "Text" })).toHaveValue("Beta");
});

test("a project card has its links and commands, and the search opens a link", async () => {
  const copied = clipboard();
  const calls = backend({ list_projects: () => [{ ...demo, links: [{ name: "Docs", url: "https://a.dev/" }], commands: ["npm run build"] }] });
  render(<App />);
  await goTo("Projects");
  await userEvent.click(await screen.findByRole("button", { name: /Demo, details/ }));
  await userEvent.click(screen.getByRole("button", { name: "Copy npm run build" }));
  expect(copied).toHaveBeenLastCalledWith("npm run build");
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(screen.getByLabelText("Links")).toHaveValue("Docs https://a.dev/");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

  await userEvent.keyboard("{Control>}k{/Control}");
  await userEvent.type(screen.getByRole("combobox", { name: "Search UOP" }), "docs{Enter}");
  await waitFor(() => expect(calls.find((c) => c.cmd === "open_project_link")?.args).toEqual({ id: "1", url: "https://a.dev/" }));
  await waitFor(() => expect(screen.queryByRole("combobox", { name: "Search UOP" })).toBeNull());
});

test("a newer version shows in the sidebar and can be installed", async () => {
  let status: UpdateStatus = upToDate;
  let finish = (_: boolean) => {};
  const calls = backend({
    update_status: () => status,
    install_update: () => new Promise<boolean>((resolve) => { finish = resolve; }),
  });
  render(<App />);
  const nav = await screen.findByRole("navigation");
  expect(within(nav).queryByRole("button", { name: /^Update/ })).toBeNull();

  status = { ...upToDate, found: { ...newer, notes: "- A calendar", license: "The usual terms" } };
  await act(() => emit("updates-changed"));
  await userEvent.click(await within(nav).findByRole("button", { name: "Update to 0.2.0" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByText("- A calendar")).toBeVisible();
  // The same terms are only there to read.
  await userEvent.click(within(dialog).getByRole("button", { name: "License" }));
  expect(within(dialog).getByText("The usual terms")).toBeVisible();
  expect(within(dialog).queryByRole("checkbox")).toBeNull();

  await userEvent.click(within(dialog).getByRole("button", { name: "Install" }));
  await act(() => emit("update-progress", { step: "downloading", percent: 40 }));
  expect(await within(dialog).findByText("Downloading, 40%")).toBeVisible();
  // It must not disappear and then restart UOP out of nowhere.
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(dialog).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(calls.some((c) => c.cmd === "cancel_update")).toBe(true);
  await act(async () => finish(false));
  expect(within(dialog).queryByRole("progressbar")).toBeNull();
  await userEvent.click(within(dialog).getByRole("button", { name: "Later" }));
  expect(within(nav).getByRole("button", { name: "Update to 0.2.0" })).toBeVisible();
});

test("new license terms have to be accepted before the update", async () => {
  let status: UpdateStatus = { ...upToDate, found: { ...newer, license: "New terms", isNewLicense: true } };
  const calls = backend({ update_status: () => status, install_update: () => false });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Update to 0.2.0" }));
  const accept = () => screen.getByRole("checkbox", { name: "I accept the new license terms" });
  const install = () => screen.getByRole("button", { name: "Accept and install" });
  expect(install()).toBeDisabled();
  // It is inside the label of the box, but reading is not accepting.
  await userEvent.click(screen.getByRole("button", { name: "license terms" }));
  expect(screen.getByText("New terms")).toBeVisible();
  expect(accept()).not.toBeChecked();
  await userEvent.click(accept());
  expect(install()).toBeEnabled();

  // Yet another version, with terms that nobody has read.
  status = { ...upToDate, found: { ...newer, version: "0.3.0", license: "Newer terms", isNewLicense: true } };
  await act(() => emit("updates-changed"));
  await screen.findByRole("heading", { name: "UOP 0.3.0 is available" });
  expect(accept()).not.toBeChecked();
  expect(install()).toBeDisabled();
  await userEvent.click(accept());
  await userEvent.click(install());
  expect(calls.find((c) => c.cmd === "install_update")?.args).toEqual({ acceptedLicense: "Newer terms" });
});

test("a failed installation says why and offers the download page", async () => {
  const calls = backend({
    update_status: () => ({ ...upToDate, found: newer }),
    install_update: () => { throw { code: "io", message: "The system did not install it." }; },
  });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Update to 0.2.0" }));
  await userEvent.click(screen.getByRole("button", { name: "Install" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("The system did not install it.");
  await userEvent.click(screen.getByRole("button", { name: "Open the download page" }));
  expect(calls.some((c) => c.cmd === "open_update_page")).toBe(true);
});

test("a program file that was not installed only gets the download page", async () => {
  backend({ update_status: () => ({ ...upToDate, canInstall: false, found: newer }) });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Update to 0.2.0" }));
  expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
  expect(screen.getByRole("button", { name: "Open the download page" })).toBeEnabled();
});

test("without the internet only Settings mentions it, and a check can be repeated", async () => {
  let status: UpdateStatus = { ...upToDate, checkedAt: null, problem: "UOP could not reach the server." };
  backend({
    update_status: () => status,
    check_updates: () => {
      if (status.problem) throw { code: "io", message: status.problem };
    },
  });
  render(<App />);
  await screen.findByRole("navigation");
  expect(screen.queryByText(/could not reach/)).toBeNull();
  await goTo("Settings");
  expect(await screen.findByText(/could not reach the server/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Check now" }));
  expect(await screen.findByText(/could not reach the server/)).toBeVisible();
  status = upToDate;
  await userEvent.click(screen.getByRole("button", { name: "Check now" }));
  expect(await screen.findByText(/latest version/)).toBeVisible();
  expect(screen.queryByText(/could not reach/)).toBeNull();
});

test("a build without a server for updates offers no check", async () => {
  backend({ update_status: () => ({ ...upToDate, isSetUp: false, checkedAt: null }) });
  render(<App />);
  await goTo("Settings");
  expect(await screen.findByText(/does not look for updates/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Check now" })).toBeNull();
});

test("Settings show the license of UOP and those of what it is built with", async () => {
  vi.doMock("virtual:licenses", () => ({
    default: {
      own: "Terms of UOP",
      libraries: [{ name: "react", version: "19.3.1", license: "MIT", page: "https://www.npmjs.com/package/react", texts: [1] }],
      texts: ["Other terms", "Terms of react"],
    },
  }));
  backend();
  render(<App />);
  await goTo("Settings");
  await userEvent.click(screen.getByRole("button", { name: "Licenses" }));
  const dialog = screen.getByRole("dialog");
  await userEvent.click(await within(dialog).findByText("react"));
  expect(await within(dialog).findByText("Terms of react")).toBeVisible();
  expect(within(dialog).queryByText("Other terms")).toBeNull();
  await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});
