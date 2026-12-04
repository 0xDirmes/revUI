import { test } from "node:test";
import assert from "node:assert/strict";
import { isMine, isRequested } from "./isMine.ts";

const none = new Set<number>();

test("a PR requesting my review is mine", () => {
  assert.equal(isMine({ number: 1, author: { login: "alice" }, reviewRequests: [{ login: "me" }] }, "me", none), true);
});

test("a PR requesting someone else's review is not mine", () => {
  assert.equal(
    isMine({ number: 1, author: { login: "alice" }, reviewRequests: [{ login: "bob" }] }, "me", none),
    false,
  );
});

test("a team review request doesn't make a PR mine", () => {
  assert.equal(isMine({ number: 1, author: { login: "alice" }, reviewRequests: [{}] }, "me", none), false);
});

test("without a login, only locally reviewed PRs are mine", () => {
  assert.equal(isMine({ number: 1, reviewRequests: [{}] }, null, none), false);
  assert.equal(isMine({ number: 1 }, null, new Set([1])), true);
});

test("a PR is labeled requested only when my login is requested", () => {
  assert.equal(isRequested({ number: 1, reviewRequests: [{ login: "me" }] }, "me"), true);
  assert.equal(isRequested({ number: 1, reviewRequests: [{ login: "bob" }, {}] }, "me"), false);
});
