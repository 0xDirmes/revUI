import type { Finding } from "../types";
import { Prose } from "./Blocks";

// What the upstream producer said about the finding, next to revUI's own
// severity: its severity, its confidence and the fix it proposes.
export function FindingSource({ source }: { source: NonNullable<Finding["source"]> }) {
  const chips = [source.severity, source.confidence === undefined ? undefined : `confidence ${source.confidence}`];
  return (
    <section aria-label="Upstream assessment" className="rounded-md border border-border-default bg-canvas">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-small text-fg-muted">
        <span>{source.producer}</span>
        {chips.map(
          (chip) =>
            chip && (
              <span key={chip} className="rounded-full border border-border-default px-2 font-mono leading-[18px]">
                {chip}
              </span>
            ),
        )}
      </div>
      {source.suggestedFix && (
        <div className="border-t border-border-default px-3 py-2.5">
          <p className="text-small font-semibold text-fg-muted">Suggested fix</p>
          <div className="mt-1">
            <Prose text={source.suggestedFix} />
          </div>
        </div>
      )}
    </section>
  );
}
