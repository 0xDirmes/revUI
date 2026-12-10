// After a run is submitted, the reviewer can still decide findings it left
// pending (an agent's proposed decisions, say) and submit those on their own.
// The server posts only the findings decided since, on the reviewed commit.
//
// Until the run's latest submit is an approval, the reviewer can also approve:
// the approval is pinned to the PR's current head, whatever it is now, and
// carries any findings decided since.
import { useState } from "react";
import type { FindingsDoc, Verdict } from "../types";
import { getPendingReview, submitReview, type SubmitResult } from "../lib/api";
import { reviewRunId } from "../lib/schema";

const DRY_RUN = new URLSearchParams(window.location.search).get("dryRun") === "1";
const OWN_PR = "You can't approve your own PR. GitHub doesn't allow it.";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// The PR facts an approval needs, read from GitHub when the reviewer asks to approve.
type Head = { sha: string | null; ownPr: boolean; prDraft: boolean };

type State =
  | { state: "idle" }
  | { state: "confirm-comment" }
  // head is undefined while GitHub is checked.
  | { state: "confirm-approve"; head?: Head }
  | { state: "posting" };

export function LaterSubmit({
  doc,
  prKey,
  flushVerdicts,
  verdicts,
  since,
  afterSubmits,
  canApprove,
  onDone,
}: {
  doc: FindingsDoc;
  prKey: string;
  flushVerdicts?: () => Promise<void>;
  verdicts: Record<string, Verdict>;
  // The findings decided since the last submit.
  since: string[];
  afterSubmits: number;
  // The run's latest submit is not an approval.
  canApprove: boolean;
  onDone: (result: SubmitResult) => void;
}) {
  const [phase, setPhase] = useState<State>({ state: "idle" });
  const [error, setError] = useState<string | null>(null);
  const comments = since.filter((id) => verdicts[id]?.decision !== "omit").length;
  const ref = `${doc.pr.owner}/${doc.pr.repo}#${doc.pr.number}`;

  async function submit(approveHead?: string) {
    setPhase({ state: "posting" });
    setError(null);
    try {
      await flushVerdicts?.();
      const event = approveHead ? "APPROVE" : "COMMENT";
      onDone(await submitReview(prKey, reviewRunId(doc), verdicts, DRY_RUN, event, false, afterSubmits, approveHead));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPhase({ state: "idle" });
    }
  }

  function confirmApprove() {
    setError(null);
    setPhase({ state: "confirm-approve" });
    getPendingReview(prKey).then(
      (r) =>
        setPhase((p) =>
          p.state === "confirm-approve" ? { ...p, head: { sha: r.headSha, ownPr: r.ownPr, prDraft: r.prDraft } } : p,
        ),
      (e) => {
        setPhase({ state: "idle" });
        setError(`Could not read the PR head: ${(e as Error).message}`);
      },
    );
  }

  const cancel = (
    <button
      onClick={() => setPhase({ state: "idle" })}
      className="rounded-md px-3 py-1.5 text-fg-muted hover:bg-canvas-subtle"
    >
      Cancel
    </button>
  );
  const head = phase.state === "confirm-approve" ? phase.head : undefined;

  return (
    <div className="mt-2 space-y-1.5 text-small leading-snug text-fg-secondary">
      {since.length > 0 && <div>{plural(since.length, "finding")} decided since the last submit.</div>}
      {phase.state === "confirm-comment" ? (
        <div className="space-y-1.5 rounded-md border border-amber-500/30 bg-amber-950/20 p-2">
          <div>
            Posts a review to <span className="font-mono text-fg-emphasis">{ref}</span> with{" "}
            {comments ? plural(comments, "comment") : "no comments"}, on the reviewed commit.
          </div>
          <div className="flex gap-2 pt-1">
            <button
              onClick={() => submit()}
              className="flex-1 rounded-md bg-green-600 px-3 py-1.5 font-medium text-fg-on-emphasis enabled:hover:bg-green-500"
            >
              {comments ? `Confirm ${plural(comments, "comment")}` : "Confirm review"}
            </button>
            {cancel}
          </div>
        </div>
      ) : phase.state === "confirm-approve" ? (
        <div className="space-y-1.5 rounded-md border border-amber-500/30 bg-amber-950/20 p-2">
          <div>
            {DRY_RUN ? "Logs the approval to the server console — nothing is posted. " : ""}
            Approves <span className="font-mono text-fg-emphasis">{ref}</span> at its current head
            {head?.sha ? (
              <>
                {" "}
                <span className="font-mono text-fg-emphasis">{head.sha.slice(0, 7)}</span>
              </>
            ) : (
              ""
            )}
            {comments ? `, with ${plural(comments, "comment")}` : ""}.
          </div>
          {head?.sha && doc.headSha && head.sha !== doc.headSha && (
            <div className="text-amber-400">The PR has new commits since this review.</div>
          )}
          {head?.prDraft && (
            <div className="text-amber-400">This PR is still a draft. GitHub may reject approving it.</div>
          )}
          {head?.ownPr && <div className="text-red-400">{OWN_PR}</div>}
          {head && !head.sha && <div className="text-red-400">Could not read the PR head from GitHub.</div>}
          <div className="flex gap-2 pt-1">
            <button
              onClick={() => head?.sha && submit(head.sha)}
              disabled={!head?.sha || head.ownPr}
              className="flex-1 rounded-md bg-green-600 px-3 py-1.5 font-medium text-fg-on-emphasis enabled:hover:bg-green-500 disabled:opacity-50"
            >
              {head === undefined ? "Checking GitHub…" : "Confirm approval"}
            </button>
            {cancel}
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          {since.length > 0 && (
            <button
              disabled={phase.state === "posting"}
              onClick={() => setPhase({ state: "confirm-comment" })}
              className="flex-1 rounded-md bg-green-600 px-3 py-2 text-body font-medium text-fg-on-emphasis hover:bg-green-500 disabled:opacity-50"
            >
              {phase.state === "posting" ? "Posting…" : `Submit ${since.length} more`}
            </button>
          )}
          {canApprove && (
            <button
              disabled={phase.state === "posting"}
              onClick={confirmApprove}
              className="flex-1 rounded-md border border-green-600 px-3 py-2 text-body font-medium text-green-400 hover:bg-green-950/30 disabled:opacity-50"
            >
              {phase.state === "posting" && since.length === 0
                ? "Posting…"
                : `Approve PR${comments ? ` + ${comments}` : ""}`}
            </button>
          )}
        </div>
      )}
      {error && <div className="text-red-400">{error}</div>}
    </div>
  );
}
