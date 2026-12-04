import { type ReactNode } from "react";
import { useExpandable } from "../lib/expand";
import { Octicon } from "./Octicon";

// Depth lives here: collapsed by default, opened only when the reviewer wants more.
// Follows the D expand-all broadcast, still toggleable on its own.
export function Collapsible({
  summary,
  hint,
  defaultOpen = false,
  children,
}: {
  summary: string;
  hint?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useExpandable(defaultOpen);
  return (
    <div className="rounded-lg border border-border-default">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-canvas-subtle"
      >
        <Octicon name={open ? "chevron-down" : "chevron-right"} className="h-3.5 w-3.5 text-fg-muted" />
        <span className="text-body font-medium text-fg-secondary">{summary}</span>
        {hint && <span className="ml-auto font-mono text-small text-fg-muted">{hint}</span>}
      </button>
      {open && <div className="border-t border-border-default px-3 py-3">{children}</div>}
    </div>
  );
}
