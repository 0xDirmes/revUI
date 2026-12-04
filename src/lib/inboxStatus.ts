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
