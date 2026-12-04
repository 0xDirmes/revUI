// Run: node --test  (Node 24 strips the TS types natively)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  anchorOf,
  buildComments,
  buildReview,
  commentBody,
  counts,
  normalizeMarkdown,
  reviewUrl,
  topLevelBody,
} from "./postReview.ts";

// Minimal finding factory: only the fields buildComments reads.
function finding(over = {}) {
  return {
    id: "F1",
    title: "t",
    label: "issue",
    blocking: true,
    severity: "must-fix",
    location: { file: "pkg/a.ts", line: 42, side: "RIGHT" },
    body: [],
    supportingEvidence: [],
    verification: { verdict: "confirmed", rationale: "", reviewers: [] },
    suggestedComment: { label: "issue", blocking: true, badgeMarkdown: "[![issue](b)](u)", body: "Real issue here." },
    ...over,
  };
}
const doc = (findings) => ({
  version: "0.1",
  pr: { owner: "o", repo: "r", number: 1, url: "", title: "" },
  generatedAt: "",
  findings,
});

test("badge is prepended to the comment body", () => {
  const d = doc([finding()]);
  const [c] = buildComments(d, { F1: { decision: "accept" } });
  assert.equal(c.body, "[![issue](b)](u)\n\nReal issue here.\n\n<!-- revui finding=F1 -->");
});

test("omit and pending are dropped; accept and modify are kept", () => {
  const d = doc([finding({ id: "F1" }), finding({ id: "F2" }), finding({ id: "F3" }), finding({ id: "F4" })]);
  const comments = buildComments(d, {
    F1: { decision: "accept" },
    F2: { decision: "omit", reason: "noise" },
    F3: { decision: "modify", finalComment: "edited" },
    // F4 left pending (no verdict)
  });
  assert.deepEqual(
    comments.map((c) => c.body.split("\n\n")[1]),
    ["Real issue here.", "edited"],
  );
});

test("modify is normalized (CRLF + outer whitespace) but accept passes through untouched", () => {
  const d = doc([
    finding({ id: "F1" }),
    finding({
      id: "F2",
      suggestedComment: {
        label: "issue",
        blocking: null,
        badgeMarkdown: "[![s](b)](u)",
        body: "  Accept body keeps   trailing.  ",
      },
    }),
  ]);
  const comments = buildComments(d, {
    F1: { decision: "modify", finalComment: "\r\n  edited with crlf  \r\n" },
    F2: { decision: "accept" },
  });
  // modify: CRLF -> LF, outer whitespace trimmed
  assert.equal(comments[0].body, "[![issue](b)](u)\n\nedited with crlf\n\n<!-- revui finding=F1 -->");
  // accept: byte-identical producer body, no trim
  assert.equal(comments[1].body, "[![s](b)](u)\n\n  Accept body keeps   trailing.  \n\n<!-- revui finding=F2 -->");
});

test("accepted suggestion fence + badge pass through byte-identical", () => {
  const body = "Tighten the log payload.\n\n```suggestion\nbaseLogger.child({ jobId })\n```";
  const badge = "[![suggestion](https://img.shields.io/badge/suggestion-3B82F6)](https://pullpo.io/cc?l=suggestion)";
  const d = doc([finding({ suggestedComment: { label: "suggestion", blocking: null, badgeMarkdown: badge, body } })]);
  const [c] = buildComments(d, { F1: { decision: "accept" } });
  assert.equal(c.body, `${badge}\n\n${body}\n\n<!-- revui finding=F1 -->`);
  assert.ok(c.body.includes("```suggestion\nbaseLogger.child({ jobId })\n```"));
});

test("side defaults to RIGHT when the location omits it", () => {
  const withSide = finding({ id: "F1", location: { file: "a.ts", line: 5, side: "LEFT" } });
  const noSide = finding({ id: "F2", location: { file: "b.ts", line: 9 } });
  assert.equal(anchorOf(withSide).side, "LEFT");
  assert.equal(anchorOf(noSide).side, "RIGHT");
});

test("anchor carries path + line from the finding location", () => {
  assert.deepEqual(anchorOf(finding()), { path: "pkg/a.ts", line: 42, side: "RIGHT" });
});

test("counts tally every decision bucket including pending", () => {
  const d = doc([finding({ id: "F1" }), finding({ id: "F2" }), finding({ id: "F3" }), finding({ id: "F4" })]);
  const c = counts(d, {
    F1: { decision: "accept" },
    F2: { decision: "modify", finalComment: "x" },
    F3: { decision: "omit" },
  });
  assert.deepEqual(c, { accepted: 1, modified: 1, omitted: 1, pending: 1 });
});

test("top-level body reports the count, unlinked without an app origin", () => {
  const d = doc([finding({ id: "F1" }), finding({ id: "F2" })]);
  assert.equal(topLevelBody(d, { F1: { decision: "accept" } }), "Reviewed with revUI — 1 inline comment.");
  assert.equal(
    topLevelBody(d, { F1: { decision: "accept" }, F2: { decision: "modify", finalComment: "y" } }),
    "Reviewed with revUI — 2 inline comments.",
  );
});

test("an app origin links revUI back to the review", () => {
  const d = doc([finding()]);
  const url = reviewUrl(d, "http://localhost:5175/");
  assert.equal(url, `http://localhost:5175/?pr=${d.pr.owner}/${d.pr.repo}/${d.pr.number}`);
  assert.equal(
    buildReview(d, { F1: { decision: "accept" } }, "COMMENT", "", "http://localhost:5175").body,
    `Reviewed with [revUI](${url}) — 1 inline comment.`,
  );
  const approved = buildReview({ ...d, headSha: "a".repeat(40) }, {}, "APPROVE", "", "http://localhost:5175");
  assert.equal(approved.body, `Approved with [revUI](${url}).`);
});

test("the body lists each omitted finding on one line with its reason, and not a pending one", () => {
  const d = doc([
    finding({ id: "F1", title: "Retry\nloops" }),
    finding({ id: "F2", title: "Typo", location: { file: "b.ts", line: 3 } }),
    finding({ id: "F3", title: "Pending one" }),
    finding({ id: "F4", title: "Kept" }),
  ]);
  const verdicts = {
    F1: { decision: "omit", reason: "Proposed: needs a\n  dev-only setup." },
    F2: { decision: "omit" },
    F4: { decision: "accept" },
  } as const;
  assert.equal(
    topLevelBody(d, verdicts),
    "Reviewed with revUI — 1 inline comment.\n\nOmitted:\n- Retry loops (`pkg/a.ts:42`): needs a dev-only setup.\n- Typo (`b.ts:3`)",
  );
});

test("a review with nothing to post still has a body that says so", () => {
  const d = doc([finding({ id: "F1", title: "Noise" })]);
  assert.equal(topLevelBody(doc([]), {}), "Reviewed with revUI — no inline comments.");
  const review = buildReview(d, { F1: { decision: "omit", reason: "Not reachable." } });
  assert.deepEqual(review.comments, []);
  assert.equal(
    review.body,
    "Reviewed with revUI — no inline comments.\n\nOmitted:\n- Noise (`pkg/a.ts:42`): Not reachable.",
  );
});

test("buildReview composes event + body + comments", () => {
  const d = doc([finding()]);
  const r = buildReview(d, { F1: { decision: "accept" } });
  assert.equal(r.event, "COMMENT");
  assert.equal(r.comments.length, 1);
  assert.equal(r.body, "Reviewed with revUI — 1 inline comment.");
});

test("normalizeMarkdown leaves clean text byte-identical", () => {
  const clean = "line one\n\nline two";
  assert.equal(normalizeMarkdown(clean), clean);
});

test("approval pins the reviewed commit and includes accepted and modified comments", () => {
  const d = {
    ...doc([finding(), finding({ id: "F2" }), finding({ id: "F3" }), finding({ id: "F4" })]),
    headSha: "a".repeat(40),
  };
  const review = buildReview(
    d,
    {
      F1: { decision: "accept" },
      F2: { decision: "modify", finalComment: "Edited comment" },
      F3: { decision: "omit" },
    },
    "APPROVE",
  );
  assert.equal(review.event, "APPROVE");
  assert.equal(review.commit_id, d.headSha);
  assert.deepEqual(
    review.comments.map((c) => c.body),
    [
      "[![issue](b)](u)\n\nReal issue here.\n\n<!-- revui finding=F1 -->",
      "[![issue](b)](u)\n\nEdited comment\n\n<!-- revui finding=F2 -->",
    ],
  );
  assert.equal(review.body, "Approved with revUI.\n\nOmitted:\n- t (`pkg/a.ts:42`)");
  assert.equal(buildReview({ ...d, findings: [] }, {}, "APPROVE").event, "APPROVE");
});

test("approval requires a recorded review commit", () => {
  assert.throws(() => buildReview(doc([]), {}, "APPROVE"), /Regenerate the review/);
});

test("comment reviews pin inline locations to the reviewed commit", () => {
  const d = { ...doc([finding()]), headSha: "a".repeat(40) };
  const review = buildReview(d, { F1: { decision: "accept" } });
  assert.equal(review.commit_id, d.headSha);
  assert.equal(review.comments[0].line, 42);
});

test("multi-line suggestions replace the full range on either diff side", () => {
  const body = "Replace both lines.\n\n```suggestion\nconst limit = 3;\nreturn limit;\n```";
  for (const side of ["RIGHT", "LEFT"]) {
    const f = finding({
      location: { file: "src/limit.ts", line: 10, endLine: 12, side },
      suggestedComment: { badgeMarkdown: "**suggestion**", body },
    });
    assert.deepEqual(buildComments(doc([f]), { F1: { decision: "accept" } }), [
      {
        path: "src/limit.ts",
        start_line: 10,
        line: 12,
        start_side: side,
        side,
        body: `**suggestion**\n\n${body}\n\n<!-- revui finding=F1 -->`,
      },
    ]);
  }
  const f = finding({ location: { file: "a.ts", line: 10, endLine: 10 } });
  assert.deepEqual(anchorOf(f), { path: "a.ts", line: 10, side: "RIGHT" });
});

test("classification overrides survive persistence and drive posting", async () => {
  const { zVerdict } = await import("./schema.ts");
  const v = zVerdict.parse({ decision: "modify", commentLabel: "question", commentBlocking: true });
  assert.equal(v.commentBlocking, null);
  const d = doc([finding()]);
  const body =
    "[![question](https://img.shields.io/badge/question-8B5CF6)](https://pullpo.io/cc?l=question)\n\nReal issue here.\n\n<!-- revui finding=F1 -->";
  assert.equal(buildComments(d, { F1: v })[0].body, body);
});

test("blocking-only edits and every supported label use canonical badges without rewriting unchanged producer badges", async () => {
  const { zVerdict } = await import("./schema.ts");
  const f = finding();
  assert.equal(
    commentBody(f, { decision: "modify", commentLabel: "issue", commentBlocking: false }),
    "[![issue(non-blocking)](https://img.shields.io/badge/issue-non--blocking-9CA3AF?labelColor=EF4444)](https://pullpo.io/cc?l=issue&d=non-blocking)\n\nReal issue here.\n\n<!-- revui finding=F1 -->",
  );
  assert.equal(
    commentBody(f, { decision: "modify", commentLabel: "issue", commentBlocking: true }),
    "[![issue](b)](u)\n\nReal issue here.\n\n<!-- revui finding=F1 -->",
  );
  for (const [label, color] of [
    ["suggestion", "3B82F6"],
    ["nitpick", "F59E0B"],
    ["todo", "E879F9"],
    ["praise", "28A745"],
  ]) {
    const v = zVerdict.parse({ decision: "modify", commentLabel: label, commentBlocking: true });
    assert.equal(
      commentBody(f, v),
      `[![${label}](https://img.shields.io/badge/${label}-${color})](https://pullpo.io/cc?l=${label})\n\nReal issue here.\n\n<!-- revui finding=F1 -->`,
    );
  }
  assert.equal(zVerdict.safeParse({ decision: "modify", commentLabel: "invalid" }).success, false);
  assert.deepEqual(zVerdict.parse({ decision: "omit", reason: "legacy" }), { decision: "omit", reason: "legacy" });
});

test("a comment prefix leads the badge line", () => {
  const d = doc([finding()]);
  const v = { decision: "accept" };
  assert.equal(
    commentBody(d.findings[0], v, "🤖"),
    "🤖 [![issue](b)](u)\n\nReal issue here.\n\n<!-- revui finding=F1 -->",
  );
  assert.equal(buildReview(d, { F1: v }, "COMMENT", "🤖").comments[0].body, commentBody(d.findings[0], v, "🤖"));
});

test("each posted comment ends with a hidden marker naming its finding and run", () => {
  const d = { ...doc([finding({ id: "F7" })]), version: "0.2", runId: "jr-1-abc" };
  const [c] = buildComments(d, { F7: { decision: "modify", finalComment: "Edited text." } });
  assert.equal(c.body, "[![issue](b)](u)\n\nEdited text.\n\n<!-- revui finding=F7 run=jr-1-abc -->");
});

test("omitted lines notify nobody, cap each reason, and keep the body under GitHub's limit", () => {
  // A title and reason that name a user, and a long reason.
  const named = doc([finding({ id: "F1", title: "Ask @octocat" }), finding({ id: "F2", title: "Long" })]);
  const body = topLevelBody(named, {
    F1: { decision: "omit", reason: "As @hubot said." },
    F2: { decision: "omit", reason: "x".repeat(5000) },
  });
  assert.doesNotMatch(body, /@[A-Za-z0-9]/);
  assert.match(body, /- Ask @​octocat \(`pkg\/a\.ts:42`\): As @​hubot said\./);
  const long = body.split("\n").at(-1)!;
  assert.ok(long.length < 400, `a capped reason, not ${long.length} characters`);
  assert.ok(long.endsWith("…"));

  // So many omitted findings that every line would pass GitHub's 65,536 characters.
  const many = doc(Array.from({ length: 400 }, (_, i) => finding({ id: `F${i}`, title: "t".repeat(200) })));
  const omitted = Object.fromEntries(many.findings.map((f) => [f.id, { decision: "omit", reason: "r".repeat(300) }]));
  const capped = topLevelBody(many, omitted as never);
  assert.ok(capped.length <= 65_536, `${capped.length} characters`);
  assert.match(capped, /\n- …and \d+ more\.$/);
});
