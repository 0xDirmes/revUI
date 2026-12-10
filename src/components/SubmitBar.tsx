// Sticky footer of the finding list: live decision tally + a confirm-gated Submit.
// Submit posts inline comments to a *real* PR, so it never fires from a single
// click; the Inline confirm spells out the destination before posting.
import { useEffect, useRef, useState } from "react";
import type { FindingsDoc, Verdict } from "../types";
import { counts, type ReviewEvent } from "../lib/postReview";
import { DECISION_CLASS } from "../lib/verdict";
import {
  getFindings,
  getPendingReview,
  submitReview,
  type PendingReview,
  type SubmitResult,
  type PostedInfo,
} from "../lib/api";
import { reviewRunId } from "../lib/schema";
import { Octicon } from "./Octicon";
import { LaterSubmit } from "./LaterSubmit";

// ?dryRun=1 logs the payload server-side instead of posting. The server also
// honors REVUI_DRY_RUN regardless, so this is intent, not the final gate.
const DRY_RUN = new URLSearchParams(window.location.search).get("dryRun") === "1";
const OWN_PR = "You can't approve your own PR. GitHub doesn't allow it.";

type Phase =
  | { state: "idle" }
  | { state: "confirm" }
  | { state: "posting" }
  | { state: "done"; result: SubmitResult }
  | { state: "error"; message: string };

export function SubmitBar({
  doc,
  prKey,
  flushVerdicts,
  verdicts,
  posted,
  onPosted,
}: {
  doc: FindingsDoc;
  prKey: string;
  flushVerdicts?: () => Promise<void>;
  verdicts: Record<string, Verdict>;
  posted?: PostedInfo | null;
  // Called with the run's posted state after each submit, so finding cards follow it.
  onPosted?: (posted: PostedInfo | null) => void;
}) {
  // Reopen a reviewed PR straight into the "posted" state so its "view review"
  // link survives the remount (the submit result itself is transient). count is
  // null on reviews posted before it was recorded.
  const [phase, setPhase] = useState<Phase>(() =>
    posted
      ? { state: "done", result: { event: posted.event, dryRun: false, posted: posted.count ?? 0, url: posted.url } }
      : { state: "idle" },
  );
  const [current, setCurrent] = useState(posted ?? null);
  const delivered = deliveredBy(current);
  const decidedNow = doc.findings.filter((f) => verdicts[f.id]).map((f) => f.id);
  const since =
    delivered.submits && delivered.decided ? decidedNow.filter((id) => !delivered.decided!.includes(id)) : [];
  const [chosen, setChosen] = useState<ReviewEvent>();
  // undefined while checking GitHub for a draft review, null when there's none.
  // A failed check reads as none: the plain post still surfaces GitHub's error.
  const [pending, setPending] = useState<PendingReview | null | undefined>(undefined);
  const [headChanged, setHeadChanged] = useState(false);
  const [prDraft, setPrDraft] = useState(false);
  // Learned from the pre-check and kept: a PR's author doesn't change.
  const [ownPr, setOwnPr] = useState(false);
  const submitting = useRef(false);
  const c = counts(doc, verdicts);
  const empty = doc.findings.length === 0;
  const toPost = c.accepted + c.modified;
  const event = toPost === 0 ? "APPROVE" : (chosen ?? "COMMENT");
  const ref = `${doc.pr.owner}/${doc.pr.repo}#${doc.pr.number}`;
  const cantApprove = event === "APPROVE" && ownPr;
  // A run whose latest submit commented can still be approved, at the PR's current head.
  const canApproveLater = !!current && current.event !== "APPROVE";

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- a verdict change cancels a pending confirm
    setPhase((current) => (current.state === "confirm" ? { state: "idle" } : current));
  }, [verdicts]);

  useEffect(() => {
    if (phase.state !== "confirm") return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setPhase({ state: "idle" });
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase.state]);

  async function submit() {
    if (submitting.current) return;
    submitting.current = true;
    setPhase({ state: "posting" });
    try {
      await flushVerdicts?.();
      const result = await submitReview(prKey, reviewRunId(doc), verdicts, DRY_RUN, event, !!pending);
      await settle(result);
      setPhase({ state: "done", result });
    } catch (e) {
      setPhase({ state: "error", message: (e as Error).message });
    } finally {
      submitting.current = false;
    }
  }

  // After a real submit, the run's posted state is reloaded from the server: a
  // submit answered with an earlier review posted none of this tab's decisions.
  // If the reload fails, a submit that posted counts what this tab decided.
  async function settle(result: SubmitResult) {
    if (result.dryRun) return;
    const r = await getFindings(prKey).catch(() => null);
    let next: PostedInfo | null;
    if (r && !("empty" in r)) next = r.posted;
    else if (result.idempotent) return;
    else {
      const { url, event, posted: count } = result;
      next = {
        ...current,
        url,
        event,
        count,
        at: null,
        submits: result.submits ?? delivered.submits + 1,
        decided: decidedNow,
      };
    }
    setCurrent(next);
    onPosted?.(next);
  }

  function confirm() {
    setPending(undefined);
    setHeadChanged(false);
    setPrDraft(false);
    setPhase({ state: "confirm" });
    getPendingReview(prKey).then(
      (r) => {
        setPending(r.pending);
        setHeadChanged(r.headChanged);
        setPrDraft(r.prDraft);
        setOwnPr(r.ownPr);
      },
      () => setPending(null),
    );
  }

  return (
    <div className="border-t border-border-default bg-canvas-inset px-4 py-3">
      {empty ? (
        <p className="mb-3 text-small text-fg-muted">No findings. Read the overview, then approve when ready.</p>
      ) : (
        <div className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-small text-fg-muted">
          <Tally n={c.accepted} label="accepted" color={DECISION_CLASS.accept} />
          <Tally n={c.modified} label="modified" color={DECISION_CLASS.modify} />
          <Tally n={c.omitted} label="omitted" color={DECISION_CLASS.omit} />
          <Tally n={c.pending} label="pending" color="var(--color-fg-muted)" />
        </div>
      )}

      {phase.state === "done" ? (
        <>
          <Result result={phase.result} onReset={() => setPhase({ state: "idle" })} />
          {!phase.result.dryRun && (since.length > 0 || canApproveLater) && (
            <LaterSubmit
              flushVerdicts={flushVerdicts}
              doc={doc}
              prKey={prKey}
              verdicts={verdicts}
              since={since}
              afterSubmits={delivered.submits}
              canApprove={canApproveLater}
              onDone={async (result) => {
                await settle(result);
                setPhase({ state: "done", result });
              }}
            />
          )}
        </>
      ) : (
        <div className="space-y-2">
          <div
            role="radiogroup"
            aria-label="Review type"
            className="flex overflow-hidden rounded-md border border-border-default text-small"
          >
            {(["COMMENT", "APPROVE"] as const).map((e) => (
              <button
                key={e}
                role="radio"
                aria-checked={event === e}
                disabled={(e === "COMMENT" && toPost === 0) || (e === "APPROVE" && ownPr)}
                title={e === "APPROVE" && ownPr ? OWN_PR : undefined}
                onClick={() => {
                  setChosen(e);
                  if (phase.state === "confirm") setPhase({ state: "idle" });
                }}
                className={`flex-1 px-2 py-1.5 font-medium transition-colors disabled:cursor-not-allowed disabled:text-fg-subtle ${event === e ? "bg-canvas-hover text-fg-emphasis" : "text-fg-muted hover:bg-canvas-subtle"}`}
              >
                {e === "COMMENT" ? `Comment${toPost ? ` (${toPost})` : ""}` : `Approve${toPost ? ` + ${toPost}` : ""}`}
              </button>
            ))}
          </div>
          {cantApprove && <div className="text-small leading-snug text-red-400">{OWN_PR}</div>}
          {phase.state === "confirm" ? (
            <div className="space-y-1.5 rounded-md border border-amber-500/30 bg-amber-950/20 p-2 text-small leading-snug text-fg-secondary">
              <div>
                {DRY_RUN ? (
                  "Logs the payload to the server console — nothing is posted."
                ) : (
                  <>
                    Posts now to <span className="font-mono text-fg-emphasis">{ref}</span>, visible to everyone.
                  </>
                )}
              </div>
              {prDraft && (
                <div className="text-amber-400">
                  This PR is still a draft.{" "}
                  {event === "APPROVE"
                    ? "GitHub may reject approving a draft."
                    : "The author may still be changing it."}
                </div>
              )}
              {headChanged && (
                <div className="text-amber-400">
                  The PR has new commits since this review.{" "}
                  {event === "APPROVE"
                    ? "The approval applies to the reviewed commit."
                    : "Regenerate the review before submitting comments."}
                </div>
              )}
              {event === "APPROVE" && c.pending > 0 && (
                <div className="text-amber-400">
                  {c.pending} finding{c.pending === 1 ? " is" : "s are"} still undecided.
                </div>
              )}
              {pending &&
                (pending.staleError ? (
                  <div className="text-amber-400">{pending.staleError}</div>
                ) : (
                  <div className="text-blue-300">
                    You have a{" "}
                    <a href={pending.url} target="_blank" rel="noreferrer" className="underline">
                      draft review
                    </a>{" "}
                    on GitHub with {pending.comments} comment{pending.comments === 1 ? "" : "s"}.{" "}
                    {event === "APPROVE"
                      ? "It will be submitted with your approval."
                      : "These comments will be added to it and submitted together."}
                  </div>
                ))}
              <div className="flex gap-2 pt-1">
                <button
                  onClick={submit}
                  disabled={
                    pending === undefined ||
                    !!pending?.staleError ||
                    cantApprove ||
                    (event === "COMMENT" && headChanged && !DRY_RUN) ||
                    (event === "COMMENT" && toPost === 0)
                  }
                  className={`flex-1 rounded-md px-3 py-1.5 text-small font-medium text-fg-on-emphasis disabled:opacity-50 ${DRY_RUN ? "bg-amber-600 enabled:hover:bg-amber-500" : "bg-green-600 enabled:hover:bg-green-500"}`}
                >
                  {pending === undefined
                    ? "Checking GitHub…"
                    : event === "APPROVE"
                      ? "Confirm approval"
                      : `Confirm ${toPost} comment${toPost === 1 ? "" : "s"}`}
                </button>
                <button
                  onClick={() => setPhase({ state: "idle" })}
                  className="rounded-md px-3 py-1.5 text-small text-fg-muted hover:bg-canvas-subtle"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              disabled={phase.state === "posting" || cantApprove || (event === "COMMENT" && toPost === 0)}
              onClick={confirm}
              className={`w-full rounded-md px-3 py-2 text-body font-medium transition-colors disabled:cursor-not-allowed disabled:border disabled:border-border-default disabled:bg-transparent disabled:text-fg-subtle ${DRY_RUN ? "bg-amber-600/90 text-fg-on-emphasis hover:bg-amber-600" : "bg-green-600 text-fg-on-emphasis hover:bg-green-500"}`}
            >
              {phase.state === "posting"
                ? "Posting…"
                : event === "APPROVE"
                  ? DRY_RUN
                    ? "Dry-run approve"
                    : "Approve PR"
                  : DRY_RUN
                    ? "Dry-run submit"
                    : "Submit review"}
            </button>
          )}
        </div>
      )}

      {phase.state === "error" && <div className="mt-2 text-small leading-snug text-red-400">{phase.message}</div>}
    </div>
  );
}

// What the run's submits so far decided. decided is null on runs posted before
// it was recorded: they offer no later submit.
function deliveredBy(posted: PostedInfo | null | undefined) {
  return {
    submits: posted ? (posted.submits ?? 1) : 0,
    decided: posted ? (posted.decided ?? null) : ([] as string[] | null),
  };
}

// color is a text color class; the dot takes it through bg-current.
function Tally({ n, label, color }: { n: number; label: string; color: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`inline-block h-2 w-2 rounded-full bg-current ${color}`} style={{ opacity: n ? 1 : 0.3 }} />
      <span className={n ? "text-fg-default" : ""}>{n}</span> {label}
    </span>
  );
}

function Result({ result, onReset }: { result: SubmitResult; onReset: () => void }) {
  return (
    <div className="space-y-1.5">
      {result.dryRun ? (
        <div className="text-small text-amber-400">
          Dry run — {result.event === "APPROVE" ? "approval and " : ""}
          {result.posted} comment{result.posted === 1 ? "" : "s"} logged to the server console.
        </div>
      ) : result.url ? (
        <a
          href={result.url}
          target="_blank"
          rel="noreferrer"
          className="block truncate text-small text-green-400 underline underline-offset-2 hover:text-green-300"
        >
          <Octicon name="check" className="inline-block h-4 w-4 align-text-bottom" />{" "}
          {result.event === "APPROVE" ? "Approved" : "Posted"}
          {result.posted ? ` ${result.posted}` : ""} — view review
        </a>
      ) : (
        <div className="text-small text-green-400">
          <Octicon name="check" className="inline-block h-4 w-4 align-text-bottom" />{" "}
          {result.posted
            ? `Posted ${result.posted} comment${result.posted === 1 ? "" : "s"}.`
            : result.event === "APPROVE"
              ? "PR approved."
              : "Review posted."}
        </div>
      )}
      {result.dryRun && (
        <button
          onClick={onReset}
          className="text-small text-fg-subtle underline underline-offset-2 hover:text-fg-secondary"
        >
          done
        </button>
      )}
    </div>
  );
}
