// POST /api/submit: post a run's decisions to GitHub as one review.
//
// A run can be submitted again. A request that names the submits it has seen
// (`afterSubmits`) and comes after all of them posts only the findings decided
// since as a Comment, pinned to the reviewed commit even though the head has
// moved, whether the earlier submit commented or approved; with nothing newly
// decided it is refused. An Approve that comes after all of them and names the
// pull request's current head (`approveHead`) posts an approval pinned to that
// head, with whatever was decided since. Any other repeat is answered with the
// review it repeats, so a retry (a resumed caller, a double click)
// never posts twice.
import { existsSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { COMMENT_PREFIX, dirOf, writeJsonAtomic, withRunLock, readReviewDelivery, appendToneDeltas } from "./store";
import { postedCommentUrls } from "./delivery";
import { ghErrorDetail } from "./gh";
import { PR_KEY, okSegment, send, readBody, loadDocAndVerdicts } from "./http";
import { reviewRunId, sameReviewRun } from "../src/lib/schema";
import { buildReview, omittedLines } from "../src/lib/postReview";
import { decidedSince, submitHistory, type SubmitRecord } from "../src/lib/submits";
import {
  commentsToAdd,
  staleDraftError,
  threadInput,
  type GhReview,
  type GhReviewComment,
} from "../src/lib/pendingReview";
import { buildToneDeltas } from "../src/lib/toneDeltas";
import { requestFacts } from "../src/lib/originCheck";
import { ADD_THREAD, SUBMIT_DRAFT, fetchDraft, ghGraphql, postReviewWithRetry, readPr } from "./githubReview";

const FULL_SHA = /^[0-9a-f]{40}$/;

export async function handleSubmit(req: any, res: any, u: URL) {
  const body = await readBody(req);
  const event = body.event ?? "COMMENT";
  if (event !== "COMMENT" && event !== "APPROVE") return send(res, 400, { error: "invalid review event" });
  if (!body?.prKey || !PR_KEY.test(body.prKey)) return send(res, 400, { error: "bad or missing prKey" });
  return await withRunLock(body.prKey, async () => {
    const dir = dirOf(body.prKey);

    // New browsers confirm the decisions they displayed. Older clients may supply
    // decisions directly, except when triage already saved choices.
    const triaged = existsSync(join(dir, "proposed.json"));
    const expected = body.expectedVerdicts ?? (triaged && !body.reviewedHead ? body.verdicts : undefined);
    let doc, verdicts;
    try {
      ({ doc, verdicts } = await loadDocAndVerdicts(dir, expected || triaged ? undefined : body.verdicts));
    } catch (e: any) {
      return send(res, 422, { error: "findings.json missing or invalid", detail: String(e?.message ?? e) });
    }
    if (!sameReviewRun(doc, body.runId)) {
      return send(res, 409, {
        error: "Review was regenerated. Reload before submitting.",
        runId: reviewRunId(doc),
      });
    }

    // Under the run lock: a different action/tab cannot deliver twice.
    const prior = await readReviewDelivery(dir);
    const history = submitHistory(prior);
    // The findings a later submit posts; null for the run's first submit.
    let since: string[] | null = null;
    // The head a later approval is pinned to; null for any other submit.
    let approveHead: string | null = null;
    if (prior) {
      const seen = Number.isInteger(body.afterSubmits) ? (body.afterSubmits as number) : 0;
      if (seen === 0 || seen < history.length || (event === "APPROVE" && body.approveHead === undefined)) {
        const answer = history[Math.min(seen, history.length - 1)];
        return send(res, 200, {
          event: answer.event ?? prior.event,
          dryRun: false,
          posted: answer.count ?? 0,
          url: answer.url ?? null,
          submits: history.length,
          idempotent: true,
        });
      }
      if (seen > history.length) return send(res, 409, { error: "This run has fewer submits. Reload and try again." });
      if (event === "APPROVE") {
        if (typeof body.approveHead !== "string" || !FULL_SHA.test(body.approveHead))
          return send(res, 400, { error: "approveHead must be a full commit SHA" });
        approveHead = body.approveHead;
      }
      since = decidedSince(doc, verdicts, prior);
      // An approval is worth posting with nothing newly decided.
      if (!since.length && !approveHead)
        return send(res, 409, {
          error: "Nothing new to submit: no finding was decided since the last submit.",
          nothingNew: true,
        });
    }
    if (expected && !isDeepStrictEqual(expected, verdicts))
      return send(res, 409, {
        error: "Decisions changed in another session. Reload to review them before submitting.",
      });
    const chosen = new Set(since ?? []);
    const scope = since ? { ...doc, findings: doc.findings.filter((f) => chosen.has(f.id)) } : doc;

    if (event === "APPROVE" && !doc.headSha)
      return send(res, 409, {
        error: "This review has no commit identity. Regenerate the review before approving.",
      });
    // Link "revUI" in the posted review back to this review. The Origin header
    // already passed checkOrigin, so it is the page the reviewer is on.
    const appOrigin = process.env.REVUI_APP_ORIGIN ?? requestFacts(req).origin;
    const review = buildReview(scope, verdicts, event, COMMENT_PREFIX, appOrigin);
    if (approveHead) review.commit_id = approveHead;
    if (process.env.REVUI_REVIEW_SUMMARY === "0") delete review.body;
    // With nothing accepted, the body alone is the posted review.
    if (event === "COMMENT" && !review.comments.length && !review.body)
      return send(res, 400, { error: "nothing to post — no comments and no summary" });

    const { owner, repo, number } = doc.pr;
    if (!okSegment(owner) || !okSegment(repo) || !Number.isInteger(number) || number <= 0)
      return send(res, 422, { error: "findings.json has invalid pr coordinates" });

    // env wins: a server started with REVUI_DRY_RUN can never post, whatever the client asks.
    const dryRun = !!process.env.REVUI_DRY_RUN || u.searchParams.get("dryRun") === "1" || body.dryRun === true;
    if (event === "APPROVE" || (!dryRun && doc.headSha)) {
      try {
        const { pr, ownPr } = await readPr(owner, repo, number);
        // A later submit adds to a review already on the pull request, so it stays on the reviewed commit.
        if (event === "COMMENT" && !since && body.reviewedHead !== doc.headSha && pr.head?.sha !== doc.headSha)
          return send(res, 409, {
            error: "The PR head changed since this review. Regenerate the review before submitting comments.",
          });
        if (approveHead && pr.head?.sha !== approveHead)
          return send(res, 409, {
            error: "approveHead is not the pull request's current head. Check the new head and try again.",
          });
        // Draft PRs can be approved; the submit dialog warns instead.
        if (event === "APPROVE" && pr.state !== "open")
          return send(res, 409, { error: "Only open PRs can be approved." });
        if (event === "APPROVE" && ownPr)
          return send(res, 409, { error: "You can't approve your own PR. GitHub doesn't allow it." });
        // A first approval allows a newer head and stays pinned to doc.headSha.
        // Comments also pin that SHA in case the head moves after this check.
      } catch (e: any) {
        return send(res, 502, {
          error:
            event === "APPROVE"
              ? "Could not verify the PR before approval"
              : "Could not verify the PR before submitting comments",
          detail: ghErrorDetail(e),
        });
      }
    }

    // Merging into the user's draft review: re-check it here rather than trust
    // the dialog, since the draft may have been submitted or moved since.
    let merge: { draft: GhReview; comments: GhReviewComment[] } | null = null;
    if (body.mergePending === true && !since) {
      try {
        merge = await fetchDraft(owner, repo, number);
      } catch (e: any) {
        return send(res, 502, {
          error: "Could not check for a draft review",
          detail: ghErrorDetail(e),
        });
      }
      if (!merge) return send(res, 409, { error: "Your draft review on GitHub is gone. Reload and submit again." });
      const stale = staleDraftError(merge.draft, doc.headSha);
      if (stale) return send(res, 409, { error: stale });
    }

    let draftBody: string | undefined;
    if (merge && review.body) {
      const omissions = omittedLines(scope, verdicts);
      if (omissions) {
        draftBody = merge.draft.body ? merge.draft.body + omissions : omissions.trimStart();
        if (draftBody.length > 65_536)
          return send(res, 422, {
            error:
              "The draft and omission reasons exceed GitHub’s 65,536-character limit. Shorten the draft or the reasons and try again.",
          });
      }
    }
    if (dryRun) {
      console.log(
        `[revui] DRY RUN — would ${merge ? `add to draft review ${merge.draft.id}` : "POST"} ${review.comments.length} comment(s) on ${owner}/${repo}#${number}`,
      );
      console.log(JSON.stringify(review, null, 2));
      return send(res, 200, { event, dryRun: true, posted: review.comments.length, url: null, payload: review });
    }

    let url: string | null = null;
    let reviewId: number | string | undefined;
    if (merge) {
      // Add each thread before submitting the draft with its omission reasons.
      // No retry: a failure part-way leaves the added threads in the draft, and
      // commentsToAdd skips them on the next attempt.
      const { draft } = merge;
      try {
        for (const c of commentsToAdd(review.comments, merge.comments))
          await ghGraphql(ADD_THREAD, { input: threadInput(draft.node_id, c) });
        const out = await ghGraphql(SUBMIT_DRAFT, { id: draft.node_id, event, body: draftBody });
        url = out?.submitPullRequestReview?.pullRequestReview?.url ?? draft.html_url;
      } catch (e: any) {
        if (e?.code === "ENOENT") return send(res, 500, { error: "gh CLI not found on PATH" });
        return send(res, 502, { error: "Merging into your draft review failed", detail: ghErrorDetail(e) });
      }
    } else {
      let stdout: string;
      try {
        stdout = await postReviewWithRetry(owner, repo, number, JSON.stringify(review));
      } catch (e: any) {
        if (e?.code === "ENOENT") return send(res, 500, { error: "gh CLI not found on PATH" });
        return send(res, 502, { error: "gh review submission failed", detail: ghErrorDetail(e) }); // carries GitHub's 422 reason
      }

      // Parse outside the exec try: gh exited 0, so the review posted. A non-JSON
      // stdout (e.g. an upgrade notice) must not be reported as a failed submission.
      try {
        const o = JSON.parse(stdout);
        url = o?.html_url ?? null;
        reviewId = o?.id;
      } catch {
        /* posted, but stdout wasn't the expected JSON */
      }
    }

    let comments: Record<string, string> | undefined;
    try {
      reviewId ??= url?.match(/#pullrequestreview-(\d+)/)?.[1];
      if (!reviewId) throw new Error("Posted review id unavailable");
      const postedIds = scope.findings
        .filter((f) => verdicts[f.id]?.decision === "accept" || verdicts[f.id]?.decision === "modify")
        .map((f) => f.id);
      comments = await postedCommentUrls(`repos/${owner}/${repo}/pulls/${number}`, reviewId, postedIds, doc.runId);
    } catch (e) {
      console.error("[revui] posted comment URLs unavailable:", e);
    }

    // Bookkeeping is best-effort: the review is already live, so a failure here
    // must not turn a successful post into a reported failure (and a retry).
    try {
      const at = new Date().toISOString();
      const decided = scope.findings.filter((f) => verdicts[f.id]).map((f) => f.id);
      const submit: SubmitRecord = { url, count: review.comments.length, at, decided, event };
      const urls = { ...prior?.comments, ...comments };
      await writeJsonAtomic(join(dir, "posted.json"), {
        event,
        ...submit,
        ...(Object.keys(urls).length ? { comments: urls } : {}),
        submits: [...history, submit],
      });
      await appendToneDeltas(dir, buildToneDeltas(scope, verdicts, at));
    } catch (e) {
      console.error("[revui] post-submit bookkeeping failed:", e);
    }

    return send(res, 200, { event, dryRun: false, posted: review.comments.length, url, submits: history.length + 1 });
  });
}
