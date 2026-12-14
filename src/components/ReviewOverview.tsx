import { OverviewGroups } from "./OverviewGroups";
import { Octicon } from "./Octicon";
import type { ReactNode } from "react";
import type { Finding, FindingsDoc, Overview } from "../types";
import { BlockView, Prose } from "./Blocks";
import { Badge } from "./Badge";
import { Collapsible } from "./Collapsible";
import { renderInline } from "../lib/inline";
import { ReviewNotes, RunNote } from "./ReviewNotes";

const SECTION_COLOR = {
  problem: "text-red-300 border-red-400/40",
  change: "text-blue-300 border-blue-400/40",
  effect: "text-green-300 border-green-400/40",
  verified: "text-amber-200 border-amber-400/40",
  review: "text-amber-200 border-amber-400/40",
};

export function OverviewStep({
  number,
  kind,
  title,
  children,
}: {
  number: number;
  kind: keyof typeof SECTION_COLOR;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="relative pb-8 last:pb-0">
      <span
        aria-hidden
        className={`absolute -left-[45px] top-0 flex h-6 w-6 items-center justify-center rounded-full border bg-canvas font-mono text-small ${SECTION_COLOR[kind]}`}
      >
        {number}
      </span>
      <section aria-label={title}>
        <h2 className={`text-body font-semibold ${SECTION_COLOR[kind]}`}>{title}</h2>
        <div className="mt-3 space-y-3">{children}</div>
      </section>
    </li>
  );
}

function FindingsSummary({ findings }: { findings: Finding[] }) {
  const blocking = findings.filter((f) => f.label === "issue" && f.blocking === true).length;
  return (
    <p className="text-body leading-relaxed text-fg-muted">
      <span className="font-medium text-fg-default">
        {findings.length} finding{findings.length === 1 ? "" : "s"}
      </span>
      {" · "}
      <span className={blocking > 0 ? "text-red-300" : undefined}>{blocking} blocking</span>
      {" · "}
      {findings.length - blocking} non-blocking
    </p>
  );
}

function OverviewStats({ stats }: { stats?: Overview["stats"] }) {
  return (
    <>
      <span className="rounded border border-border-default px-1.5 py-0.5 text-small uppercase tracking-wide text-fg-muted">
        Overview
      </span>
      {stats && (
        <>
          <span className="font-mono text-fg-subtle">
            {stats.files} {stats.files === 1 ? "file" : "files"}
          </span>
          <span className="font-mono text-green-400/80">+{stats.additions}</span>
          <span className="font-mono text-red-400/80">−{stats.deletions}</span>
        </>
      )}
    </>
  );
}

export function OverviewItem({
  overview,
  active,
  onSelect,
}: {
  overview?: Overview;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      onClick={onSelect}
      aria-current={active ? "page" : undefined}
      className={`flex w-full shrink-0 gap-3 border-b-2 border-border-default px-3 py-3.5 text-left transition-colors ${active ? "bg-canvas-hover" : "hover:bg-canvas-subtle"}`}
    >
      <span aria-hidden className="pt-0.5 font-mono text-small text-blue-400">
        ◆
      </span>
      <div className="min-w-0 flex-1">
        <div className={`text-body font-semibold leading-snug ${active ? "text-fg-emphasis" : "text-fg-default"}`}>
          What this PR does
        </div>
        <div className="mt-1.5 flex items-center gap-2 text-meta">
          <OverviewStats stats={overview?.stats} />
        </div>
      </div>
    </button>
  );
}

export function ReviewOverview({
  doc,
  findings,
  onFinding,
  unreviewed,
}: {
  doc: FindingsDoc;
  findings: Finding[];
  onFinding: (id: string) => void;
  unreviewed?: boolean;
}) {
  const overview = doc.overview;
  const steps = overview?.sections.filter((section) => section.kind !== "verified") ?? [];
  const checks =
    overview?.sections.filter((section) => section.kind === "verified").flatMap((section) => section.body) ?? [];
  const byFile = new Map<string, Finding[]>();
  for (const finding of findings) {
    const group = byFile.get(finding.location.file) ?? [];
    group.push(finding);
    byFile.set(finding.location.file, group);
  }

  return (
    <article
      className={`mx-auto px-8 py-8 ${steps.some((section) => section.groups) ? "max-w-[1600px]" : "max-w-3xl"}`}
    >
      <p className="hidden text-small font-semibold uppercase tracking-widest text-fg-subtle md:block">Overview</p>
      <h1 className="mt-1 text-title font-semibold leading-tight text-fg-emphasis">{doc.pr.title}</h1>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-small">
        <OverviewStats stats={overview?.stats} />
        <a
          href={doc.pr.url}
          target="_blank"
          rel="noreferrer"
          className="ml-auto inline-flex items-center gap-1 text-fg-muted hover:text-fg-emphasis"
        >
          GitHub <Octicon name="link-external" className="h-3 w-3" />
        </a>
      </div>
      {!unreviewed && <RunNote notes={overview?.notes} />}
      <div className="mt-5">
        {unreviewed ? (
          <p className="text-body leading-relaxed text-fg-muted">Not reviewed in revUI yet.</p>
        ) : overview ? (
          <Prose text={overview.lede} />
        ) : (
          <p className="text-body leading-relaxed text-fg-muted">
            This review was created without an overview. Regenerate it with the updated review skill to include the goal
            and changes.
          </p>
        )}
      </div>
      {unreviewed ? null : findings.length > 0 ? (
        <button
          onClick={() => onFinding(findings[0].id)}
          className="mt-5 rounded-md border border-blue-400/30 bg-blue-500/10 px-3 py-2 text-body font-medium text-blue-300 hover:bg-blue-500/20"
        >
          Review {findings.length} finding{findings.length === 1 ? "" : "s"}
        </button>
      ) : (
        <p className="mt-5 rounded-md border border-border-default bg-canvas-subtle px-3 py-2 text-body text-fg-secondary">
          No findings in this review. You can approve the PR from the sidebar footer.
        </p>
      )}
      <ol aria-label="Overview steps" className="mt-8 border-l border-border-default pl-8">
        {steps.map((section, i) => (
          <OverviewStep key={i} number={i + 1} kind={section.kind} title={section.title}>
            {section.body.map((block, j) => (
              <BlockView key={j} block={block} />
            ))}
            {section.groups && <OverviewGroups key={doc.runId ?? doc.generatedAt} groups={section.groups} />}
          </OverviewStep>
        ))}
        <OverviewStep number={steps.length + 1} kind="review" title="Review summary">
          <FindingsSummary findings={findings} />
          {overview?.notes && overview.notes.length > 0 && <ReviewNotes notes={overview.notes} />}
          {checks.length > 0 && (
            <Collapsible summary="Checks and limits">
              <div className="space-y-3">
                {checks.map((block, i) => (
                  <BlockView key={i} block={block} />
                ))}
              </div>
            </Collapsible>
          )}
        </OverviewStep>
      </ol>
      {findings.length > 0 && (
        <div className="mt-8 border-t border-border-default pt-5">
          <Collapsible summary="Findings by file" hint={`${findings.length}`}>
            <div className="space-y-4">
              {[...byFile].map(([file, group]) => (
                <section key={file}>
                  <h3 className="break-all font-mono text-small text-fg-subtle">{file}</h3>
                  {group.map((finding) => (
                    <button
                      key={finding.id}
                      onClick={() => onFinding(finding.id)}
                      className="mt-1 flex w-full items-start gap-2 rounded px-2 py-2 text-left hover:bg-canvas-hover"
                    >
                      <Badge label={finding.label} blocking={finding.blocking} size="xs" />
                      <span className="text-body text-fg-secondary">{renderInline(finding.title)}</span>
                    </button>
                  ))}
                </section>
              ))}
            </div>
          </Collapsible>
        </div>
      )}
    </article>
  );
}
