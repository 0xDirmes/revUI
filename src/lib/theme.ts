// The theme preference. Dark is the default and the only look until the
// reviewer picks Light or System in the Top bar; the pick is stored under
// THEME_KEY in localStorage. index.html applies the stored pick before first
// paint with the same key and rule, so keep the two in step.
export type ThemePreference = "dark" | "light" | "system";
export type Theme = "dark" | "light";

export const THEME_KEY = "revui.theme";
export const THEME_PREFERENCES: readonly ThemePreference[] = ["dark", "light", "system"];

// Nothing stored, or anything unknown, is dark.
export function parsePreference(stored: string | null | undefined): ThemePreference {
  return stored === "light" || stored === "system" ? stored : "dark";
}

export function resolveTheme(preference: ThemePreference, systemLight: boolean): Theme {
  if (preference === "system") return systemLight ? "light" : "dark";
  return preference;
}
