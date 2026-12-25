import type { Section } from "../appState";
import { disk } from "./disk";
import { library } from "./library";
import { models } from "./models";
import { projects } from "./projects";
import { services } from "./services";
import { tools } from "./tools";

/** Sections people can hide, in the order of the sidebar. Home and Settings always stay there. */
export const SECTIONS: Section[] = [projects, models, services, library, tools, disk];
