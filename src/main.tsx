import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans/700.css";
import "./themes/panel.css";
import "./themes/quiet.css";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { applyCachedLook } from "./themes/themes";

applyCachedLook();
createRoot(document.getElementById("root")!).render(
  <StrictMode><ErrorBoundary what="UOP"><App /></ErrorBoundary></StrictMode>,
);
