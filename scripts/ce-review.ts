// Turns one Compound Engineering `ce-code-review mode:agent` run into a revUI
// findings document. The script fills everything the run already decided
// (location, severity, verification, upstream fields, review notes); the prose
// file supplies what a writer agent composed (overview, explanation, comment).
//
//   pnpm ce-review --run-dir <dir> --pr <pr.json> --prose <prose.json> --diff <pr.diff> --out <findings.json>
//
// pr.json:    { owner, repo, number, url, title, runId, baseSha, headSha }
// prose.json: { overview: { lede, stats?, sections },
//               notes?: ["<a review note with backticks added>"],
//               findings: { "<#>": { body, comment, rationale?, label?, blocking?, title?, location?, supportingEvidence? } } }
//
// `--run-dir <dir> --list-notes` prints the review notes as JSON, and
// `--run-dir <dir> --list-rationales` each finding's verification rationale, for the
// writer to mark up. A note or rationale in prose.json replaces the generated one only
// when the two are equal once backticks are removed, so marking up cannot change what it says.
//
// Offline mode (skill-ce/SKILL.md): `--out-dir <dir>` in place of `--out` validates the
// document against the contract itself and writes the output folder (see convertOffline).
//
// Exit 0 with the findings document written; exit 1 with one problem per line.
import { cpSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  zFindingsDoc,
  type Finding,
  type FindingsDoc,
  type OverviewNote,
  type PullpoLabel,
} from "../contract/index.ts";
import { validateDoc } from "../contract/validate.ts";

type Json = Record<string, unknown>;
type Location = Finding["location"];
type Prose = {
  overview?: Json;
  notes?: unknown;
  findings?: Record<string, Json>;
};
export type RunFiles = {
  review: Json;
  /** validator-verdicts.json, absent on a lite or focused run. */
  verdicts?: Json;
  /** synthesized-findings.json and validator-input.json: where a rejected finding's title survives. */
  candidates?: unknown[];
};
export type DiffLines = Map<string, { RIGHT: Set<number>; LEFT: Set<number> }>;

const SEVERITY = { P0: "must-fix", P1: "must-fix", P2: "should-consider", P3: "nit" } as const;
const DEFAULT_LABEL = {
  "must-fix": { label: "issue", blocking: true },
  "should-consider": { label: "issue", blocking: false },
  nit: { label: "nitpick", blocking: null },
} as const;
const BADGE_COLOR: Record<Exclude<PullpoLabel, "issue">, string> = {
  praise: "28A745",
  nitpick: "F59E0B",
  suggestion: "3B82F6",
  todo: "E879F9",
  question: "8B5CF6",
};

export function badgeMarkdown(label: PullpoLabel, blocking: boolean | null): string {
  if (label !== "issue") {
    return `[![${label}](https://img.shields.io/badge/${label}-${BADGE_COLOR[label]})](https://pullpo.io/cc?l=${label})`;
  }
  return blocking
    ? "[![issue(blocking)](https://img.shields.io/badge/issue-blocking-374151?labelColor=EF4444)](https://pullpo.io/cc?l=issue&d=blocking)"
    : "[![issue(non-blocking)](https://img.shields.io/badge/issue-non--blocking-9CA3AF?labelColor=EF4444)](https://pullpo.io/cc?l=issue&d=non-blocking)";
}

/** The lines of each file a GitHub review comment can anchor to, per side. */
export function parseDiff(diff: string): DiffLines {
  const files: DiffLines = new Map();
  let current: { RIGHT: Set<number>; LEFT: Set<number> } | undefined;
  let left = 0;
  let right = 0;
  let inHunk = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      inHunk = false;
      current = undefined;
    } else if (!inHunk && line.startsWith("+++ ")) {
      const path = line.slice(4).replace(/^b\//, "");
      if (path !== "/dev/null") files.set(path, (current = { RIGHT: new Set(), LEFT: new Set() }));
    } else if (!inHunk && line.startsWith("--- ")) {
      const path = line.slice(4).replace(/^a\//, "");
      if (path !== "/dev/null" && !files.has(path)) files.set(path, (current = { RIGHT: new Set(), LEFT: new Set() }));
    } else if (line.startsWith("@@ ")) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
      if (!m) continue;
      left = Number(m[1]);
      right = Number(m[2]);
      inHunk = true;
    } else if (inHunk && current) {
      if (line.startsWith("+")) current.RIGHT.add(right++);
      else if (line.startsWith("-")) current.LEFT.add(left++);
      else if (line.startsWith(" ")) {
        current.LEFT.add(left++);
        current.RIGHT.add(right++);
      }
    }
  }
  return files;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const where = (f: Json) => (str(f.file) ? ` (\`${f.file}${typeof f.line === "number" ? `:${f.line}` : ""}\`)` : "");

/** One line for an advisory entry, which upstream writes as a string or a small object. */
function noteText(entry: unknown): string | undefined {
  if (!isObj(entry)) return str(entry);
  const head = str(entry.title) ?? str(entry.note) ?? str(entry.text) ?? str(entry.description) ?? str(entry.risk);
  const detail = head === str(entry.title) ? (str(entry.note) ?? str(entry.why_it_matters)) : undefined;
  if (!head) return JSON.stringify(entry);
  return `${head}${where(entry)}${detail ? `: ${detail}` : ""}`;
}

/** Every object carrying a stable `#`, wherever the merge leaf nested it. */
function byNumber(roots: unknown[]): Map<number, Json> {
  const found = new Map<number, Json>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (isObj(v)) {
      if (typeof v["#"] === "number" && str(v.title) && !found.has(v["#"])) found.set(v["#"], v);
      Object.values(v).forEach(walk);
    }
  };
  roots.forEach(walk);
  return found;
}

function runNote(review: Json): string {
  const coverage = isObj(review.coverage) ? review.coverage : {};
  const peer = isObj(review.peer) ? review.peer : undefined;
  const parts = [
    str(review.verdict) && `Verdict: ${review.verdict}`,
    str(coverage.depth) && `depth: ${coverage.depth}`,
    list(review.reviewers).length > 0 && `lenses: ${list(review.reviewers).join(", ")}`,
    peer && `cross-model pass: ${str(peer.outcome) ?? "unknown"}${str(peer.coverage) ? ` (${peer.coverage})` : ""}`,
  ].filter(Boolean);
  return `${parts.join("; ")}.`;
}

const plain = (text: string) => text.replaceAll("`", "");

/** The writer's wording when it differs from the generated text only in backticks, else the generated text. */
const markedUp = (generated: string, written: unknown): string =>
  typeof written === "string" && plain(written) === plain(generated) ? written : generated;

/** The writer's marked-up wording for each note it left otherwise unchanged. */
function markUp(generated: OverviewNote[], written: unknown): OverviewNote[] {
  const byPlain = new Map(list(written).flatMap((text) => (typeof text === "string" ? [[plain(text), text]] : [])));
  return generated.map((note) => ({ ...note, text: byPlain.get(plain(note.text)) ?? note.text }));
}

export function verdictsByNumber(run: RunFiles): Map<number, Json> {
  const verdicts = new Map<number, Json>();
  for (const v of list(run.verdicts?.verdicts)) if (isObj(v) && typeof v["#"] === "number") verdicts.set(v["#"], v);
  return verdicts;
}

export function notes(run: RunFiles, verdicts: Map<number, Json> = verdictsByNumber(run)): OverviewNote[] {
  const { review } = run;
  const out: OverviewNote[] = [{ kind: "run", text: runNote(review) }];
  const add = (kind: OverviewNote["kind"], entries: unknown) => {
    for (const entry of list(entries)) {
      const text = noteText(entry);
      if (text) out.push({ kind, text });
    }
  };
  add("pre-existing", review.pre_existing_findings);
  add("residual-risk", review.residual_risks);
  add("testing-gap", review.testing_gaps);
  add("deployment", review.deployment_notes);
  const shown = new Set(list(review.findings).map((f) => (isObj(f) ? f["#"] : undefined)));
  const candidates = byNumber(run.candidates ?? []);
  for (const [n, verdict] of verdicts) {
    if (verdict.status !== "rejected" || shown.has(n)) continue;
    const candidate = candidates.get(n);
    const subject = candidate ? `${candidate.title}${where(candidate)}` : `Finding #${n}`;
    out.push({ kind: "rejected", text: `${subject}: ${str(verdict.reason) ?? "no reason recorded"}` });
  }
  return out;
}

function verification(f: Json, verdict: Json | undefined): Finding["verification"] {
  const status = str(f.validation_status) ?? str(verdict?.status);
  const reason = str(f.validation_reason) ?? str(verdict?.reason);
  const reviewers = list(f.reviewers).filter((r): r is string => typeof r === "string");
  if (status === "confirmed")
    return { verdict: "confirmed", rationale: reason ?? "Confirmed by the verifier.", reviewers };
  if (status === "unresolved") {
    return {
      verdict: "inconclusive",
      rationale: reason ?? "The verifier could neither prove nor refute it.",
      reviewers,
    };
  }
  const evidence = str(f.first_evidence) ?? str(list(f.evidence)[0]);
  return {
    verdict: "unverified",
    rationale: `No verifier checked this finding; it rests on the lens's evidence${evidence ? `: ${evidence}` : "."}`,
    reviewers,
  };
}

/** The verification rationale the converter generates for each finding, by `#`, for the writer to mark up. */
export function rationales(run: RunFiles, verdicts: Map<number, Json> = verdictsByNumber(run)): Record<number, string> {
  const out: Record<number, string> = {};
  for (const f of list(run.review.findings)) {
    if (isObj(f) && typeof f["#"] === "number") out[f["#"]] = verification(f, verdicts.get(f["#"])).rationale;
  }
  return out;
}

export function convert(input: { run: RunFiles; pr: Json; prose: Prose; diff: DiffLines; generatedAt: string }): {
  doc?: FindingsDoc;
  problems: string[];
} {
  const { run, pr, prose, diff } = input;
  const problems: string[] = [];
  if (run.review.status !== "complete") {
    return {
      problems: [`review.json status is "${run.review.status}": ${str(run.review.reason) ?? "no reason given"}`],
    };
  }
  const verdicts = verdictsByNumber(run);

  const findings = list(run.review.findings).flatMap((raw): unknown[] => {
    if (!isObj(raw) || typeof raw["#"] !== "number") {
      problems.push(`review.json has a finding without a stable "#": ${JSON.stringify(raw).slice(0, 120)}`);
      return [];
    }
    const n = raw["#"];
    const written = prose.findings?.[String(n)];
    if (!written) {
      problems.push(`prose.findings["${n}"] is missing: every finding in review.json needs a body and a comment`);
      return [];
    }
    const severity = SEVERITY[raw.severity as keyof typeof SEVERITY];
    if (!severity) {
      problems.push(`finding #${n} has severity ${JSON.stringify(raw.severity)}, expected P0 to P3`);
      return [];
    }
    const location = (isObj(written.location) ? written.location : { file: raw.file, line: raw.line }) as Location;
    const side = location.side ?? "RIGHT";
    const lines = diff.get(location.file)?.[side];
    for (const line of [location.line, location.endLine ?? location.line]) {
      if (!lines?.has(line)) {
        problems.push(
          `finding #${n} anchors to ${location.file}:${line} (${side}), which is not a line of the diff: set prose.findings["${n}"].location to the nearest diff line the claim is about`,
        );
      }
    }
    const fallback = DEFAULT_LABEL[severity];
    const label = (str(written.label) ?? fallback.label) as PullpoLabel;
    const blocking =
      label === "issue" ? (typeof written.blocking === "boolean" ? written.blocking : severity === "must-fix") : null;
    const checked = verification(raw, verdicts.get(n));
    return [
      {
        id: `F${n}`,
        title: str(written.title) ?? raw.title,
        label,
        blocking,
        severity,
        location,
        body: written.body,
        supportingEvidence: written.supportingEvidence ?? [],
        verification: { ...checked, rationale: markedUp(checked.rationale, written.rationale) },
        source: {
          producer: "ce-code-review",
          severity: raw.severity,
          confidence: typeof raw.confidence === "number" ? raw.confidence : undefined,
          suggestedFix: str(raw.suggested_fix),
          fields: raw,
        },
        suggestedComment: { label, blocking, badgeMarkdown: badgeMarkdown(label, blocking), body: written.comment },
      },
    ];
  });

  const parsed = zFindingsDoc.safeParse({
    version: "0.2",
    runId: pr.runId,
    baseSha: pr.baseSha,
    headSha: pr.headSha,
    pr: { owner: pr.owner, repo: pr.repo, number: pr.number, url: pr.url, title: pr.title },
    generatedAt: input.generatedAt,
    overview: { ...prose.overview, notes: markUp(notes(run, verdicts), prose.notes) },
    findings,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) problems.push(`${issue.path.join(".") || "(root)"}: ${issue.message}`);
  }
  return problems.length > 0 ? { problems } : { doc: parsed.data, problems };
}

const readJson = (path: string): Json => JSON.parse(readFileSync(path, "utf8")) as Json;
function readOptional(path: string): Json | undefined {
  try {
    return readJson(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}
const readRun = (dir: string): RunFiles => ({
  review: readJson(join(dir, "review.json")),
  verdicts: readOptional(join(dir, "validator-verdicts.json")),
  candidates: ["synthesized-findings.json", "validator-input.json"].map((name) => readOptional(join(dir, name))),
});

/** The skill's run ID: `ce<number>-<first 7 of the head commit>`. */
export const ceRunId = (number: unknown, headSha: unknown) => `ce${number}-${String(headSha).slice(0, 7)}`;

/**
 * Offline mode: no `gh`, no revUI server. Converts the run, validates the document
 * against the contract pinned to its head, and writes the output folder:
 *   <outDir>/findings.json         the findings document, written last
 *   <outDir>/artifacts/            every file of the upstream run directory
 *   <outDir>/failure_reason.txt    instead of findings.json when upstream did not complete
 * The host loads findings.json with POST /api/run and artifacts/ with POST /api/run-artifacts.
 */
export function convertOffline(input: {
  runDir: string;
  outDir: string;
  pr?: string;
  prose?: string;
  diff?: string;
  generatedAt: string;
}): { problems: string[]; findings?: number } {
  const { runDir, outDir } = input;
  const run = readRun(runDir);
  const findingsPath = join(outDir, "findings.json");
  const failurePath = join(outDir, "failure_reason.txt");
  const copyArtifacts = () => {
    const dest = join(outDir, "artifacts");
    rmSync(dest, { recursive: true, force: true });
    cpSync(runDir, dest, { recursive: true, filter: (p) => !lstatSync(p).isSymbolicLink() });
  };
  if (run.review.status !== "complete") {
    const reason = `review.json status is "${run.review.status}": ${str(run.review.reason) ?? "no reason given"}`;
    mkdirSync(outDir, { recursive: true });
    rmSync(findingsPath, { force: true });
    copyArtifacts();
    writeFileSync(failurePath, `${reason}\n`);
    return { problems: [reason] };
  }
  const missing = (["pr", "prose", "diff"] as const).filter((name) => !input[name]);
  if (missing.length > 0) return { problems: [`missing ${missing.map((name) => `--${name}`).join(", ")}`] };
  const pr = readJson(input.pr as string);
  const runId = ceRunId(pr.number, pr.headSha);
  if (pr.runId !== undefined && pr.runId !== runId) {
    return {
      problems: [`pr.json runId is ${JSON.stringify(pr.runId)}, expected "${runId}" (ce<number>-<first 7 of headSha>)`],
    };
  }
  const { doc, problems } = convert({
    run,
    pr: { ...pr, runId },
    prose: readJson(input.prose as string) as Prose,
    diff: parseDiff(readFileSync(input.diff as string, "utf8")),
    generatedAt: input.generatedAt,
  });
  if (!doc) return { problems };
  const valid = validateDoc(doc, String(pr.headSha));
  if (!valid.ok) return { problems: valid.issues };
  mkdirSync(outDir, { recursive: true });
  copyArtifacts();
  rmSync(failurePath, { force: true });
  writeFileSync(`${findingsPath}.tmp`, `${JSON.stringify(doc, null, 2)}\n`);
  renameSync(`${findingsPath}.tmp`, findingsPath);
  return { problems: [], findings: doc.findings.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      "run-dir": { type: "string" },
      pr: { type: "string" },
      prose: { type: "string" },
      diff: { type: "string" },
      out: { type: "string" },
      "out-dir": { type: "string" },
      "list-notes": { type: "boolean" },
      "list-rationales": { type: "boolean" },
    },
  });
  const generatedAt = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  if (values["list-notes"] && values["run-dir"]) {
    console.log(JSON.stringify(notes(readRun(values["run-dir"])), null, 2));
    process.exit(0);
  }
  if (values["list-rationales"] && values["run-dir"]) {
    console.log(JSON.stringify(rationales(readRun(values["run-dir"])), null, 2));
    process.exit(0);
  }
  if (values["out-dir"] && values["run-dir"]) {
    const outDir = values["out-dir"];
    const { problems, findings } = convertOffline({ ...values, runDir: values["run-dir"], outDir, generatedAt });
    if (problems.length > 0) {
      console.error(problems.join("\n"));
      process.exit(1);
    }
    console.log(
      `${findings} findings, valid -> ${join(outDir, "findings.json")}, upstream files -> ${join(outDir, "artifacts")}`,
    );
    process.exit(0);
  }
  const missing = (["run-dir", "pr", "prose", "diff", "out"] as const).filter((name) => !values[name]);
  if (missing.length > 0) {
    console.error(`missing ${missing.map((name) => `--${name}`).join(", ")}`);
    process.exit(1);
  }
  const { doc, problems } = convert({
    run: readRun(values["run-dir"] as string),
    pr: readJson(values.pr as string),
    prose: readJson(values.prose as string) as Prose,
    diff: parseDiff(readFileSync(values.diff as string, "utf8")),
    generatedAt,
  });
  if (!doc) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  writeFileSync(values.out as string, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(`${doc.findings.length} findings, ${doc.overview?.notes?.length ?? 0} review notes -> ${values.out}`);
}
