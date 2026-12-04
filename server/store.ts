// Filesystem helpers for review storage.
import { copyFile, cp, writeFile, rename, mkdir, unlink, rm, stat, lstat, readFile, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { ToneDelta } from "../src/lib/toneDeltas";
import { zVerdictsMap, type Verdict } from "../src/lib/schema.ts";

export const REVUI_DIR = process.env.REVUI_DIR || join(homedir(), ".revui");
// Prepended to every posted comment, e.g. REVUI_COMMENT_PREFIX=🤖.
export const COMMENT_PREFIX = process.env.REVUI_COMMENT_PREFIX ?? "";

// PR_KEY's char class permits a `.`/`..` segment, so guard against traversal here
// rather than in the regex — keeps every dirOf caller inside REVUI_DIR.
export const dirOf = (prKey: string) => {
  const segments = prKey.split("/");
  if (segments.some((s) => s === "." || s === "..")) throw new Error(`unsafe prKey: ${prKey}`);
  return join(REVUI_DIR, ...segments);
};

// Write via a unique temp file then rename, so concurrent writers can't clobber a
// shared temp before the (atomic) rename.
export async function writeJsonAtomic(dest: string, value: unknown) {
  const tmp = `${dest}.${randomUUID()}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`);
  await rename(tmp, dest);
}

// Files whose meaning is scoped to one run. A re-review may reuse F1/F2 ids for
// different findings, so none of these can cross runs.
// Include retired agent files when archiving older runs.
const RUN_FILES = [
  "findings.json",
  "verdicts.json",
  "human-decisions.json",
  "posted.json",
  "proposed.json",
  "approved.json",
  "implementations.json",
  "agent-result.json",
];

async function copyIfPresent(from: string, to: string): Promise<boolean> {
  try {
    await copyFile(from, to);
    return true;
  } catch (e: any) {
    if (e?.code === "ENOENT") return false;
    throw e;
  }
}

const runLocks = new Map<string, Promise<void>>();
const RUN_STAGE_PREFIX = ".run-stage-";

// Readers in a separate process cannot use withRunLock. The staging directory
// spans the whole replacement, including the switch and cleanup of sidecars.
export async function isReplacingCurrentRun(dir: string): Promise<boolean> {
  return (await readdir(dir)).some((name) => name.startsWith(RUN_STAGE_PREFIX));
}

export async function withRunLock<T>(prKey: string, action: () => Promise<T>): Promise<T> {
  const prior = runLocks.get(prKey) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = prior.then(() => current);
  runLocks.set(prKey, queued);
  await prior;
  try {
    return await action();
  } finally {
    release();
    if (runLocks.get(prKey) === queued) runLocks.delete(prKey);
  }
}

async function replaceCurrentRunUnlocked(prKey: string, runId: string, produce: () => Promise<void>): Promise<void> {
  const dir = dirOf(prKey);
  await mkdir(dir, { recursive: true });
  const stage = join(dir, `${RUN_STAGE_PREFIX}${randomUUID()}`);
  await mkdir(stage);
  let hadPriorRun = false;
  for (const name of RUN_FILES) {
    if (await copyIfPresent(join(dir, name), join(stage, name))) hadPriorRun = true;
  }

  try {
    await produce();
    for (const name of RUN_FILES.slice(1)) await unlink(join(dir, name)).catch(() => {});
    if (hadPriorRun) {
      const runs = join(dir, "runs");
      await mkdir(runs, { recursive: true });
      await rename(stage, join(runs, `${runId}-replaced-${randomUUID()}`));
    } else {
      await rm(stage, { recursive: true, force: true });
    }
  } catch (error) {
    for (const name of RUN_FILES) await unlink(join(dir, name)).catch(() => {});
    for (const name of RUN_FILES) await copyIfPresent(join(stage, name), join(dir, name));
    await rm(stage, { recursive: true, force: true });
    throw error;
  }
}

export async function replaceCurrentRun(prKey: string, runId: string, produce: () => Promise<void>): Promise<void> {
  return withRunLock(prKey, () => replaceCurrentRunUnlocked(prKey, runId, produce));
}

// Make doc the PR's current run. Publishing the run that is already current
// changes nothing and keeps its decisions, so a producer can
// load the same run twice. Returns whether the store changed.
export async function publishRun(prKey: string, doc: { runId: string }): Promise<boolean> {
  const dest = join(dirOf(prKey), "findings.json");
  return withRunLock(prKey, async () => {
    try {
      const current = JSON.parse(await readFile(dest, "utf8"));
      if (isDeepStrictEqual(current, JSON.parse(JSON.stringify(doc)))) return false;
    } catch {
      /* no current run, or an unreadable one: replace it */
    }
    await replaceCurrentRunUnlocked(prKey, doc.runId, () => writeJsonAtomic(dest, doc));
    return true;
  });
}

// The review with the most recently written findings.json, "the one I just ran".
export async function mostRecentPrKey(): Promise<string | null> {
  let best: { key: string; mtime: number } | null = null;
  const list = async (p: string) => readdir(p).catch(() => [] as string[]);
  for (const owner of await list(REVUI_DIR)) {
    for (const repo of await list(join(REVUI_DIR, owner))) {
      for (const num of await list(join(REVUI_DIR, owner, repo))) {
        try {
          const s = await stat(join(REVUI_DIR, owner, repo, num, "findings.json"));
          if (!best || s.mtimeMs > best.mtime) best = { key: `${owner}/${repo}/${num}`, mtime: s.mtimeMs };
        } catch {
          /* no findings.json here */
        }
      }
    }
  }
  return best?.key ?? null;
}

// The proposed decisions an agent left on pending findings, or none when there
// are none or the file is malformed.
export async function readProposed(dir: string): Promise<Record<string, Verdict>> {
  try {
    return zVerdictsMap.parse(JSON.parse(await readFile(join(dir, "proposed.json"), "utf8")));
  } catch {
    return {};
  }
}

// ---- seen / unread-review marker ----------------------------------------

// A seen.json in the PR dir records when the review was last opened (the findings
// fetch writes it). Compared against findings.json's mtime (when the review was
// produced) so a review opened before its latest version reads as unread.
const seenPath = (prKey: string) => join(dirOf(prKey), "seen.json");

export async function markSeen(prKey: string): Promise<void> {
  await mkdir(dirOf(prKey), { recursive: true });
  await writeFile(seenPath(prKey), `${JSON.stringify({ seenAt: new Date().toISOString() })}\n`);
}

// Pure: a review is pending (unread) when it has findings and was either never
// opened or produced after the last open.
export function isReviewPending(findings: number, seenAtMs: number | null, findingsMtimeMs: number): boolean {
  if (findings <= 0) return false;
  if (seenAtMs === null) return true;
  return seenAtMs < findingsMtimeMs;
}

// The unread signal for one PR. findings is passed in (the caller already parsed
// findings.json for its count). Stats findings.json for when it was produced and
// reads seen.json for when it was last opened. Any fs failure reads as not-pending.
export async function isPending(prKey: string, findings: number): Promise<boolean> {
  if (findings <= 0) return false;
  let findingsMtimeMs: number;
  try {
    // Floor to whole ms: seenAt comes from an ISO string (ms precision), so an
    // unfloored sub-ms mtime would read a same-ms open as still unread.
    findingsMtimeMs = Math.floor((await stat(join(dirOf(prKey), "findings.json"))).mtimeMs);
  } catch {
    return false; // no review on disk -> nothing to be unread
  }
  let seenAtMs: number | null = null;
  try {
    const t = Date.parse(JSON.parse(await readFile(seenPath(prKey), "utf8"))?.seenAt);
    seenAtMs = Number.isFinite(t) ? t : null;
  } catch {
    /* never opened */
  }
  return isReviewPending(findings, seenAtMs, findingsMtimeMs);
}

// Both delivery actions consume the current run. Read legacy approvals too.
export async function readReviewDelivery(dir: string) {
  for (const [file, event] of [
    ["posted.json", "COMMENT"],
    ["approved.json", "APPROVE"],
  ] as const) {
    try {
      const record = JSON.parse(await readFile(join(dir, file), "utf8"));
      return { ...record, event: record.event ?? event };
    } catch (error: any) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  return null;
}

// Append (never overwrite): a PR can be reviewed across sessions, so the corpus
// accumulates every shipped edit. Atomic temp+rename like verdicts.
export async function appendToneDeltas(dir: string, deltas: ToneDelta[]) {
  if (deltas.length === 0) return;
  const dest = join(dir, "tone-deltas.json");
  let raw: string | null = null;
  try {
    raw = await readFile(dest, "utf8");
  } catch (e: any) {
    if (e?.code !== "ENOENT") throw e; // a real read error — don't clobber the corpus
    /* ENOENT: first delta for this PR */
  }
  let existing: ToneDelta[] = [];
  if (raw !== null) {
    // Throw rather than overwrite if the file is present but unreadable as an array:
    // losing the corpus is worse than skipping this append (the caller logs it).
    const prev = JSON.parse(raw);
    if (!Array.isArray(prev)) throw new Error(`tone-deltas.json is not an array: ${dest}`);
    existing = prev;
  }
  await writeJsonAtomic(dest, [...existing, ...deltas]);
}

// ---- run artifacts ---------------------------------------------------------

// One review run's write-ups (each finder lens, the verifier, the ledger, tool
// logs), keyed by run id: run ids never repeat, so these write-ups
// outlive re-reviews and scripts/finding.ts can reach any run a comment names.
export function runArtifactsDir(prKey: string, runId: string): string {
  if (typeof runId !== "string" || !/^[A-Za-z0-9._-]+$/.test(runId) || runId === "." || runId === "..")
    throw new Error(`unsafe runId: ${JSON.stringify(runId)}`);
  return join(dirOf(prKey), "artifacts", runId);
}

// Copy the producer's artifact folder in, replacing an earlier copy of the same
// run. Symlinks are skipped so a link can't pull outside files into the store.
export async function saveRunArtifacts(prKey: string, runId: string, src: unknown): Promise<string> {
  const dest = runArtifactsDir(prKey, runId);
  if (typeof src !== "string" || !isAbsolute(src)) throw new Error("dir must be an absolute path");
  // lstat, not stat: a symlinked root would be skipped by the filter below, leaving
  // nothing to rename after the earlier copy is gone.
  if (!(await lstat(src)).isDirectory()) throw new Error(`not a real directory: ${src}`);
  const tmp = `${dest}.${randomUUID()}.tmp`;
  await mkdir(join(dest, ".."), { recursive: true });
  try {
    await cp(src, tmp, { recursive: true, filter: async (p) => !(await lstat(p)).isSymbolicLink() });
    await rm(dest, { recursive: true, force: true });
    await rename(tmp, dest);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  return dest;
}
