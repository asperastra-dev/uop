import { type ColorMode, type Settings } from "../api";
import { DRAWINGS } from "../themes/drawings";
import { knownTheme, THEMES } from "../themes/themes";
import { AboutPanel } from "./AboutPanel";
import { DataPanel } from "./DataPanel";
import { SECTIONS } from "./registry";
import { StartupPanel } from "./StartupPanel";
import { UpdatesPanel } from "./UpdatesPanel";

interface Props {
  settings: Settings;
  dataFolder: string;
  onChange: (change: Partial<Settings>) => void;
}

const MODES: { id: ColorMode; name: string }[] = [
  { id: "system", name: "Same as system" },
  { id: "light", name: "Light" },
  { id: "dark", name: "Dark" },
];

const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

export function SettingsPage({ settings, dataFolder, onChange }: Props) {
  return (
    <div className="page">
      <header className="page-head"><h1>Settings</h1></header>
      <section className="panel">
        <h2>Appearance</h2>
        <fieldset className="field">
          <legend className="visually-hidden">Design</legend>
          <div className="choices">
            {THEMES.map((theme) => (
              <label className="choice" key={theme.id}>
                <input type="radio" name="theme" checked={knownTheme(settings.theme) === theme.id}
                  onChange={() => onChange({ theme: theme.id })} />
                <div className="swatch" data-theme={theme.id} aria-hidden="true"><div /><div>{DRAWINGS[theme.id].preview}</div></div>
                <span><strong>{theme.name}</strong><br /><span className="muted">{theme.description}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="field">
          <legend className="visually-hidden">Light or dark</legend>
          <div className="choices">
            {MODES.map((mode) => (
              <label className="choice small" key={mode.id}>
                <input type="radio" name="mode" checked={settings.colorMode === mode.id}
                  onChange={() => onChange({ colorMode: mode.id })} />
                {mode.name}
              </label>
            ))}
          </div>
        </fieldset>
      </section>
      <section className="panel">
        <h2>Sections</h2>
        <p className="muted">Hiding a section keeps everything you saved in it.</p>
        <table className="toggles">
          <thead><tr><th scope="col">Section</th><th scope="col">Sidebar</th><th scope="col">Home</th></tr></thead>
          <tbody>
            {SECTIONS.map(({ id, name }) => (
              <tr key={id}>
                <th scope="row">{name}</th>
                <td><input type="checkbox" aria-label={`${name} in the sidebar`} checked={!settings.hiddenInSidebar.includes(id)}
                  onChange={() => onChange({ hiddenInSidebar: toggle(settings.hiddenInSidebar, id) })} /></td>
                <td><input type="checkbox" aria-label={`${name} on Home`} checked={!settings.hiddenOnHome.includes(id)}
                  onChange={() => onChange({ hiddenOnHome: toggle(settings.hiddenOnHome, id) })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <StartupPanel settings={settings} onChange={onChange} />
      <UpdatesPanel settings={settings} onChange={onChange} />
      <DataPanel dataFolder={dataFolder} />
      <AboutPanel />
    </div>
  );
}
