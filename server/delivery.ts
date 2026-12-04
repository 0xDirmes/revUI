// After a review posts: which GitHub comment carries which finding.
import { gh } from "./gh.ts";
import { matchPostedComments } from "../src/lib/postedComments.ts";

export async function postedCommentUrls(
  prPath: string, // repos/<owner>/<repo>/pulls/<number>
  reviewId: number | string,
  postedFindingIds: string[],
  runId?: string,
): Promise<Record<string, string>> {
  const pages = JSON.parse(
    await gh(["api", `${prPath}/reviews/${reviewId}/comments?per_page=100`, "--paginate", "--slurp"]),
  );
  return matchPostedComments(pages.flat(), postedFindingIds, runId);
}
