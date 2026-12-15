import { test } from "node:test";
import assert from "node:assert/strict";
import { createInboxFeed } from "./inboxFeed.ts";
import type { Inbox, RepoStatus } from "./api";

const inbox = (version: number, ...states: RepoStatus["state"][]): Inbox => ({
  rows: [],
  repos: states.map((state, i) => ({ repo: `o/r${i}`, state, checkedAt: null })),
  version,
  stale: false,
  scopedRepos: states.length,
});

// A read the test answers by hand, recording the since each read asked with.
function heldReads() {
  const asked: Array<number | undefined> = [];
  const answers: Array<(i: Inbox | Error) => void> = [];
  const read = (since?: number) => {
    asked.push(since);
    return new Promise<Inbox>((resolve, reject) => answers.push((i) => (i instanceof Error ? reject(i) : resolve(i))));
  };
  const answer = async (i: Inbox | Error) => {
    answers.shift()!(i);
    for (let tick = 0; tick < 5; tick++) await new Promise(setImmediate);
  };
  return { read, asked, answer };
}

test("a refresh follows each completion while a repository is checking, then stops", async () => {
  const { read, asked, answer } = heldReads();
  const feed = createInboxFeed(read);
  const seen: Inbox[] = [];
  feed.subscribe((i) => seen.push(i));
  feed.refresh();
  await answer(inbox(4, "checking", "checking"));
  await answer(inbox(5, "available", "checking"));
  await answer(inbox(6, "available", "unavailable"));
  assert.deepEqual(asked, [undefined, 4, 5]);
  assert.deepEqual(
    seen.map((i) => i.version),
    [4, 5, 6],
  );
});

test("reads run one at a time: a refresh during a read adds no second read", async () => {
  const { read, asked, answer } = heldReads();
  const feed = createInboxFeed(read);
  feed.subscribe(() => {});
  feed.refresh();
  feed.refresh();
  await answer(inbox(1, "checking"));
  feed.refresh();
  await answer(inbox(2, "available"));
  assert.deepEqual(asked, [undefined, 1]);
  feed.refresh();
  assert.deepEqual(asked, [undefined, 1, undefined], "idle again, so a refresh reads");
});

test("a new listener gets the latest answer at once, and an unsubscribed one gets nothing", async () => {
  const { read, answer } = heldReads();
  const feed = createInboxFeed(read);
  const first: number[] = [];
  const off = feed.subscribe((i) => first.push(i.version!));
  feed.refresh();
  await answer(inbox(3, "available"));
  const late: number[] = [];
  feed.subscribe((i) => late.push(i.version!));
  assert.deepEqual(late, [3]);
  off();
  feed.refresh();
  await answer(inbox(4, "available"));
  assert.deepEqual(first, [3]);
  assert.deepEqual(late, [3, 4]);
});

test("a failed read reaches every error listener and ends the run, so the next refresh reads again", async () => {
  const { read, asked, answer } = heldReads();
  const feed = createInboxFeed(read);
  const errors: string[] = [];
  feed.subscribe(
    () => {},
    (e) => errors.push(e.message),
  );
  feed.refresh();
  await answer(inbox(1, "checking"));
  await answer(new Error("HTTP 500"));
  assert.deepEqual(errors, ["HTTP 500"]);
  feed.refresh();
  assert.deepEqual(asked, [undefined, 1, undefined]);
});
