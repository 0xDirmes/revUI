import { useSyncExternalStore } from "react";
import { parsePreference, resolveTheme, THEME_KEY, type Theme, type ThemePreference } from "./theme";

// One store for the page: the Top bar control writes it, and every reader (the
// html class, mermaid) sees the same value. localStorage keeps the reviewer's
// pick; the OS setting comes from matchMedia when the pick is system.
const SYSTEM_LIGHT = "(prefers-color-scheme: light)";
const listeners = new Set<() => void>();
let preference: ThemePreference = read();

function read(): ThemePreference {
  try {
    return parsePreference(window.localStorage.getItem(THEME_KEY));
  } catch {
    return "dark";
  }
}

function currentTheme(): Theme {
  return resolveTheme(preference, window.matchMedia(SYSTEM_LIGHT).matches);
}

function apply() {
  const light = currentTheme() === "light";
  document.documentElement.classList.toggle("light", light);
  document.documentElement.classList.toggle("dark", !light);
  for (const listener of listeners) listener();
}

// Runs once before the first render. index.html already set the class for the
// first paint; this keeps it right when the OS setting changes or another tab
// changes the pick.
export function initTheme() {
  apply();
  window.matchMedia(SYSTEM_LIGHT).addEventListener("change", apply);
  window.addEventListener("storage", (e) => {
    if (e.key !== null && e.key !== THEME_KEY) return;
    preference = read();
    apply();
  });
}

export function setThemePreference(next: ThemePreference) {
  preference = next;
  try {
    window.localStorage.setItem(THEME_KEY, next);
  } catch {
    // Private mode or a full store: the pick still holds for this page.
  }
  apply();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, () => preference);
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, currentTheme);
}
