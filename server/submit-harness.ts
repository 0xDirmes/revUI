// A revUI server for submit tests: an isolated store, and a fake `gh` on PATH
// that records each posted review and answers its comments with their markers.
// `head` is the PR's head on the fake GitHub. Nothing here reaches GitHub.
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { createServer } from "vite";

export const SHA = "a".repeat(40);

const FAKE_GH = (temp: string) => `#!${process.execPath}
const fs = require('node:fs');
const calls = ${JSON.stringify(join(temp, "calls.jsonl"))};
const read = () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\\n').map((l) => JSON.parse(l)) : []);
const args = process.argv.slice(2);
const pr = args.find((a) => a.includes('/pulls/'));
const number = pr ? pr.split('/')[4] : '1';
const comments = /\\/reviews\\/(\\d+)\\/comments/.exec(args.join(' '));
if (args.includes('POST')) {
  fs.appendFileSync(calls, fs.readFileSync(0, 'utf8') + '\\n');
  const id = 40 + read().length;
  console.log(JSON.stringify({ id, html_url: 'https://github.com/o/r/pull/' + number + '#pullrequestreview-' + id }));
} else if (args[1] === 'user') console.log('reviewer');
else if (args.some((a) => a.endsWith('/reviews?per_page=100'))) console.log('[[]]');
else if (comments) {
  const review = read()[Number(comments[1]) - 41];
  console.log(JSON.stringify([review.comments.map((c, i) => ({ path: c.path, body: c.body, html_url: 'https://github.com/o/r/pull/' + number + '#discussion_r' + comments[1] + i }))]));
} else console.log(JSON.stringify({ state: 'open', draft: false, head: { sha: fs.readFileSync(${JSON.stringify(join(temp, "head"))}, 'utf8') } }));
`;

export async function submitServer(t: TestContext) {
  const temp = await mkdtemp(join(tmpdir(), "revui-submit-"));
  const previous = { path: process.env.PATH, dir: process.env.REVUI_DIR, dryRun: process.env.REVUI_DRY_RUN };
  process.env.REVUI_DIR = join(temp, "reviews");
  delete process.env.REVUI_DRY_RUN;
  process.env.PATH = `${temp}:${previous.path}`;
  let server: Awaited<ReturnType<typeof createServer>> | undefined;
  t.after(async () => {
    await server?.close();
    process.env.PATH = previous.path;
    if (previous.dir === undefined) delete process.env.REVUI_DIR;
    else process.env.REVUI_DIR = previous.dir;
    if (previous.dryRun !== undefined) process.env.REVUI_DRY_RUN = previous.dryRun;
    await rm(temp, { recursive: true, force: true });
  });
  const head = (sha: string) => writeFile(join(temp, "head"), sha);
  await head(SHA);
  await writeFile(join(temp, "gh"), FAKE_GH(temp), { mode: 0o755 });
  const fixture = JSON.parse(await readFile(new URL("../fixtures/demo.findings.json", import.meta.url), "utf8"));
  const finding = (id: string, title: string) => ({
    ...fixture.findings[0],
    id,
    title,
    location: { file: "a.ts", line: 3, side: "RIGHT" },
  });
  const publish = async (number: number, findings: object[]) => {
    const dir = join(process.env.REVUI_DIR!, `o/r/${number}`);
    await mkdir(dir, { recursive: true });
    const doc = {
      version: "0.2",
      runId: "run-1",
      baseSha: "b".repeat(40),
      headSha: SHA,
      generatedAt: "2026-12-04T00:00:00Z",
      pr: { owner: "o", repo: "r", number, title: "PR", url: `https://github.com/o/r/pull/${number}` },
      findings,
    };
    await writeFile(join(dir, "findings.json"), JSON.stringify(doc));
    return dir;
  };
  server = await createServer({
    cacheDir: join(temp, "vite-cache"),
    optimizeDeps: { noDiscovery: true },
    server: { port: 0, host: "127.0.0.1", strictPort: false },
    logLevel: "silent",
  });
  await server.listen();
  const origin = `http://127.0.0.1:${(server.httpServer!.address() as { port: number }).port}`;
  const post = async (path: string, body: object) => {
    const response = await fetch(`${origin}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const load = async (prKey: string) => (await fetch(`${origin}/api/findings?pr=${prKey}`)).json();
  const posted = async () =>
    (await readFile(join(temp, "calls.jsonl"), "utf8").catch(() => ""))
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  const record = async (dir: string) => JSON.parse(await readFile(join(dir, "posted.json"), "utf8"));
  return { origin, link: `[revUI](${origin}/?pr=o/r`, post, load, posted, publish, finding, head, record };
}
