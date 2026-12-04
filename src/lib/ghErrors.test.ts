// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { isTransientGhError, withGhRetry } from "./ghErrors.ts";

const TRANSIENT = "gh: We received a malformed request... Please try resubmitting. (HTTP 400)";
const noSleep = () => Promise.resolve();
// A run() that throws the given errors on the first calls, then resolves "ok".
function sequence(errors) {
  let i = 0;
  return () => (i < errors.length ? Promise.reject(errors[i++]) : Promise.resolve("ok"));
}

test("withGhRetry: transient failure then success returns the success", async () => {
  let calls = 0;
  const run = () => {
    calls++;
    return calls < 2 ? Promise.reject({ stderr: TRANSIENT }) : Promise.resolve("posted");
  };
  assert.equal(await withGhRetry(run, { sleep: noSleep }), "posted");
  assert.equal(calls, 2);
});

test("withGhRetry: a 422 validation error is NOT retried", async () => {
  let calls = 0;
  const run = () => {
    calls++;
    return Promise.reject({ stderr: "Validation Failed: line must be part of the diff (HTTP 422)" });
  };
  await assert.rejects(() => withGhRetry(run, { sleep: noSleep }));
  assert.equal(calls, 1);
});

test("withGhRetry: ENOENT is not retried", async () => {
  let calls = 0;
  const run = () => {
    calls++;
    return Promise.reject({ code: "ENOENT", message: "spawn gh ENOENT" });
  };
  await assert.rejects(() => withGhRetry(run, { sleep: noSleep }));
  assert.equal(calls, 1);
});

test("withGhRetry: exhausts attempts on persistent transient, then throws", async () => {
  let calls = 0;
  const retries = [];
  const run = () => {
    calls++;
    return Promise.reject({ stderr: TRANSIENT });
  };
  await assert.rejects(() => withGhRetry(run, { sleep: noSleep, onRetry: (n) => retries.push(n) }));
  assert.equal(calls, 3); // default 3 attempts
  assert.deepEqual(retries, [1, 2]); // onRetry fired before attempts 2 and 3
});

test("withGhRetry: succeeds on the first try without sleeping", async () => {
  assert.equal(await withGhRetry(sequence([]), { sleep: noSleep }), "ok");
});

test("matches GitHub's transient 400 reviews flake", () => {
  const msg =
    "gh: We received a malformed request from your client. Sorry about that. Please try resubmitting your request and contact us if the problem persists. (HTTP 400)";
  assert.equal(isTransientGhError(msg), true);
});

test("does NOT match a 422 validation error (bad line) — that should surface, not retry", () => {
  const msg =
    'gh: Validation Failed: {"resource":"PullRequestReviewComment","field":"line","code":"custom","message":"line must be part of the diff"} (HTTP 422)';
  assert.equal(isTransientGhError(msg), false);
});

test("does NOT match gh-not-found or generic failures", () => {
  assert.equal(isTransientGhError("spawn gh ENOENT"), false);
  assert.equal(isTransientGhError("gh: Not Found (HTTP 404)"), false);
  assert.equal(isTransientGhError(""), false);
});

test("matches either half of the signature, case-insensitively", () => {
  assert.equal(isTransientGhError("MALFORMED REQUEST"), true);
  assert.equal(isTransientGhError("the server asked us to Please Try Resubmitting"), true);
});
