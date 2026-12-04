import { THEME_PREFERENCES, type ThemePreference } from "../lib/theme";
import { setThemePreference, useThemePreference } from "../lib/useTheme";
import { Octicon, type OcticonName } from "./Octicon";

const OPTION: Record<ThemePreference, { icon: OcticonName; label: string }> = {
  dark: { icon: "moon", label: "Dark" },
  light: { icon: "sun", label: "Light" },
  system: { icon: "device-desktop", label: "System" },
};

// Top bar control: Dark (the default), Light, or System. Icons only, with the
// name as the accessible name and tooltip, so the bar stays narrow.
export function ThemeToggle() {
  const preference = useThemePreference();
  return (
    <div
      role="group"
      aria-label="Theme"
      className="inline-flex shrink-0 divide-x divide-border-default overflow-hidden rounded border border-border-default"
    >
      {THEME_PREFERENCES.map((option) => {
        const on = option === preference;
        return (
          <button
            key={option}
            type="button"
            aria-label={OPTION[option].label}
            aria-pressed={on}
            title={`${OPTION[option].label} theme`}
            onClick={() => setThemePreference(option)}
            className={`flex h-6.5 w-7 items-center justify-center transition-colors ${
              on ? "bg-canvas-subtle text-fg-emphasis" : "text-fg-muted hover:bg-canvas-subtle hover:text-fg-default"
            }`}
          >
            <Octicon name={OPTION[option].icon} className="h-3.5 w-3.5" />
          </button>
        );
      })}
    </div>
  );
}
