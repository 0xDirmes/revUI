// After a run is submitted, the reviewer can still decide findings it left
// pending (an agent's proposed decisions, say) and submit those on their own.
// The server posts only the findings decided since, on the reviewed commit.
import { useState } from "react";
import type { FindingsDoc, Verdict } from "../types";
import { submitReview, type SubmitResult } from "../lib/api";
import { reviewRunId } from "../lib/schema";

const DRY_RUN = new URLSearchParams(window.location.search).get("dryRun") === "1";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function LaterSubmit({
  doc,
  prKey,
  flushVerdicts,
  verdicts,
  since,
  afterSubmits,
  onDone,
}: {
  doc: FindingsDoc;
  prKey: string;
  flushVerdicts?: () => Promise<void>;
  verdicts: Record<string, Verdict>;
  // The findings decided since the last submit.
  since: string[];
  afterSubmits: number;
  onDone: (result: SubmitResult) => void;
}) {
  const [state, setState] = useState<"idle" | "confirm" | "posting">("idle");
  const [error, setError] = useState<string | null>(null);
  const comments = since.filter((id) => verdicts[id]?.decision !== "omit").length;
  const ref = `${doc.pr.owner}/${doc.pr.repo}#${doc.pr.number}`;

  async function submit() {
    setState("posting");
    setError(null);
    try {
      await flushVerdicts?.();
      onDone(await submitReview(prKey, reviewRunId(doc), verdicts, DRY_RUN, "COMMENT", false, afterSubmits));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setState("idle");
    }
  }

  return (
    <div className="mt-2 space-y-1.5 text-small leading-snug text-fg-secondary">
      <div>{plural(since.length, "finding")} decided since the last submit.</div>
      {state === "confirm" ? (
        <div className="space-y-1.5 rounded-md border border-amber-500/30 bg-amber-950/20 p-2">
          <div>
            Posts a review to <span className="font-mono text-fg-emphasis">{ref}</span> with{" "}
            {comments ? plural(comments, "comment") : "no comments"}, on the reviewed commit.
          </div>
          <div className="flex gap-2 pt-1">
            <button
              onClick={submit}
              className="flex-1 rounded-md bg-green-600 px-3 py-1.5 font-medium text-fg-on-emphasis enabled:hover:bg-green-500"
            >
              {comments ? `Confirm ${plural(comments, "comment")}` : "Confirm review"}
            </button>
            <button
              onClick={() => setState("idle")}
              className="rounded-md px-3 py-1.5 text-fg-muted hover:bg-canvas-subtle"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          disabled={state === "posting"}
          onClick={() => setState("confirm")}
          className="w-full rounded-md bg-green-600 px-3 py-2 text-body font-medium text-fg-on-emphasis hover:bg-green-500 disabled:opacity-50"
        >
          {state === "posting" ? "Posting…" : `Submit ${since.length} more`}
        </button>
      )}
      {error && <div className="text-red-400">{error}</div>}
    </div>
  );
}
