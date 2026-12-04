import { useEffect, useRef } from "react";
import mermaid from "mermaid";
import type { Theme } from "../lib/theme";
import { useTheme } from "../lib/useTheme";

// Labels are review text: keep them from loading remote images, as prose does.
// This replaces mermaid's default FORBID_TAGS: ["style"], so style stays listed.
// A diagram's own init directive can't override dompurifyConfig.
const SETTINGS = {
  startOnLoad: false,
  suppressErrorRendering: true,
  dompurifyConfig: { FORBID_TAGS: ["style", "img"], FORBID_ATTR: ["style"] },
};
// This top-level call is what lint/revui-plugin.mjs checks before it trusts
// mermaid's svg in innerHTML below.
mermaid.initialize({ ...SETTINGS, theme: "dark", securityLevel: "strict" });

// initialize() replaces the whole config, so a theme change repeats it, with
// the same strict security, before the next render.
const MERMAID_THEME: Record<Theme, "dark" | "default"> = { dark: "dark", light: "default" };
function configure(theme: Theme) {
  mermaid.initialize({ ...SETTINGS, theme: MERMAID_THEME[theme], securityLevel: "strict" });
}

let counter = 0;

export function Diagram({ source }: { source: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const theme = useTheme();

  useEffect(() => {
    let cancelled = false;
    // Unique id per call: StrictMode runs effects twice in dev, and reusing an
    // id makes mermaid collide on its internal render node (garbled/missing svg).
    const id = `mmd-${counter++}`;
    configure(theme);
    mermaid
      .render(id, source)
      .then(({ svg, bindFunctions }) => {
        if (cancelled || !ref.current) return;
        ref.current.innerHTML = svg;
        bindFunctions?.(ref.current);
      })
      .catch((err) => {
        if (cancelled || !ref.current) return;
        const error = document.createElement("pre");
        error.className = "whitespace-pre-wrap text-xs text-red-400";
        error.textContent = String(err);
        ref.current.replaceChildren(error);
      });
    return () => {
      cancelled = true;
    };
  }, [source, theme]);

  return (
    <div
      ref={ref}
      className="mermaid-svg flex justify-center rounded-lg border border-contrast/10 bg-contrast/[0.03] p-4"
    />
  );
}
