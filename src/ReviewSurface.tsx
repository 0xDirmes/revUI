// The review surface: list of findings on the left, the selected finding on the
// right. Main info is visible inline (the comment, the code, the verification,
// the verdict); the explanation reads as a narrative with each concept it leans
// on woven in as an inline expandable. Depth on demand.
import { useEffect, useRef, useState, type Ref, type ReactNode, type RefObject } from "react";
import type { FindingsDoc, Finding, Verdict } from "./types";
import { Badge } from "./components/Badge";
import { BlockView } from "./components/Blocks";
import { Collapsible } from "./components/Collapsible";
import { SupportingEvidence } from "./components/SupportingEvidence";
import { Verification } from "./components/Verification";
import { FindingSource } from "./components/FindingSource";
import { VerdictActions, VerdictButtons, type VerdictHandle, type VerdictMode } from "./components/VerdictActions";
import { SuggestedComment } from "./components/SuggestedComment";
import { ShortcutBar } from "./components/ShortcutBar";
import { StackNav, type StackHandle } from "./components/StackNav";
import { OpenInGitHub } from "./components/OpenInGitHub";
import { SubmitBar } from "./components/SubmitBar";
import { OverviewItem, ReviewOverview } from "./components/ReviewOverview";
import { SEVERITY_LABEL } from "./lib/labels";
import { effectiveComment } from "./lib/effectiveComment";
import { ExpandProvider, type ExpandSignal } from "./lib/expand";
import type { PostedInfo } from "./lib/api";
import { FindingsDocProvider } from "./lib/doc";
import { Octicon } from "./components/Octicon";
import { Logo } from "./components/Logo";
import { PrStateIcon } from "./components/PrStateIcon";
import { useLiveSignals } from "./lib/useLiveSignals";
import { ThemeToggle } from "./components/ThemeToggle";
import { renderInline } from "./lib/inline";
import { changeKind } from "./lib/changeStats";
import { PrChangeStats, KIND_ICON, KIND_TITLE } from "./components/PrChangeStats";
import { DecisionIcon } from "./components/DecisionIcon";
import { DecisionStrip, ShowToSubmit } from "./components/CollapsedSidebar";
import { SidebarToggle } from "./components/SidebarToggle";
import { counts, effectiveBody } from "./lib/postReview";
import { useNarrow } from "./lib/useNarrow";
import { useSwipe } from "./lib/useSwipe";

function FileLine({ file, line, className }: { file: string; line: number; className: string }) {
  return (
    <span className={`flex min-w-0 ${className}`}>
      <span className="truncate text-fg-subtle">{file.split("/").pop()}</span>
      <span className="shrink-0 text-fg-secondary">:{line}</span>
    </span>
  );
}

const SEVERITY_CLASS = {
  "must-fix": "text-severity-must-fix",
  "should-consider": "text-severity-should-consider",
  nit: "text-severity-nit",
} as const;

function FindingHeader({ doc, finding }: { doc: FindingsDoc; finding: Finding }) {
  const [copied, setCopied] = useState(false);
  const path = `${finding.location.file}:${finding.location.line}`;
  return (
    <div className="mt-2 flex items-center gap-2 text-small">
      <span className={`inline-flex shrink-0 items-center gap-1.5 ${SEVERITY_CLASS[finding.severity]}`}>
        <span className="inline-block h-2 w-2 rounded-full bg-current" />
        {SEVERITY_LABEL[finding.severity]}
      </span>
      <span className="text-fg-subtle">·</span>
      <span className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-border-default bg-canvas-subtle px-2 py-0.5 font-mono text-small text-fg-secondary">
        <span title={path} className="min-w-0 truncate text-left [direction:rtl]">
          <bdi>{path}</bdi>
        </span>
        <button
          aria-label="Copy path"
          title={copied ? "Copied" : "Copy path"}
          onClick={() => {
            void navigator.clipboard.writeText(path);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
          }}
          className="shrink-0 text-fg-muted hover:text-fg-emphasis"
        >
          <Octicon name={copied ? "check" : "copy"} className="h-3.5 w-3.5" />
        </button>
      </span>
      <span className="ml-auto shrink-0">
        <OpenInGitHub doc={doc} location={finding.location} />
      </span>
    </div>
  );
}

function TopBar({
  doc,
  prKey,
  decided,
  total,
  stackRef,
  lead,
  position,
  goHome,
}: {
  doc: FindingsDoc;
  prKey: string;
  decided: number;
  total: number;
  position?: string;
  stackRef?: Ref<StackHandle>;
  lead?: ReactNode;
  goHome: () => void;
}) {
  const { count } = useLiveSignals(prKey);
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border-default bg-canvas px-4 text-body">
      {lead}
      <button
        onClick={goHome}
        className="relative flex items-center gap-2 text-fg-default hover:text-fg-emphasis"
        title={count > 0 ? `${count} review${count === 1 ? "" : "s"} waiting for you` : "Inbox"}
      >
        <Logo className="h-7 w-7" />
        <span className="hidden text-body font-semibold md:inline">revUI</span>
        {count > 0 && (
          <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-small font-bold leading-none text-black">
            {count > 9 ? "9+" : count}
          </span>
        )}
      </button>
      <span className="hidden text-fg-disabled md:inline">/</span>
      <a
        href={doc.pr.url}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1.5 font-mono text-body text-fg-secondary hover:text-fg-emphasis"
      >
        <PrStateIcon prKey={prKey} />
        <span className="hidden md:inline">
          {doc.pr.owner}/{doc.pr.repo}
        </span>{" "}
        <span className="text-blue-400">#{doc.pr.number}</span>
      </a>
      <span className="min-w-0 truncate font-medium text-fg-emphasis">{doc.pr.title}</span>
      {position && <span className="shrink-0 font-mono text-small text-fg-muted md:hidden">{position}</span>}
      <span className="ml-auto hidden whitespace-nowrap text-small text-fg-muted md:inline">
        {total === 0 ? "no findings" : `${decided}/${total} decided`}
      </span>
      <span className="ml-auto flex md:ml-0">
        <StackNav prKey={prKey} ref={stackRef} />
      </span>
      <a
        href={doc.pr.url}
        target="_blank"
        rel="noreferrer"
        className="hidden md:inline-flex items-center gap-1 rounded border border-border-default px-2 py-1 text-small text-fg-muted hover:bg-canvas-subtle"
      >
        <Octicon name="link-external" className="h-3 w-3" /> GitHub
      </a>
      <span className="hidden md:contents">
        <ThemeToggle />
      </span>
    </header>
  );
}

type Props = {
  prototypeFooter?: ReactNode;
  unreviewed?: boolean; // no findings.json yet: nothing to submit
  // PROTOTYPE (?prototype=landing): a pinned lead item above the finding list,
  // and the detail pane to show while it is selected (currentId not a finding).
  prototypeLead?: { item: ReactNode; detail: ReactNode };
  doc: FindingsDoc;
  prKey: string;
  // An agent's proposed decisions on pending findings, shown on their cards.
  proposed?: Record<string, Verdict>;
  posted: PostedInfo | null;
  onPosted?: (posted: PostedInfo | null) => void;
  commentPrefix?: string;
  findings: Finding[];
  currentId: string | null;
  setCurrentId: (id: string | null) => void;
  next: () => void;
  flushVerdicts?: () => Promise<void>;
  // Leaves for the inbox. Defaults to going straight there.
  goHome?: () => void;
  verdicts: Record<string, Verdict>;
  setVerdict: (id: string, v: Verdict | undefined) => void;
  verdictRef: Ref<VerdictHandle>;
  stackRef?: Ref<StackHandle>;
  expand: ExpandSignal;
  // Collapsed to the strip of decision icons. Without a setter the sidebar
  // stays expanded and the Top bar has no toggle (the prototypes).
  sidebarCollapsed?: boolean;
  setSidebarCollapsed?: (collapsed: boolean) => void;
};

export function ReviewSurface({
  prototypeFooter,
  unreviewed,
  prototypeLead,
  doc,
  prKey,
  proposed,
  posted,
  onPosted,
  commentPrefix,
  findings,
  currentId,
  setCurrentId,
  next,
  flushVerdicts,
  goHome = () => (window.location.href = "/"),
  verdicts,
  setVerdict,
  verdictRef,
  stackRef,
  expand,
  sidebarCollapsed = false,
  setSidebarCollapsed,
}: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const lastClicked = useRef<string | undefined>(undefined);
  useEffect(() => {
    const clicked = lastClicked.current;
    lastClicked.current = undefined;
    if (currentId === clicked) return;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
    if (currentId === null) listRef.current?.scrollTo({ top: 0, behavior });
    else listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest", behavior });
  }, [currentId, sidebarCollapsed]);
  // On a phone the list and the detail take turns on the full screen, with the
  // detail first; the desktop collapse setting doesn't apply.
  const narrow = useNarrow();
  const [listOpen, setListOpen] = useState(false);
  // On a phone, Submit gets its own page, opened after the last finding.
  const [submitOpen, setSubmitOpen] = useState(false);
  const [mode, setMode] = useState<VerdictMode>(null);
  const select = (id: string) => {
    lastClicked.current = id;
    setCurrentId(id);
    setListOpen(false);
    setSubmitOpen(false);
  };
  const advance = () => {
    if (narrow && currentId === findings.at(-1)?.id) setSubmitOpen(true);
    else next();
  };
  const collapsed = !narrow && !!setSidebarCollapsed && sidebarCollapsed;
  // Swipe a finding right to accept it or left to omit it, like the A and X keys.
  const verdicts$ = verdictRef as RefObject<VerdictHandle | null>;
  const swipe = useSwipe(narrow, (intent) => {
    const handle = verdicts$.current;
    if (!handle || handle.isEditing()) return;
    if (intent === "accept") handle.accept();
    else handle.omit();
  });
  const asideClass = narrow ? (listOpen ? "w-full" : "hidden") : collapsed ? "w-12" : "w-80";
  // Stats, overview item and Submit stay mounted while collapsed, so a chosen
  // review type and an open Inline confirm survive a toggle.
  const expandedOnly = collapsed ? "hidden" : "contents";

  const finding = findings.find((f) => f.id === currentId);
  const verdict = finding ? verdicts[finding.id] : undefined;
  const done = findings.filter((f) => verdicts[f.id]).length;
  const hasOverview = !!doc.overview || findings.length === 0;
  const tally = counts(doc, verdicts);
  // The comments Submit posts: accepted and modified findings, like buildComments.
  // Only what the next submit sends, as in SubmitBar: earlier submits' findings are left out.
  const toPost = findings.filter(
    (f) => !posted?.decided?.includes(f.id) && ["accept", "modify"].includes(verdicts[f.id]?.decision ?? ""),
  );

  return (
    <ExpandProvider signal={expand}>
      <FindingsDocProvider value={doc}>
        <div className="flex h-dvh flex-col">
          <TopBar
            doc={doc}
            prKey={prKey}
            decided={done}
            total={findings.length}
            stackRef={stackRef}
            position={finding && !submitOpen ? `${findings.indexOf(finding) + 1}/${findings.length}` : undefined}
            goHome={goHome}
            lead={
              narrow && submitOpen ? (
                <button aria-label="Back to findings" onClick={() => setSubmitOpen(false)} className="text-fg-muted">
                  <Octicon name="chevron-right" className="h-5 w-5 rotate-180" />
                </button>
              ) : (
                (narrow || setSidebarCollapsed) && (
                  <SidebarToggle
                    collapsed={narrow ? !listOpen : collapsed}
                    onToggle={() => (narrow ? setListOpen((o) => !o) : setSidebarCollapsed?.(!collapsed))}
                  />
                )
              )
            }
          />
          <div className="flex min-h-0 flex-1">
            {/* List */}
            <aside className={`flex ${asideClass} shrink-0 flex-col border-r border-border-default bg-canvas-inset`}>
              <div className={`${collapsed ? "hidden" : "block"} border-b border-border-default px-4 py-2 text-small`}>
                <PrChangeStats prKey={prKey} />
              </div>
              <div className={expandedOnly}>
                {prototypeLead?.item ??
                  (hasOverview && (
                    <OverviewItem
                      overview={doc.overview}
                      active={!finding}
                      onSelect={() => {
                        setCurrentId(null);
                        setListOpen(false);
                        setSubmitOpen(false);
                      }}
                    />
                  ))}
              </div>
              <div ref={listRef} className={`min-h-0 flex-1 overflow-y-auto ${collapsed ? "py-1" : ""}`}>
                {collapsed && (
                  <DecisionStrip findings={findings} verdicts={verdicts} currentId={currentId} onSelect={select} />
                )}
                {!collapsed &&
                  findings.map((f, i) => {
                    const active = f.id === currentId;
                    return (
                      <button
                        key={f.id}
                        onClick={() => select(f.id)}
                        aria-current={active ? "true" : undefined}
                        className={`relative block w-full border-b border-border-default px-3 py-2.5 text-left transition-colors ${
                          active ? "bg-canvas-hover" : "hover:bg-canvas-subtle"
                        }`}
                      >
                        {active && (
                          <span
                            aria-hidden
                            className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r bg-blue-400"
                          />
                        )}
                        <div className="flex gap-2.5">
                          <DecisionIcon decision={verdicts[f.id]?.decision} className="mt-0.5" />
                          <div
                            className={`min-w-0 flex-1 text-body font-semibold leading-snug ${active ? "text-fg-emphasis" : "text-fg-default"}`}
                          >
                            {renderInline(f.title)}
                          </div>
                          <span className="flex shrink-0 items-start gap-1.5 font-mono text-meta tabular-nums text-fg-subtle">
                            <span title={KIND_TITLE[changeKind(f.location.file)]} className="text-fg-muted">
                              <Octicon name={KIND_ICON[changeKind(f.location.file)]} className="h-3.5 w-3.5" />
                            </span>
                            {i + 1}
                          </span>
                        </div>
                        {/* Meta runs the full width under the index column, so the file name has room. */}
                        <div className="mt-1 flex items-center justify-between gap-2 pl-[26px]">
                          <Badge {...effectiveComment(f, verdicts[f.id])} size="xs" />
                          <FileLine
                            file={f.location.file}
                            line={f.location.line}
                            className="justify-end font-mono text-meta text-fg-subtle"
                          />
                        </div>
                      </button>
                    );
                  })}
              </div>
              {collapsed && !unreviewed && (
                <ShowToSubmit toPost={tally.accepted + tally.modified} onExpand={() => setSidebarCollapsed?.(false)} />
              )}
              {narrow && !unreviewed && !prototypeFooter && (
                <button
                  onClick={() => {
                    setSubmitOpen(true);
                    setListOpen(false);
                  }}
                  className="m-3 rounded-md border border-border-default bg-canvas-subtle py-3 text-body font-medium text-green-400"
                >
                  Finish review
                </button>
              )}
              <div className={narrow ? "hidden" : expandedOnly}>
                {prototypeFooter ??
                  (!unreviewed && !narrow && (
                    <SubmitBar
                      flushVerdicts={flushVerdicts}
                      doc={doc}
                      prKey={prKey}
                      verdicts={verdicts}
                      posted={posted}
                      onPosted={onPosted}
                    />
                  ))}
              </div>
            </aside>

            {/* Detail: scrolling content above, the shortcut strip pinned below it. */}
            <main className={`${narrow && listOpen ? "hidden" : "flex"} min-h-0 min-w-0 flex-1 flex-col`}>
              {swipe.dx !== 0 && (
                <div
                  aria-hidden
                  style={{ width: Math.abs(swipe.dx), opacity: 0.4 + 0.6 * swipe.progress }}
                  className={`pointer-events-none fixed inset-y-0 z-10 flex items-center justify-center overflow-hidden text-body font-semibold text-white ${
                    swipe.dx > 0 ? "left-0 bg-green-600" : "right-0 bg-red-600"
                  }`}
                >
                  {swipe.dx > 0 ? "Accept" : "Omit"}
                </div>
              )}
              <div key={currentId} className="min-h-0 flex-1 overflow-y-auto">
                {narrow && submitOpen ? (
                  <div className="space-y-4 px-4 py-5">
                    <h1 className="text-title font-semibold text-fg-emphasis">Finish review</h1>
                    {toPost.length === 0 ? (
                      <p className="text-body text-fg-secondary">No comments to post.</p>
                    ) : (
                      toPost.map((f) => (
                        <div key={f.id} className="space-y-1.5">
                          <button
                            onClick={() => select(f.id)}
                            className="text-left text-body font-medium text-fg-default"
                          >
                            {renderInline(f.title)}
                          </button>
                          <SuggestedComment
                            finding={f}
                            decision={verdicts[f.id].decision}
                            posted={posted}
                            {...effectiveComment(f, verdicts[f.id])}
                            body={effectiveBody(f, verdicts[f.id])}
                            edited={verdicts[f.id].decision === "modify"}
                            prefix={commentPrefix}
                            location={f.location}
                          />
                        </div>
                      ))
                    )}
                  </div>
                ) : !finding ? (
                  (prototypeLead?.detail ?? (
                    <ReviewOverview doc={doc} findings={findings} onFinding={setCurrentId} unreviewed={unreviewed} />
                  ))
                ) : (
                  <div
                    {...swipe.handlers}
                    style={swipe.dx ? { transform: `translateX(${swipe.dx}px)` } : undefined}
                    className="relative mx-auto max-w-[70rem] px-4 py-5 md:px-8 md:py-8"
                  >
                    <h1 className="text-title font-semibold leading-tight text-fg-emphasis">
                      {renderInline(finding.title)}
                    </h1>
                    <FindingHeader doc={doc} finding={finding} />

                    {/* Actions right under the header, ahead of the comment and explanation,
              so they stay put when flipping between findings. Keyed per finding
              to reset local state on navigation. */}
                    <div key={`${finding.id}:verdict`} className="mt-5">
                      <VerdictActions
                        ref={verdictRef}
                        finding={finding}
                        verdict={verdict}
                        proposed={proposed?.[finding.id]}
                        posted={posted}
                        commentPrefix={commentPrefix}
                        onVerdict={(v) => setVerdict(finding.id, v)}
                        onNext={advance}
                        onModeChange={setMode}
                      />
                    </div>

                    {/* Explanation: narrative + primary code, concepts woven in as inline expandables */}
                    <div className="mt-5 space-y-3">
                      {finding.body.map((b, i) => (
                        <BlockView key={i} block={b} />
                      ))}
                    </div>

                    <div className="mt-5">
                      <Verification v={finding.verification} />
                    </div>

                    {finding.source && (
                      <div className="mt-3">
                        <FindingSource source={finding.source} />
                      </div>
                    )}

                    {finding.screenshots && (
                      <figure className="mt-7" aria-label="Screenshot evidence">
                        <div className="grid gap-3 sm:grid-cols-2">
                          {(["before", "after"] as const).map((stage) => (
                            <div key={stage}>
                              <span className="text-sm font-medium">{stage === "before" ? "Before" : "After"}</span>
                              <img
                                className="w-full rounded border"
                                src={finding.screenshots?.[stage]}
                                alt={`${stage} the fix`}
                              />
                            </div>
                          ))}
                        </div>
                        <figcaption className="mt-2 text-sm">{finding.screenshots.caption}</figcaption>
                      </figure>
                    )}
                    {finding.supportingEvidence.length > 0 && (
                      <div className="mt-7">
                        <Collapsible summary="Supporting evidence" hint={`${finding.supportingEvidence.length}`}>
                          <SupportingEvidence items={finding.supportingEvidence} />
                        </Collapsible>
                      </div>
                    )}
                  </div>
                )}
              </div>
              {!narrow && <ShortcutBar />}
              {/* Stays mounted while hidden, so a post in flight keeps its state. */}
              {narrow && !unreviewed && (
                <div className={submitOpen ? undefined : "hidden"}>
                  <SubmitBar
                    flushVerdicts={flushVerdicts}
                    doc={doc}
                    prKey={prKey}
                    verdicts={verdicts}
                    posted={posted}
                    onPosted={onPosted}
                  />
                </div>
              )}
              {narrow && finding && !submitOpen && (
                <div className="shrink-0 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                  {mode ? (
                    <div className="flex w-full divide-x divide-border-default overflow-hidden rounded-md border border-border-default bg-canvas-subtle text-body font-medium">
                      <button onClick={() => verdicts$.current?.cancel()} className="flex-1 py-3 text-fg-secondary">
                        Cancel
                      </button>
                      <button onClick={() => verdicts$.current?.save()} className="flex-1 py-3 text-green-400">
                        {mode === "feedback" ? "Save feedback" : "Save"}
                      </button>
                    </div>
                  ) : (
                    <VerdictButtons
                      wide
                      className="flex w-full"
                      decided={verdict?.decision}
                      onAccept={() => verdicts$.current?.accept()}
                      onEdit={() => verdicts$.current?.modify()}
                      onOmit={() => verdicts$.current?.omit()}
                    />
                  )}
                </div>
              )}
            </main>
          </div>
        </div>
      </FindingsDocProvider>
    </ExpandProvider>
  );
}
