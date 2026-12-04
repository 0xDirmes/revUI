// The GitHub review API as revUI uses it: posting a review, reading the PR and
// the user's draft review, the GraphQL calls that fill and submit that draft, and
// GitHub's rule against approving your own PR. Every call goes through server/gh.ts.
import { gh, ghStdin } from "./gh";
import { findPending, type GhReview, type GhReviewComment } from "../src/lib/pendingReview";
import { withGhRetry } from "../src/lib/ghErrors";
import { getLogin } from "./inbox";

// Post the review via gh, retrying only GitHub's transient 400 flake (a 400
// creates no review, so this can't double-post). Returns gh's stdout. Body on
// stdin (gh's `--input -`) so comment text never reaches a shell.
export function postReviewWithRetry(owner: string, repo: string, number: number, body: string): Promise<string> {
  const args = ["api", "--method", "POST", `repos/${owner}/${repo}/pulls/${number}/reviews`, "--input", "-"];
  return withGhRetry(() => ghStdin(args, body), {
    onRetry: (attempt) => console.warn(`[revui] transient gh 400 on submit (attempt ${attempt}), retrying`),
  });
}

// gh api GET → stdout. Single page: `gh api --paginate` concatenates JSON arrays
// across pages (`][`), which breaks JSON.parse, so the caller passes a large
// per_page instead. (A review with >100 inline comments would lose the overflow —
// not worth pagination-merging here.)
export const ghApiGet = (path: string): Promise<string> => gh(["api", path]);

// The user's in-progress review on this PR, if any, with its inline comments.
export async function fetchDraft(
  owner: string,
  repo: string,
  number: number,
): Promise<{ draft: GhReview; comments: GhReviewComment[] } | null> {
  const draft = findPending(
    JSON.parse(
      await gh(["api", `repos/${owner}/${repo}/pulls/${number}/reviews?per_page=100`, "--paginate", "--slurp"]),
    ).flat(),
  );
  if (!draft) return null;
  const comments = JSON.parse(
    await gh([
      "api",
      `repos/${owner}/${repo}/pulls/${number}/reviews/${draft.id}/comments?per_page=100`,
      "--paginate",
      "--slurp",
    ]),
  ).flat();
  return { draft, comments };
}

// GraphQL via gh, request on stdin so comment text never reaches argv. gh exits
// non-zero on most GraphQL errors; the errors check catches the rest.
export async function ghGraphql(query: string, variables: Record<string, unknown>): Promise<any> {
  const out = JSON.parse(await ghStdin(["api", "graphql", "--input", "-"], JSON.stringify({ query, variables })));
  if (out.errors?.length) throw new Error(out.errors.map((e: any) => e.message).join("; "));
  return out.data;
}

export const ADD_THREAD = `mutation($input: AddPullRequestReviewThreadInput!) { addPullRequestReviewThread(input: $input) { thread { id } } }`;
export const SUBMIT_DRAFT = `mutation($id: ID!, $event: PullRequestReviewEvent!, $body: String) { submitPullRequestReview(input: { pullRequestReviewId: $id, event: $event, body: $body }) { pullRequestReview { url } } }`;

// The PR, and whether the signed-in user opened it: GitHub refuses an approval
// from the PR's author. An unknown login blocks nothing.
export async function readPr(owner: string, repo: string, number: number): Promise<{ pr: any; ownPr: boolean }> {
  const [out, login] = await Promise.all([ghApiGet(`repos/${owner}/${repo}/pulls/${number}`), getLogin()]);
  const pr = JSON.parse(out);
  const author = pr.user?.login;
  return { pr, ownPr: !!login && typeof author === "string" && author.toLowerCase() === login.toLowerCase() };
}
