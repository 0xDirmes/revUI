// Read-only queries for callers outside revUI. The caller names the store with
// REVUI_DIR and never reads its files itself, so the store's layout stays the
// app's own. Each command prints one JSON value; nothing is written.
//
//   node scripts/store-read.ts findings <owner>/<repo>/<number>
//     stdin: a JSON array of review comment bodies. stdout: one entry per body,
//     null when the body has no marker naming a run, or that run or finding is
//     not stored; else { runId, finding, writeUps: [{ name, content }] }, the
//     finding from the current or an archived run with the contents of the
//     write-ups that speak to it (its verifier, the lenses that raised it, the
//     run's ledger or review).
//
//   node scripts/store-read.ts pending <owner>/<repo>/<number> --run <runId>
//     stdout: the findings of the current run that no submit has decided, in
//     the run's order: [{ id, title, decision, proposed }]. `decision` is the
//     reviewer's saved decision that is not submitted yet, `proposed` the
//     agent's proposed decision; either may be null. Exits 1 when the current
//     run is not <runId>.
import { readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parseFindingsDoc } from "../contract/index.ts";
import { parseFindingMarker } from "../src/lib/findingMarker.ts";
import { zVerdictsMap } from "../src/lib/schema.ts";
import { unsubmitted } from "../src/lib/submits.ts";
import { dirOf, isReplacingCurrentRun, readProposed, readReviewDelivery } from "../server/store.ts";
import { fromStore, listArtifactFiles, relevantNames } from "./finding.ts";

export type StoredFinding = {
  runId: string;
  finding: Record<string, unknown>;
  writeUps: { name: string; content: string }[];
};
export type PendingFinding = {
  id: string;
  title: string;
  decision: string | null;
  proposed: { decision: string; reason?: string; finalComment?: string } | null;
};

const PR_KEY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/\d+$/;

// The finding a review comment's marker names, or null. A marker without a run,
// or a run or finding the store does not hold, finds nothing.
export async function findingFor(prKey: string, body: string): Promise<StoredFinding | null> {
  const ref = parseFindingMarker(body);
  if (!ref?.runId) return null;
  let found;
  try {
    found = await fromStore(prKey, ref.findingId, ref.runId);
  } catch {
    return null;
  }
  const writeUps = [];
  const dir = found.artifactsDir;
  if (dir) {
    const files = new Map((await listArtifactFiles(dir)).map((path) => [relative(dir, path), path]));
    for (const name of new Set(relevantNames(found.finding))) {
      const path = files.get(name);
      if (!path) continue;
      const content = await readFile(path, "utf8").catch(() => null);
      if (content !== null) writeUps.push({ name, content });
    }
  }
  return { runId: ref.runId, finding: found.finding as Record<string, unknown>, writeUps };
}

export async function pendingFindings(prKey: string, runId: string): Promise<PendingFinding[]> {
  const dir = dirOf(prKey);
  const path = join(dir, "findings.json");
  const replaced = () =>
    Error(
      `The store's current run of ${prKey} was being replaced. Retry after it settles. If it persists, inspect any staged run in ${dir}.`,
    );
  const before = await stat(path, { bigint: true });
  if (await isReplacingCurrentRun(dir)) throw replaced();
  const doc = parseFindingsDoc(JSON.parse(await readFile(path, "utf8")));
  if (doc.runId !== runId) throw Error(`The store's current run of ${prKey} is ${doc.runId}, not ${runId}`);
  const raw = await readFile(join(dir, "verdicts.json"), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "{}";
    throw error;
  });
  const verdicts = zVerdictsMap.parse(JSON.parse(raw));
  const proposed = await readProposed(dir);
  const posted = await readReviewDelivery(dir);
  if (await isReplacingCurrentRun(dir)) throw replaced();
  // A replacement that finished during the reads leaves a new findings file,
  // even when a failed replacement restores the previous run from its copy.
  const after = await stat(path, { bigint: true });
  if (before.ino !== after.ino || before.ctimeNs !== after.ctimeNs) throw replaced();
  const byId = new Map(doc.findings.map((f) => [f.id, f]));
  return unsubmitted(doc, verdicts, posted).map((id) => ({
    id,
    title: byId.get(id)!.title,
    decision: verdicts[id]?.decision ?? null,
    proposed: proposed[id] ?? null,
  }));
}

const readStdin = async () => {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return text;
};

export async function main(argv: string[], input: () => Promise<string> = readStdin): Promise<unknown> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { run: { type: "string" } },
    allowPositionals: true,
  });
  const [command, prKey] = positionals;
  if (positionals.length !== 2 || !PR_KEY.test(prKey ?? ""))
    throw Error("usage: store-read.ts findings <owner>/<repo>/<number> | pending <owner>/<repo>/<number> --run <id>");
  if (command === "findings") {
    const bodies: unknown = JSON.parse(await input());
    if (!Array.isArray(bodies) || !bodies.every((b) => typeof b === "string"))
      throw Error("findings reads a JSON array of comment bodies on stdin");
    return Promise.all(bodies.map((body) => findingFor(prKey, body)));
  }
  if (command === "pending" && values.run) return pendingFindings(prKey, values.run);
  throw Error(`Unknown command ${JSON.stringify(command)}${command === "pending" ? " without --run" : ""}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (answer) => process.stdout.write(JSON.stringify(answer) + "\n"),
    (error) => {
      console.error(`store-read: ${error?.message ?? error}`);
      process.exit(1);
    },
  );
}
