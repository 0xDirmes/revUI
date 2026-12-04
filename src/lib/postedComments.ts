import { parseFindingMarker } from "./findingMarker.ts";

// The fields we read from GET /pulls/{n}/reviews/{id}/comments. That endpoint
// returns no line or side, so the hidden marker in the body is the only reliable
// link from a posted comment back to its finding.
type PostedComment = { body?: string | null; html_url: string };

// finding id -> comment URL, for the findings this review posted. A marker from
// another run (a thread left in a reused draft) is not ours.
export function matchPostedComments(
  reviewComments: PostedComment[],
  postedFindingIds: string[],
  runId?: string,
): Record<string, string> {
  const wanted = new Set(postedFindingIds);
  const matches: Record<string, string> = {};
  for (const comment of reviewComments) {
    const ref = parseFindingMarker(comment.body ?? "");
    if (!ref || !comment.html_url || !wanted.has(ref.findingId) || matches[ref.findingId]) continue;
    if (runId && ref.runId && ref.runId !== runId) continue;
    matches[ref.findingId] = comment.html_url;
  }
  return matches;
}
