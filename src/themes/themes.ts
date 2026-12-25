import { getCurrentWindow } from "@tauri-apps/api/window";
import { createContext, useContext } from "react";
import type { ColorMode } from "../api";

/** To add a design: list it here, define its tokens in a CSS file like panel.css,
 * and choose or draw its pictures in drawings.tsx. Each one has a light and a dark side. */
export const THEMES = [
  { id: "panel", name: "Panel", description: "Instrument panel with bar meters" },
  { id: "quiet", name: "Quiet", description: "Plain lists and thin lines" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

const DEFAULT_THEME: ThemeId = "panel";
const CACHE_KEY = "uop.look";

/** A theme from another build of UOP falls back without losing the saved name. */
export const knownTheme = (theme: string): ThemeId => THEMES.find((t) => t.id === theme)?.id ?? DEFAULT_THEME;

export const ThemeContext = createContext<ThemeId>(DEFAULT_THEME);
export const useTheme = () => useContext(ThemeContext);

export function applyLook(theme: string, mode: ColorMode) {
  const root = document.documentElement;
  root.dataset.theme = knownTheme(theme);
  root.dataset.mode = mode;
  // Remembered here as well, because settings.json arrives only after the first paint.
  localStorage.setItem(CACHE_KEY, JSON.stringify({ theme, mode }));
  // The title bar follows too. Some Linux desktops refuse, which is fine.
  void getCurrentWindow().setTheme(mode === "system" ? null : mode).catch(() => {});
}

export function applyCachedLook() {
  try {
    const { theme, mode } = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
    applyLook(theme ?? DEFAULT_THEME, mode ?? "system");
  } catch {
    applyLook(DEFAULT_THEME, "system");
  }
}
