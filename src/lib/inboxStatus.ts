import type { InboxRow } from "./api";

// A finished review is one boolean (reviewed) plus counts; this collapses that
// into the state the inbox actually renders. "done" = every finding decided
// (accepted OR omitted), not "all accepted" — an all-omitted review is finished.
export type ReviewState = "unreviewed" | "unread" | "clean" | "triaging" | "done";

type Input = Pick<InboxRow, "reviewed" | "pending" | "commitsSinceReview" | "findings" | "accepted" | "omitted">;

export function reviewState(r: Input): { state: ReviewState; stale: boolean } {
  if (!r.reviewed) return { state: "unreviewed", stale: false };
  const stale = r.commitsSinceReview > 0;
  if (r.findings === 0) return { state: "clean", stale };
  if (r.pending) return { state: "unread", stale };
  if (r.accepted + r.omitted >= r.findings) return { state: "done", stale };
  return { state: "triaging", stale };
}

const RANK: Record<ReviewState, number> = { unread: 1, triaging: 2, unreviewed: 4, done: 5, clean: 6 };

// Lower sorts first. Stale reviews (new commits since the review) jump to the top
// regardless of decision progress — they need another pass.
export function sortRank(r: Input): number {
  const { state, stale } = reviewState(r);
  if (stale) return 0;
  return RANK[state];
}

// Finished with nothing left to do: fully decided (done) or clean, and not stale.
export function isReviewSettled(r: Input): boolean {
  return sortRank(r) >= 5;
}

// What the inbox's Decisions column says about a pull request's run. A stale run
// wins over every other state, so new commits get attention even once every
// finding is decided. Pending counts the findings neither accepted nor omitted.
// An unread run whose findings are all decided (an agent saved every decision
// before anyone opened it) still shows completion; it keeps sorting as unread.
export type DecisionSignal =
  | { kind: "unreviewed" | "clean" | "unread" | "triaging"; label: string }
  | { kind: "done" | "stale"; label: string; detail: string };

export function decisionSignal(r: Input): DecisionSignal {
  const { state, stale } = reviewState(r);
  const pending = Math.max(0, r.findings - r.accepted - r.omitted);
  if (stale) {
    const commits = r.commitsSinceReview;
    return {
      kind: "stale",
      label: `${commits} new commit${commits === 1 ? "" : "s"}`,
      detail: `Since this run · ${pending} pending`,
    };
  }
  switch (state) {
    case "unreviewed":
      return { kind: state, label: "not reviewed" };
    case "clean":
      return { kind: state, label: "No findings" };
    case "unread":
      return pending === 0 ? allDecided(r) : { kind: state, label: "Unread" };
    case "triaging":
      return { kind: state, label: `${pending} pending` };
    case "done":
      return allDecided(r);
  }
}

function allDecided(r: Input): DecisionSignal {
  return { kind: "done", label: "All decided", detail: `${r.accepted} accepted · ${r.omitted} omitted` };
}
