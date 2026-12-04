// Merging into the user's own in-progress (PENDING) GitHub review. GitHub allows
// one pending review per user per PR, and creating another fails, so the submit
// adds revUI's comments to the draft and submits that instead. Pure pieces only;
// the middleware does the gh calls.
import type { ReviewComment } from "./postReview.ts";

// The fields we read from GET /pulls/{n}/reviews.
export type GhReview = {
  id: number;
  node_id: string;
  body?: string | null;
  state: string;
  commit_id: string;
  html_url: string;
};
// The fields we read from GET /pulls/{n}/reviews/{id}/comments.
export type GhReviewComment = { path: string; body: string };

// Pending reviews are only visible to their author, so any PENDING one is ours.
export function findPending(reviews: GhReview[]): GhReview | null {
  return reviews.find((r) => r.state === "PENDING") ?? null;
}

// A draft is pinned to the commit it was started on. revUI's anchors come from
// headSha, so they may not exist in an older draft's diff: refuse rather than
// half-post.
export function staleDraftError(draft: GhReview, headSha: string | undefined): string | null {
  if (!headSha)
    return "This review has no commit identity, so it can't be checked against your draft review on GitHub.";
  if (draft.commit_id === headSha) return null;
  return `Your draft review on GitHub is on an older commit (${draft.commit_id.slice(0, 7)}) than this review (${headSha.slice(0, 7)}). Submit or discard the draft on GitHub, then try again.`;
}

// Skip comments already in the draft (same path and body), so a retry after a
// partial failure doesn't add them twice.
export function commentsToAdd(comments: ReviewComment[], existing: GhReviewComment[]): ReviewComment[] {
  const seen = new Set(existing.map((c) => `${c.path}\0${c.body}`));
  return comments.filter((c) => !seen.has(`${c.path}\0${c.body}`));
}

// GraphQL input for addPullRequestReviewThread, from the REST-shaped comment.
export function threadInput(reviewNodeId: string, c: ReviewComment) {
  return {
    pullRequestReviewId: reviewNodeId,
    path: c.path,
    body: c.body,
    line: c.line,
    side: c.side,
    ...(c.start_line !== undefined ? { startLine: c.start_line, startSide: c.start_side } : {}),
  };
}
