import { test } from "node:test";
import assert from "node:assert/strict";
import { submitServer } from "./submit-harness.ts";

// Comment submits through the real HTTP boundary, with an isolated store and a
// fake gh that records each posted review. Nothing here reaches GitHub.
test("a comment submit lists omitted findings, and posts a body-only review when nothing is accepted", async (t) => {
  // GIVEN: a store, a fake GitHub with the PR at the reviewed commit, and a server.
  const s = await submitServer(t);

  // WHEN: one finding is accepted, one omitted with a reason and one left pending,
  // with the pending one's proposed decision saved beside the decisions.
  const dir = await s.publish(1, [
    s.finding("F1", "Real bug"),
    s.finding("F2", "Noise"),
    s.finding("F3", "Ask the reviewer"),
  ]);
  const verdicts = { F1: { decision: "accept", reason: "Holds." }, F2: { decision: "omit", reason: "Dev-only." } };
  const proposed = { F3: { decision: "accept", reason: "Depends on the product." } };
  assert.equal((await s.post("/api/verdict", { prKey: "o/r/1", runId: "run-1", verdicts, proposed })).status, 200);
  assert.deepEqual((await s.load("o/r/1")).proposed, proposed);
  const result = await s.post("/api/submit", { prKey: "o/r/1", runId: "run-1", event: "COMMENT" });

  // THEN: one inline comment, the omitted finding as a body line, nothing for the pending one,
  // and the run's record maps the posted finding to its comment.
  assert.equal(result.status, 200);
  const [review] = await s.posted();
  assert.equal(review.event, "COMMENT");
  assert.equal(review.comments.length, 1);
  assert.equal(
    review.body,
    `Reviewed with ${s.link}/1) — 1 inline comment.\n\nOmitted:\n- Noise (\`a.ts:3\`): Dev-only.`,
  );
  const record = await s.record(dir);
  assert.deepEqual(record.comments, { F1: "https://github.com/o/r/pull/1#discussion_r410" });
  assert.equal((await s.post("/api/submit", { prKey: "o/r/1", runId: "run-1" })).body.idempotent, true);

  // WHEN: every finding is omitted, and when a run has no findings.
  await s.publish(2, [s.finding("F1", "Noise")]);
  const allOmitted = await s.post("/api/submit", {
    prKey: "o/r/2",
    runId: "run-1",
    event: "COMMENT",
    verdicts: { F1: { decision: "omit", reason: "False." } },
  });
  await s.publish(3, []);
  const empty = await s.post("/api/submit", { prKey: "o/r/3", runId: "run-1", event: "COMMENT" });

  // THEN: each gets a body-only review with the link.
  assert.equal(allOmitted.status, 200);
  assert.equal(allOmitted.body.posted, 0);
  assert.equal(empty.status, 200);
  const [, omittedReview, emptyReview] = await s.posted();
  assert.deepEqual(omittedReview.comments, []);
  assert.equal(
    omittedReview.body,
    `Reviewed with ${s.link}/2) — no inline comments.\n\nOmitted:\n- Noise (\`a.ts:3\`): False.`,
  );
  assert.deepEqual(emptyReview.comments, []);
  assert.equal(emptyReview.body, `Reviewed with ${s.link}/3) — no inline comments.`);
  assert.equal((await s.posted()).length, 3);
});

test("a second submit posts only the findings decided since the first, pinned to the reviewed commit", async (t) => {
  // GIVEN: a run submitted once with F1 accepted and F2, F3 left pending.
  const s = await submitServer(t);
  const dir = await s.publish(1, [s.finding("F1", "Bug"), s.finding("F2", "Ask"), s.finding("F3", "Also ask")]);
  const first = { F1: { decision: "accept" } };
  await s.post("/api/submit", { prKey: "o/r/1", runId: "run-1", verdicts: first });
  assert.equal((await s.load("o/r/1")).posted.submits, 1);

  // WHEN: the PR head moves, the reviewer accepts F2 and omits F3, and submits again.
  await s.head("c".repeat(40));
  const later = {
    ...first,
    F2: { decision: "accept" },
    F3: { decision: "omit", reason: "Dev-only." },
  };
  const second = await s.post("/api/submit", { prKey: "o/r/1", runId: "run-1", verdicts: later, afterSubmits: 1 });

  // THEN: a second review carries only F2's comment and F3's omitted line, on the reviewed commit,
  // and the run's record keeps every comment URL and both submits.
  assert.equal(second.status, 200, JSON.stringify(second.body));
  const [, review] = await s.posted();
  assert.equal(review.commit_id, "a".repeat(40));
  assert.equal(review.comments.length, 1);
  assert.match(review.comments[0].body, /<!-- revui finding=F2 run=run-1 -->$/);
  assert.equal(
    review.body,
    `Reviewed with ${s.link}/1) — 1 inline comment.\n\nOmitted:\n- Also ask (\`a.ts:3\`): Dev-only.`,
  );
  const record = await s.record(dir);
  assert.deepEqual(record.comments, {
    F1: "https://github.com/o/r/pull/1#discussion_r410",
    F2: "https://github.com/o/r/pull/1#discussion_r420",
  });
  assert.deepEqual(
    record.submits.map((r: { decided: string[] }) => r.decided),
    [["F1"], ["F2", "F3"]],
  );
  assert.equal(record.url, second.body.url);

  // WHEN: the same second submit is retried, and when nothing new was decided.
  const retried = await s.post("/api/submit", { prKey: "o/r/1", runId: "run-1", verdicts: later, afterSubmits: 1 });
  const nothing = await s.post("/api/submit", { prKey: "o/r/1", runId: "run-1", verdicts: later, afterSubmits: 2 });
  const firstAgain = await s.post("/api/submit", { prKey: "o/r/1", runId: "run-1", verdicts: first });

  // THEN: the retry answers the second review, the empty one is refused, and a
  // repeated first submit (a resumed caller) answers the first review. Nothing is posted.
  assert.deepEqual([retried.body.idempotent, retried.body.url], [true, second.body.url]);
  assert.equal(nothing.status, 409);
  assert.equal(nothing.body.nothingNew, true);
  assert.equal(nothing.body.idempotent, undefined);
  assert.deepEqual([firstAgain.body.idempotent, firstAgain.body.url], [true, record.submits[0].url]);
  assert.equal((await s.posted()).length, 2);
});

test("after an approval, a later submit posts the findings decided since as a comment", async (t) => {
  // GIVEN: a run approved with F1 omitted and F2 left pending.
  const s = await submitServer(t);
  const dir = await s.publish(1, [s.finding("F1", "Noise"), s.finding("F2", "Ask")]);
  const first = { F1: { decision: "omit", reason: "Dev-only." } };
  const approved = await s.post("/api/submit", { prKey: "o/r/1", runId: "run-1", verdicts: first, event: "APPROVE" });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));

  // WHEN: the reviewer accepts F2 and submits what was decided since.
  const later = { ...first, F2: { decision: "accept" } };
  const second = await s.post("/api/submit", { prKey: "o/r/1", runId: "run-1", verdicts: later, afterSubmits: 1 });

  // THEN: a second review posts F2's comment, and the run records both submits.
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.equal(second.body.idempotent, undefined);
  const [, review] = await s.posted();
  assert.equal(review.event, "COMMENT");
  assert.match(review.comments[0].body, /<!-- revui finding=F2 run=run-1 -->$/);
  assert.equal((await s.record(dir)).submits.length, 2);
});

test("a run with a posted comment review approves the new head through approveHead", async (t) => {
  // GIVEN: a run submitted once as a Comment with F1 accepted and F2 pending.
  const s = await submitServer(t);
  const dir = await s.publish(1, [s.finding("F1", "Bug"), s.finding("F2", "Ask")]);
  const first = { F1: { decision: "accept" } };
  await s.post("/api/submit", { prKey: "o/r/1", runId: "run-1", verdicts: first });

  // WHEN: the author pushes a fix and the reviewer approves the new head, naming it.
  const fixed = "c".repeat(40);
  await s.head(fixed);
  const approve = { prKey: "o/r/1", runId: "run-1", verdicts: first, event: "APPROVE", afterSubmits: 1 };
  const approved = await s.post("/api/submit", { ...approve, approveHead: fixed });

  // THEN: an Approve review with the body alone is pinned to the new head, and the
  // run records it as its second submit, with its event.
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.idempotent, undefined);
  assert.equal(approved.body.submits, 2);
  const [, review] = await s.posted();
  assert.deepEqual(review, { event: "APPROVE", commit_id: fixed, body: `Approved with ${s.link}/1).`, comments: [] });
  const record = await s.record(dir);
  assert.equal(record.event, "APPROVE");
  assert.deepEqual(
    record.submits.map((r: { event: string; decided: string[] }) => [r.event, r.decided]),
    [
      ["COMMENT", ["F1"]],
      ["APPROVE", []],
    ],
  );

  // WHEN: the approval is repeated, and the first submit is repeated.
  const repeated = await s.post("/api/submit", { ...approve, approveHead: fixed });
  const firstAgain = await s.post("/api/submit", { prKey: "o/r/1", runId: "run-1", verdicts: first });

  // THEN: each is answered with the review it repeats, and nothing more is posted.
  assert.deepEqual(
    [repeated.body.idempotent, repeated.body.url, repeated.body.event],
    [true, approved.body.url, "APPROVE"],
  );
  assert.deepEqual([firstAgain.body.idempotent, firstAgain.body.event], [true, "COMMENT"]);
  assert.equal((await s.posted()).length, 2);
});

test("an approval through approveHead carries the findings decided since the last submit", async (t) => {
  // GIVEN: a run submitted once as a Comment with F1 accepted, then F2 accepted and F3 omitted.
  const s = await submitServer(t);
  const dir = await s.publish(1, [s.finding("F1", "Bug"), s.finding("F2", "Ask"), s.finding("F3", "Also ask")]);
  const first = { F1: { decision: "accept" } };
  await s.post("/api/submit", { prKey: "o/r/1", runId: "run-1", verdicts: first });
  const later = { ...first, F2: { decision: "accept" }, F3: { decision: "omit", reason: "Dev-only." } };

  // WHEN: the reviewer approves the current head.
  const approved = await s.post("/api/submit", {
    prKey: "o/r/1",
    runId: "run-1",
    verdicts: later,
    event: "APPROVE",
    afterSubmits: 1,
    approveHead: "a".repeat(40),
  });

  // THEN: the approval posts F2's comment and F3's omitted line.
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  const [, review] = await s.posted();
  assert.equal(review.event, "APPROVE");
  assert.equal(review.commit_id, "a".repeat(40));
  assert.equal(review.comments.length, 1);
  assert.match(review.comments[0].body, /<!-- revui finding=F2 run=run-1 -->$/);
  assert.equal(review.body, `Approved with ${s.link}/1).\n\nOmitted:\n- Also ask (\`a.ts:3\`): Dev-only.`);
  assert.deepEqual(
    (await s.record(dir)).submits.map((r: { decided: string[] }) => r.decided),
    [["F1"], ["F2", "F3"]],
  );
});

test("a later approval is refused for a stale head, ignored without approveHead, and not posted in a dry run", async (t) => {
  // GIVEN: a run submitted once as a Comment, and a PR whose head has moved on.
  const s = await submitServer(t);
  const dir = await s.publish(1, [s.finding("F1", "Bug")]);
  const first = { F1: { decision: "accept" } };
  const commented = await s.post("/api/submit", { prKey: "o/r/1", runId: "run-1", verdicts: first });
  await s.head("c".repeat(40));
  const approve = { prKey: "o/r/1", runId: "run-1", verdicts: first, event: "APPROVE", afterSubmits: 1 };

  // WHEN: the reviewer approves a head that is not current, approves without
  // approveHead, names a malformed head, and approves the current head in a dry run.
  const stale = await s.post("/api/submit", { ...approve, approveHead: "a".repeat(40) });
  const without = await s.post("/api/submit", approve);
  const malformed = await s.post("/api/submit", { ...approve, approveHead: "c".repeat(7) });
  const dry = await s.post("/api/submit", { ...approve, approveHead: "c".repeat(40), dryRun: true });

  // THEN: the stale head is refused, the plain Approve answers the posted Comment as
  // before, the malformed head is refused, and the dry run returns the approval
  // it would post. Only the first Comment reached GitHub, and the run has one submit.
  assert.equal(stale.status, 409);
  assert.match(stale.body.error, /current head/);
  assert.deepEqual([without.status, without.body.idempotent, without.body.url], [200, true, commented.body.url]);
  assert.equal(malformed.status, 400);
  assert.equal(dry.status, 200, JSON.stringify(dry.body));
  assert.equal(dry.body.dryRun, true);
  assert.deepEqual([dry.body.payload.event, dry.body.payload.commit_id], ["APPROVE", "c".repeat(40)]);
  assert.equal((await s.posted()).length, 1);
  assert.equal((await s.record(dir)).submits.length, 1);
});

test("human edits and clears survive a saved triage decision and the submitted review uses those decisions", async (t) => {
  const s = await submitServer(t);
  await s.publish(
    1,
    ["F1", "F2", "F3"].map((id) => s.finding(id, id)),
  );
  const key = { prKey: "o/r/1", runId: "run-1" };
  const save = async (data: object) => assert.equal((await s.post("/api/verdict", { ...key, ...data })).status, 200);
  await save({ changes: { F1: { decision: "omit", reason: "Already fixed." }, F2: null } });
  const agent = {
    verdicts: { F1: { decision: "accept" }, F2: { decision: "accept" }, F3: { decision: "accept" } },
    proposed: {},
  };
  await save(agent);
  await save({ changes: { F3: { decision: "modify", finalComment: "Human edit." } } });
  await save(agent);
  const { verdicts } = await s.load(key.prKey);
  assert.deepEqual(verdicts, {
    F1: { decision: "omit", reason: "Already fixed." },
    F3: { decision: "modify", finalComment: "Human edit." },
  });
  assert.equal((await s.post("/api/submit", { ...key, expectedVerdicts: agent.verdicts })).status, 409);
  assert.equal((await s.post("/api/submit", key)).status, 200);
  const [review] = await s.posted();
  assert.match(review.body, /Already fixed/);
  assert.equal(review.comments.length, 1);
  assert.match(review.comments[0].body, /Human edit/);
});
