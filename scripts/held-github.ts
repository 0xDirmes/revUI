// A revUI server on a fresh store whose `gh` asks this process for every answer,
// so a test or the timing command decides when each GitHub read lands. Each call
// is keyed by what it reads ("list example/a", "pr example/a/1", "user",
// "compare example/a", "other"). hold() and release() name key prefixes, and the
// longest prefix that matches a read decides: a held read waits until released,
// any other is answered at once from the listings set here. So hold("") then
// release("list") holds every read except the listings.
// The server is a child process, so every start is a fresh server with its own
// inbox state. Never touches GitHub, ~/.revui or a model.
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const LOGIN = "example"; // owns every example/* repository, so each listed PR is eligible

export type GhPr = { number: number; title: string; headSha: string; updatedAt?: string };
type Answer = { stdout: string } | { fail: string };
type Call = { key: string; args: string[]; answer: (a: Answer) => void };

function keyOf(args: string[]): string {
  if (args[0] === "pr" && args[1] === "list") return `list ${args[args.indexOf("--repo") + 1]}`;
  if (args[0] !== "api") return "other";
  if (args[1] === "user") return "user";
  const path = args.find((a) => a.startsWith("repos/")) ?? "";
  const pr = path.match(/^repos\/([^/]+\/[^/]+)\/pulls\/(\d+)/);
  if (pr) return `pr ${pr[1]}/${pr[2]}`;
  const compare = path.match(/^repos\/([^/]+\/[^/]+)\/compare\//);
  return compare ? `compare ${compare[1]}` : "other";
}

export function createHeldGitHub() {
  const listings = new Map<string, GhPr[] | { fail: string }>();
  const held = new Set<string>();
  const queue: Call[] = [];
  const calls: string[] = [];
  const passing = new Set<string>(); // released prefixes inside a shorter held one
  function isHeld(key: string): boolean {
    let longest = -1;
    let result = false;
    for (const [set, hold] of [
      [held, true],
      [passing, false],
    ] as const)
      for (const p of set)
        if (key.startsWith(p) && p.length > longest) {
          longest = p.length;
          result = hold;
        }
    return result;
  }

  function findPr(slug: string): GhPr | undefined {
    const [owner, repo, number] = slug.split("/");
    const listing = listings.get(`${owner}/${repo}`);
    return Array.isArray(listing) ? listing.find((p) => p.number === Number(number)) : undefined;
  }

  // What GitHub says right now, read when the call is answered rather than when it was made.
  function answerFor({ key, args }: Pick<Call, "key" | "args">): Answer {
    if (key === "user") return { stdout: `${LOGIN}\n` };
    if (key.startsWith("list ")) {
      const repo = key.slice(5);
      const listing = listings.get(repo) ?? [];
      if (!Array.isArray(listing)) return listing;
      const prs = listing.map((p) => ({
        number: p.number,
        title: p.title,
        url: `https://github.com/${repo}/pull/${p.number}`,
        updatedAt: p.updatedAt ?? "2026-12-01T00:00:00Z",
        createdAt: "2026-11-01T00:00:00Z",
        additions: 1,
        deletions: 1,
        author: { login: "someone" },
        headRefOid: p.headSha,
        baseRefName: "main",
        headRefName: `branch-${p.number}`,
        headRepository: { nameWithOwner: repo },
      }));
      return { stdout: JSON.stringify(prs) };
    }
    if (key.startsWith("pr ")) {
      const path = args.find((a) => a.startsWith("repos/"))!;
      if (path.includes("/files")) return { stdout: "" };
      if (path.includes("/reviews")) return { stdout: "[[]]" };
      if (args.includes("--jq")) return { stdout: findPr(key.slice(3)) ? "open\n" : "closed\n" };
      const pr = findPr(key.slice(3));
      return {
        stdout: JSON.stringify({
          state: pr ? "open" : "closed",
          draft: false,
          title: pr?.title ?? "",
          head: { sha: pr?.headSha ?? "" },
          user: { login: "someone" },
        }),
      };
    }
    if (key.startsWith("compare ")) return { stdout: "0\n" };
    return { fail: `The held GitHub fixture does not answer: gh ${args.join(" ")}` };
  }

  return {
    // The open PRs `gh pr list` returns for repo, or a failure it reports.
    list(repo: string, prs: GhPr[]) {
      listings.set(repo, prs);
    },
    fail(repo: string, message: string) {
      listings.set(repo, { fail: message });
    },
    // Hold every read whose key starts with one of prefixes; "" holds them all.
    hold(...prefixes: string[]) {
      for (const p of prefixes) {
        for (const q of passing) if (q.startsWith(p)) passing.delete(q);
        held.add(p);
      }
    },
    // Stop holding prefix and answer the reads it held, from the listings as they are now.
    release(prefix = "") {
      for (const set of [held, passing]) for (const p of set) if (p.startsWith(prefix)) set.delete(p);
      if (isHeld(prefix)) passing.add(prefix);
      for (const call of queue.filter((c) => c.key.startsWith(prefix) && !isHeld(c.key))) {
        queue.splice(queue.indexOf(call), 1);
        call.answer(answerFor(call));
      }
    },
    // How many reads with this key prefix are waiting.
    waiting: (prefix = "") => queue.filter((c) => c.key.startsWith(prefix)).length,
    calls,
    handle(args: string[], answer: (a: Answer) => void) {
      const key = keyOf(args);
      calls.push(key);
      const call = { key, args, answer };
      if (isHeld(key)) queue.push(call);
      else answer(answerFor(call));
    },
  };
}
export type HeldGitHub = ReturnType<typeof createHeldGitHub>;

// The gh the server runs: it sends its argv here and prints the answer.
const FAKE_GH = `
(async () => {
  const res = await fetch(process.env.REVUI_HELD_GITHUB, { method: "POST", body: JSON.stringify(process.argv.slice(2)) });
  const answer = await res.json();
  if ("fail" in answer) {
    process.stderr.write(answer.fail + "\\n");
    process.exit(1);
  }
  process.stdout.write(answer.stdout);
})();
`;

// Starts the app the way tests/browser/server.mjs does, inside this process's
// environment, with the API's inbox TTL shortened so a test can make a refresh due.
const LAUNCH = `
const { createServer } = await import("vite");
const server = await createServer({ server: { host: "127.0.0.1", port: Number(process.env.PORT), strictPort: true }, logLevel: "error" });
await server.listen();
console.log("ready");
`;

export type HeldApp = {
  origin: string;
  gh: HeldGitHub;
  store: string;
  ttlMs: number;
  publish(doc: unknown): Promise<void>;
  stop(): Promise<void>;
};

// appDir is the checkout to serve, so the timing command can measure another revision.
export async function startHeldApp({
  port,
  ttlMs = 1_000,
  appDir = fileURLToPath(new URL("..", import.meta.url)),
}: {
  port: number;
  ttlMs?: number;
  appDir?: string;
}): Promise<HeldApp> {
  const gh = createHeldGitHub();
  const control: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    gh.handle(JSON.parse(Buffer.concat(chunks).toString("utf8")), (a) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(a));
    });
  });
  control.listen(0, "127.0.0.1");
  await once(control, "listening");
  const controlUrl = `http://127.0.0.1:${(control.address() as AddressInfo).port}/`;

  const temp = await mkdtemp(join(tmpdir(), "revui-held-"));
  const bin = join(temp, "bin");
  await mkdir(bin);
  await writeFile(join(bin, "gh"), `#!${process.execPath}\n${FAKE_GH}`, { mode: 0o755 });
  for (const cli of ["git", "claude"])
    await writeFile(join(bin, cli), "#!/bin/sh\necho disabled >&2\nexit 1\n", { mode: 0o755 });

  const store = join(temp, "reviews");
  const child: ChildProcess = spawn(process.execPath, ["--input-type=module", "-e", LAUNCH], {
    cwd: appDir,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PORT: String(port),
      REVUI_DIR: store,
      REVUI_DRY_RUN: "1",
      REVUI_INBOX_TTL_MS: String(ttlMs),
      REVUI_HELD_GITHUB: controlUrl,
      PATH: `${bin}:${process.env.PATH}`,
    },
  });
  let output = "";
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`The app did not start: ${output}`)), 30_000);
    child.stderr!.on("data", (c) => (output += c));
    child.stdout!.on("data", (c) => {
      output += c;
      if (output.includes("ready")) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`The app exited (${code}): ${output}`));
    });
  });
  const origin = `http://127.0.0.1:${port}`;
  return {
    origin,
    gh,
    store,
    ttlMs,
    async publish(doc) {
      const res = await fetch(`${origin}/api/run`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(doc),
      });
      if (!res.ok) throw new Error(`Could not publish a run: ${await res.text()}`);
    },
    async stop() {
      gh.release(); // so no fake gh is left waiting on the control server
      child.kill("SIGTERM");
      if (child.exitCode === null) await once(child, "exit");
      control.close();
      await rm(temp, { recursive: true, force: true });
    },
  };
}

// A run of the synthetic one-finding fixture for owner/repo#number on headSha.
export async function syntheticRun(prKey: string, title: string, headSha = "b".repeat(40)) {
  const demo = JSON.parse(await readFile(new URL("../fixtures/demo.findings.json", import.meta.url), "utf8"));
  const [owner, repo, number] = prKey.split("/");
  return {
    ...demo,
    runId: `held-${prKey.replaceAll("/", "-")}`,
    headSha,
    pr: { owner, repo, number: Number(number), url: `https://github.com/${prKey}`, title },
  };
}
