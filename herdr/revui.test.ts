// Run: node --test
// The Herdr panel's refresh against a fresh revUI inbox whose GitHub listing the
// test holds. Herdr's own modules are stubbed; the panel's fetch reaches the real
// inbox read, as GET /api/inbox does.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "vite";

const TMP = join(tmpdir(), `revui-herdr-test-${process.pid}`);
process.env.REVUI_DIR = TMP;
const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "silent" });
after(async () => {
  await vite.close();
  await rm(TMP, { recursive: true, force: true });
});
const { createInbox } = (await vite.ssrLoadModule("/server/inbox.ts")) as typeof import("../server/inbox.ts");

const shared = new Map<string, unknown>();
(globalThis as any).__herdrShared = shared;
const STUBS: Record<string, string> = {
  "gpui-kit": "export class View {} export const div = () => {}; export const svg = () => {};",
  "gpui-base": "export const v_flex = () => {}; export const h_flex = () => {};",
  herdr: `const s = globalThis.__herdrShared;
    export const spaces = () => []; export const panes = () => []; export const theme = () => ({});
    export const exec = async () => ({ code: 1, stdout: "" });
    export const shared = (k) => s.get(k); export const setShared = (k, v) => s.set(k, v);`,
};
registerHooks({
  resolve: (specifier, context, next) =>
    specifier in STUBS ? { url: `stub:${specifier}`, shortCircuit: true } : next(specifier, context),
  load: (url, context, next) =>
    url.startsWith("stub:")
      ? { format: "module", source: STUBS[url.slice(5)], shortCircuit: true }
      : next(url, context),
});
const { default: Revui } = await import("./mods/revui/main.js");

const pr = (number: number) => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/me/a/pull/${number}`,
  updatedAt: "2026-12-01T00:00:00Z",
  createdAt: "2026-12-01T00:00:00Z",
  additions: 1,
  deletions: 1,
  author: { login: "someone" },
  headRefOid: "b".repeat(40),
  baseRefName: "main",
  headRefName: `branch-${number}`,
  headRepository: { nameWithOwner: "me/a" },
});

test("on a fresh server, the panel keeps its saved rows until every repository has answered", async () => {
  await mkdir(join(TMP, "me/a/1"), { recursive: true }); // a reviewed PR puts me/a in scope
  let releaseListing!: (out: string) => void;
  const listing = new Promise<string>((resolve) => (releaseListing = resolve));
  const gh = (args: string[]) => (args[0] === "api" && args[1] === "user" ? Promise.resolve("me\n") : listing);
  const inbox = createInbox({ gh, waitMs: 2_000 });

  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    urls.push(url);
    const since = new URL(url).searchParams.get("since");
    const body = await inbox.read({ since: since === null ? undefined : Number(since) });
    return new Response(JSON.stringify(body));
  }) as typeof fetch;

  const saved = [{ prKey: "me/a/1", owner: "me", repo: "a", number: 1, title: "PR 1" }];
  shared.set("revui.rows", saved);
  let spawned: Promise<void> = Promise.resolve();
  const cx = { notify() {}, timer: { every() {} }, spawn: (fn: (cx: unknown) => Promise<void>) => (spawned = fn(cx)) };
  const panel = new Revui();
  panel.init({}, cx);

  // The first answer lists no rows while me/a is checking; the panel asks for the next one.
  while (urls.length < 2 && panel.loading) await new Promise(setImmediate);
  assert.equal(panel.loading, true);
  assert.deepEqual(panel.rows, saved);
  assert.deepEqual(shared.get("revui.rows"), saved);

  releaseListing(JSON.stringify([pr(1), pr(2)]));
  await spawned;
  assert.equal(panel.error, null);
  assert.equal(panel.loading, false);
  assert.deepEqual(
    panel.rows.map((r: { prKey: string }) => r.prKey),
    ["me/a/1", "me/a/2"],
  );
  assert.equal(urls[1], "http://localhost:5173/api/inbox?since=0");
});
