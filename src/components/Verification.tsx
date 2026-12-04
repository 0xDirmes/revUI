import type { Finding } from "../types";
import { VERDICT_COLORS, VERDICT_LABEL } from "../lib/labels";
import { renderInline } from "../lib/inline";
import { Octicon, type OcticonName } from "./Octicon";

const VERDICT_ICON: Record<Finding["verification"]["verdict"], OcticonName> = {
  confirmed: "check-circle-fill",
  partial: "dot-fill",
  inconclusive: "circle",
  unverified: "circle",
};

export function Verification({ v }: { v: Finding["verification"] }) {
  const color = `var(--verification-${v.verdict}, ${VERDICT_COLORS[v.verdict]})`;
  const n = v.reviewers.length;
  return (
    <div className="rounded-md border border-border-default bg-canvas">
      <div className="flex flex-wrap items-center gap-2 border-b border-border-default px-3 py-2">
        <span style={{ color }}>
          <Octicon name={VERDICT_ICON[v.verdict]} className="h-4 w-4" />
        </span>
        <span className="text-body font-semibold" style={{ color }}>
          {VERDICT_LABEL[v.verdict]}
        </span>
        <span className="text-body text-fg-muted">
          {v.verdict === "unverified" ? "raised by" : "by"} {n} reviewer{n === 1 ? "" : "s"}
        </span>
        <span className="ml-auto flex flex-wrap gap-1">
          {v.reviewers.map((r) => (
            <span
              key={r}
              className="rounded-full border border-border-default px-2 text-small leading-[18px] text-fg-muted"
            >
              {r}
            </span>
          ))}
        </span>
      </div>
      <p className="px-3 py-2.5 text-body leading-relaxed text-fg-secondary">{renderInline(v.rationale)}</p>
    </div>
  );
}
