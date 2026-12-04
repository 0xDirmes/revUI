import { test } from "node:test";
import assert from "node:assert/strict";
import { matchPostedComments } from "./postedComments.ts";
import { findingMarker } from "./findingMarker.ts";

// The shape GitHub's per-review comments endpoint returns: no line, no side.
const posted = (body: string, html_url = "https://github.com/example/demo/pull/1#discussion_r1") => ({
  path: "src/a.ts",
  line: null,
  side: null,
  body,
  html_url,
});

test("match a posted comment by its marker when GitHub returns no line or side", () => {
  // GIVEN: a posted comment carrying F1's marker, with GitHub's null anchors.
  const comment = posted(`Fix this.\n\n${findingMarker("F1", "run-1")}`);
  // WHEN: comments are matched to the posted findings.
  const matches = matchPostedComments([comment], ["F1"], "run-1");
  // THEN: F1 gets the comment URL.
  assert.deepEqual(matches, { F1: comment.html_url });
});

test("ignore comments without a marker or for findings this review did not post", () => {
  // GIVEN: the reviewer's own comment and a marker for an omitted finding.
  const comments = [posted("My own note."), posted(findingMarker("F2", "run-1"), "second")];
  // WHEN: only F1 was posted.
  const matches = matchPostedComments(comments, ["F1"], "run-1");
  // THEN: nothing matches.
  assert.deepEqual(matches, {});
});

test("ignore a marker from another review run", () => {
  // GIVEN: a thread left in a reused draft by an earlier run.
  const comment = posted(findingMarker("F1", "old-run"));
  // WHEN: this run also posted an F1.
  const matches = matchPostedComments([comment], ["F1"], "run-1");
  // THEN: the old thread is not this run's F1.
  assert.deepEqual(matches, {});
});

test("keep the first comment when a marker repeats", () => {
  // GIVEN: two comments claiming F1.
  const comments = [posted(findingMarker("F1"), "first"), posted(findingMarker("F1"), "second")];
  // WHEN: comments are matched.
  const matches = matchPostedComments(comments, ["F1", "F2"]);
  // THEN: the first wins and F2 stays unmatched.
  assert.deepEqual(matches, { F1: "first" });
});
