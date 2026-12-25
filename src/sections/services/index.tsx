import { useApp, type AppState, type Section } from "../../appState";
import { StatusLamp } from "../../components/StatusLamp";
import { shortAddress } from "../../format";
import { DRAWINGS } from "../../themes/drawings";
import { useTheme } from "../../themes/themes";
import { ServiceDetails } from "./ServiceDetails";
import { ServiceForm } from "./ServiceForm";
import { ServicesPage } from "./ServicesPage";
import { target } from "./portService";

const running = ({ services }: AppState) => services.items?.filter((s) => services.status(s).managed).length ?? 0;

export const services: Section = {
  id: "services",
  name: "Local Services",
  icon: "services",
  Page: ServicesPage,
  note: (app) => (running(app) > 0 ? `${running(app)} on` : ""),
  homeOrder: 2,
  tile: (app) => {
    const all = app.services.items?.length ?? 0;
    return all > 0 ? { note: `${running(app)} of ${all} running`, body: <Dials />, wide: true } : null;
  },
  find: ({ services: { items }, projects, show }) => (items ?? []).map((s) => ({
    key: s.id,
    name: s.name,
    detail: s.address ? shortAddress(s.address) : "",
    words: `${projects.items?.find((p) => p.id === s.projectId)?.name ?? ""} ${s.launch?.program ?? ""}`,
    open: () => show(<ServiceDetails id={s.id} />),
  })),
  start: {
    label: "Add service",
    dialog: () => <ServiceForm />,
    hasEntries: (app) => (app.services.items?.length ?? 0) > 0,
  },
  problems: ({ services: s }) => [
    { file: "services", error: s.error, onFixed: s.load },
    { file: "launches", error: s.launchesError, onFixed: s.loadLaunches },
  ],
};

function Dials() {
  const { services: state, show } = useApp();
  const { Service: Drawing } = DRAWINGS[useTheme()];
  return (
    <ul className="dials">
      {state.items?.map((service) => {
        const { lamp, label } = state.status(service);
        return (
          <li key={service.id}>
            <button type="button" onClick={() => show(<ServiceDetails id={service.id} />)}>
              <Drawing lamp={lamp} />
              <span className="service-facts">
                <span className="mono port">{target(service.address)?.port ?? "No port"}</span>
                <strong className="truncate">{service.name}</strong>
                <span className="lamp-line"><StatusLamp lamp={lamp} />{label}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
