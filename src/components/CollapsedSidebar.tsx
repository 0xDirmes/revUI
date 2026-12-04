import type { Finding, Verdict } from "../types";
import { DecisionIcon } from "./DecisionIcon";

// The collapsed sidebar's strip: one button per finding, in list order, showing
// only its decision. The current finding keeps the Finding row's blue marker.
export function DecisionStrip({
  findings,
  verdicts,
  currentId,
  onSelect,
}: {
  findings: Finding[];
  verdicts: Record<string, Verdict>;
  currentId: string | null;
  onSelect: (id: string) => void;
}) {
  return findings.map((f, i) => {
    const active = f.id === currentId;
    const decision = verdicts[f.id]?.decision;
    const tooltip = `${i + 1}. ${f.title}`;
    return (
      <button
        key={f.id}
        type="button"
        title={tooltip}
        aria-label={`${tooltip}: ${decision ?? "pending"}`}
        aria-current={active ? "true" : undefined}
        onClick={() => onSelect(f.id)}
        className={`relative flex w-full justify-center py-2 transition-colors ${
          active ? "bg-canvas-hover" : "hover:bg-canvas-subtle"
        }`}
      >
        {active && <span aria-hidden className="absolute bottom-1 left-0 top-1 w-[3px] rounded-r bg-blue-400" />}
        {/* The icon keeps its decision title; let the pointer through so the tooltip is the button's. */}
        <DecisionIcon decision={decision} className="pointer-events-none" />
      </button>
    );
  });
}

// The collapsed sidebar's footer: expands the sidebar to reach Submit. It shows
// how many comments will post, or a check when none will.
export function ShowToSubmit({ toPost, onExpand }: { toPost: number; onExpand: () => void }) {
  return (
    <button
      type="button"
      aria-label="Show sidebar to submit"
      title="Show sidebar to submit"
      onClick={onExpand}
      className="shrink-0 border-t border-border-default py-3 text-small font-medium tabular-nums text-fg-default transition-colors hover:bg-canvas-subtle"
    >
      {toPost > 0 ? `↑ ${toPost}` : "✓"}
    </button>
  );
}
