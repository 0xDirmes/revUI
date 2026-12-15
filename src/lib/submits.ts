// A run can be submitted more than once: the first submit posts what was decided
// then, and each later one posts only the findings decided since. posted.json
// keeps one record per submit, with the findings it decided, so the server, the
// app and other consumers agree on what is already submitted and what is pending.
import type { Verdict } from "./schema.ts";

export type SubmitRecord = {
  url: string | null;
  count: number | null;
  at: string | null;
  decided?: string[];
  // The review's event. Records from before events were kept leave it out.
  event?: "COMMENT" | "APPROVE";
};
// posted.json: the latest submit's fields, every comment URL so far, and the history.
export type Delivery = SubmitRecord & { submits?: SubmitRecord[] };

type Doc = { findings: { id: string }[] };
type Verdicts = Record<string, Verdict | undefined>;

// Each submit of the run, oldest first. A record from before submits were kept is one submit.
export function submitHistory(posted: Delivery | null | undefined): SubmitRecord[] {
  if (!posted) return [];
  if (Array.isArray(posted.submits)) return posted.submits;
  const { url = null, count = null, at = null, decided, event } = posted;
  return [{ url, count, at, ...(decided && { decided }), ...(event && { event }) }];
}

// The findings an earlier submit decided. A submit recorded without its findings
// counts every finding decided now, so an old run never reposts.
export function submittedIds(posted: Delivery | null | undefined, verdicts: Verdicts): Set<string> {
  const ids = new Set<string>();
  for (const record of submitHistory(posted)) {
    const decided = record.decided ?? Object.keys(verdicts).filter((id) => verdicts[id]);
    for (const id of decided) ids.add(id);
  }
  return ids;
}

// Findings with a decision that no submit has posted yet, in the run's order.
export function decidedSince(doc: Doc, verdicts: Verdicts, posted: Delivery | null | undefined): string[] {
  const done = submittedIds(posted, verdicts);
  return doc.findings.filter((f) => verdicts[f.id] && !done.has(f.id)).map((f) => f.id);
}

// Findings no submit has decided: still pending for the pull request, whatever
// the run's saved decisions say.
export function unsubmitted(doc: Doc, verdicts: Verdicts, posted: Delivery | null | undefined): string[] {
  const done = submittedIds(posted, verdicts);
  return doc.findings.filter((f) => !done.has(f.id)).map((f) => f.id);
}

// The API flattens all prior submissions into one list of decided IDs.
// Older reviews have no list, so their decisions must never be sent again.
export function wasSubmitted(posted: { decided?: string[] } | null | undefined, id: string): boolean {
  return !!posted && (!posted.decided || posted.decided.includes(id));
}
