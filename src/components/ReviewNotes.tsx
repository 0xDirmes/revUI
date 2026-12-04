import type { OverviewNote } from "../types";
import { renderInline } from "../lib/inline";

const NOTE_LABEL: Record<OverviewNote["kind"], string> = {
  run: "Run",
  "pre-existing": "Pre-existing",
  "residual-risk": "Residual risk",
  "testing-gap": "Testing gap",
  deployment: "Deployment",
  rejected: "Rejected",
};

// The producer's own conclusion about the run, shown before the overview's narrative.
export function RunNote({ notes }: { notes?: OverviewNote[] }) {
  const run = notes?.find((note) => note.kind === "run");
  if (!run) return null;
  return (
    <p
      aria-label="Review verdict"
      className="mt-5 rounded-md border border-border-default bg-canvas-subtle px-3 py-2 text-body text-fg-secondary"
    >
      {renderInline(run.text)}
    </p>
  );
}

// One line per thing the producer reported that is not a finding to triage.
export function ReviewNotes({ notes: all }: { notes: OverviewNote[] }) {
  const notes = all.filter((note) => note.kind !== "run");
  if (notes.length === 0) return null;
  return (
    <section aria-label="Review notes">
      <h3 className="text-small font-semibold uppercase tracking-wide text-fg-subtle">Review notes</h3>
      <ul className="mt-2 space-y-1.5">
        {notes.map((note, i) => (
          <li key={i} className="flex items-baseline gap-2 text-body leading-relaxed text-fg-secondary">
            <span className="w-28 shrink-0 text-small text-fg-muted">{NOTE_LABEL[note.kind]}</span>
            <span className="min-w-0">{renderInline(note.text)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
