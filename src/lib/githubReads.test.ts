// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLimiter, createSharedReads } from "./githubReads.ts";

// A read the test answers when it chooses.
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("a limiter runs only `limit` reads at once and starts the rest in order as each answers", async () => {
  const run = createLimiter(2);
  const reads = [deferred<string>(), deferred<string>(), deferred<string>(), deferred<string>()];
  const started: number[] = [];
  const results = reads.map((d, i) =>
    run(() => {
      started.push(i);
      return d.promise;
    }),
  );
  await tick();
  assert.deepEqual(started, [0, 1]);
  reads[1].resolve("b");
  assert.equal(await results[1], "b");
  await tick();
  assert.deepEqual(started, [0, 1, 2]);
  reads[0].reject(new Error("held read failed"));
  await assert.rejects(results[0], /held read failed/);
  await tick();
  assert.deepEqual(started, [0, 1, 2, 3]);
});

test("a task that throws frees its place", async () => {
  const run = createLimiter(1);
  await assert.rejects(
    run(() => {
      throw new Error("boom");
    }),
    /boom/,
  );
  assert.equal(await run(async () => "next"), "next");
});

test("shared reads ask once per key while a read runs and until it is maxAgeMs old", async () => {
  let clock = 0;
  const asked: string[] = [];
  const pending = new Map<string, ReturnType<typeof deferred<number>>>();
  const get = createSharedReads(
    (key) => {
      asked.push(key);
      const d = deferred<number>();
      pending.set(key, d);
      return d.promise;
    },
    { maxAgeMs: 1000, now: () => clock },
  );
  const icon = get("o/r/1");
  const counts = get("o/r/1");
  get("o/r/2");
  assert.equal(icon, counts);
  assert.deepEqual(asked, ["o/r/1", "o/r/2"]);

  // Still running long after maxAgeMs: callers keep sharing it.
  clock = 5000;
  assert.equal(get("o/r/1"), icon);
  pending.get("o/r/1")!.resolve(7);
  assert.equal(await icon, 7);
  clock = 5999;
  assert.equal(get("o/r/1"), icon);
  clock = 6000;
  get("o/r/1");
  assert.deepEqual(asked, ["o/r/1", "o/r/2", "o/r/1"]);
});

test("a failed shared read is asked again by the next caller", async () => {
  let fail = true;
  let reads = 0;
  const get = createSharedReads(
    async () => {
      reads++;
      if (fail) throw new Error("GitHub unavailable");
      return "ok";
    },
    { maxAgeMs: 60_000 },
  );
  await assert.rejects(get("o/r/1"), /GitHub unavailable/);
  await tick();
  fail = false;
  assert.equal(await get("o/r/1"), "ok");
  assert.equal(reads, 2);
});
