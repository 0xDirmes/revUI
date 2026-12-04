// Everything revUI knows about one finding, for an agent fixing a review comment:
// the full explanation, the verification, the reviewer's decision, and the run's
// write-ups (each finder lens, the verifier, the ledger).
//
//   pnpm finding <comment-url> [--full] [--json]
//   pnpm finding <owner>/<repo>/<number> <findingId> [--run <runId>] [--full] [--json]
//   pnpm finding --findings <path/to/findings.json> <findingId> [--full] [--json]
//
// A comment URL is read with one `gh api` GET. Its hidden marker
// (src/lib/findingMarker.ts) names the finding and the run, which are then read
// from REVUI_DIR (default ~/.revui). Nothing is written. --findings reads a
// headless run's output, with its artifacts/ folder beside the file.
// --full inlines the verifier's, the raising lenses' and the ledger's write-ups (for a
// Compound Engineering run: validator-verdicts.json, <lens>.json and review.json).
import { lstat, readFile, readdir, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parseFindingsDoc, type Block, type Finding, type FindingsDoc } from "../contract/index.ts";
import { parseFindingMarker } from "../src/lib/findingMarker.ts";
import { anchorOf, commentBody } from "../src/lib/postReview.ts";
import { zVerdictsMap } from "../src/lib/schema.ts";
import { gh } from "../server/gh.ts";
import { dirOf, runArtifactsDir } from "../server/store.ts";

type Verdicts = ReturnType<typeof zVerdictsMap.parse>;
export type Run = {
  dir: string;
  doc: FindingsDoc;
  verdicts: Verdicts;
  posted: { comments?: Record<string, string> };
};
type GhComment = {
  body: string;
  html_url: string;
  path: string;
  original_line: number | null;
  side: string | null;
  original_commit_id: string;
};
export type Resolved = {
  run: Run;
  finding: Finding;
  matchedBy: string;
  artifactsDir: string | null;
  postedBody?: string; // the comment's text on GitHub, when looked up by URL
};

const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const optionalJson = (path: string) => readJson(path).catch(() => ({}));

async function loadRun(dir: string, file = join(dir, "findings.json")): Promise<Run | null> {
  let doc: FindingsDoc;
  try {
    doc = parseFindingsDoc(await readJson(file));
  } catch {
    return null;
  }
  const verdicts = zVerdictsMap.safeParse(await optionalJson(join(dir, "verdicts.json")));
  const posted = await optionalJson(join(dir, "posted.json"));
  return { dir, doc, verdicts: verdicts.success ? verdicts.data : {}, posted };
}

// The current run first, then every archived one under runs/.
async function allRuns(prKey: string): Promise<Run[]> {
  const root = dirOf(prKey);
  const runs = await readdir(join(root, "runs")).catch(() => [] as string[]);
  const loaded = await Promise.all([root, ...runs.map((r) => join(root, "runs", r))].map((d) => loadRun(d)));
  return loaded.filter((r): r is Run => r !== null);
}

function pick(run: Run, findingId: string, matchedBy: string, artifactsDir: string | null): Resolved {
  const finding = run.doc.findings.find((f) => f.id === findingId);
  if (!finding) throw new Error(`${findingId} is not in ${join(run.dir, "findings.json")}`);
  return { run, finding, matchedBy, artifactsDir };
}

const storeArtifacts = (prKey: string, doc: FindingsDoc) => (doc.runId ? runArtifactsDir(prKey, doc.runId) : null);

export async function fromStore(prKey: string, findingId: string, runId?: string): Promise<Resolved> {
  const runs = await allRuns(prKey);
  const run = runId ? runs.find((r) => r.doc.runId === runId) : runs.find((r) => r.dir === dirOf(prKey));
  if (!run) throw new Error(`no review${runId ? ` for run ${runId}` : ""} of ${prKey} in ${dirOf(prKey)}`);
  return pick(run, findingId, runId ? `run ${runId}` : "current review", storeArtifacts(prKey, run.doc));
}

export async function fromFindingsFile(path: string, findingId: string): Promise<Resolved> {
  const run = await loadRun(dirname(path), path);
  if (!run) throw new Error(`${path} is not a valid findings.json`);
  return pick(run, findingId, "findings file", join(run.dir, "artifacts"));
}

const COMMENT_URL =
  /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)\b.*#(?:discussion_)?r(\d+)$/;

export async function fromCommentUrl(url: string): Promise<Resolved> {
  const m = url.match(COMMENT_URL);
  if (!m) throw new Error(`not a PR review comment URL: ${url}`);
  const [, owner, repo, number, commentId] = m;
  const prKey = `${owner}/${repo}/${number}`;
  const comment: GhComment = JSON.parse(await gh(["api", `repos/${owner}/${repo}/pulls/comments/${commentId}`]));
  const ref = parseFindingMarker(comment.body ?? "");
  if (ref?.runId) {
    const r = await fromStore(prKey, ref.findingId, ref.runId);
    return { ...r, matchedBy: `hidden marker (finding ${ref.findingId}, run ${ref.runId})`, postedBody: comment.body };
  }
  // No run id to name the run: a comment posted before markers, or a marker
  // from a 0.1 review. A re-review reuses F1, F2..., so the id alone could name a
  // different finding. revUI pins each review to its head commit, so match the
  // commit, then the file, end line and side (and the marker's id when present).
  const how = ref ? "marker without a run, then commit and line" : "commit and line (comment has no marker)";
  const hit = findByAnchor(await allRuns(prKey), comment, ref?.findingId);
  if (!hit) throw new Error(`${url} names no run and matches no posted finding by commit and line in ${dirOf(prKey)}`);
  return { ...pick(hit.run, hit.finding.id, how, storeArtifacts(prKey, hit.run.doc)), postedBody: comment.body };
}

// The posted finding a comment sits on: same head commit, file, end line and side.
// Reviews without a head commit (0.1) never match, since nothing pins them.
export function findByAnchor(
  runs: Run[],
  comment: Pick<GhComment, "path" | "original_line" | "side" | "original_commit_id">,
  findingId?: string,
): { run: Run; finding: Finding } | null {
  for (const run of runs) {
    if (!run.doc.headSha || run.doc.headSha !== comment.original_commit_id) continue;
    const finding = run.doc.findings.find((f) => {
      const a = anchorOf(f);
      const posted = ["accept", "modify"].includes(run.verdicts[f.id]?.decision ?? "");
      const sameAnchor =
        a.path === comment.path && a.line === comment.original_line && a.side === (comment.side ?? "RIGHT");
      return posted && sameAnchor && (findingId === undefined || f.id === findingId);
    });
    if (finding) return { run, finding };
  }
  return null;
}

// ---- rendering ---------------------------------------------------------------

function fence(text: string, lang = ""): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((t) => t[0].length));
  const ticks = "`".repeat(Math.max(3, longest + 1));
  return `${ticks}${lang}\n${text}\n${ticks}`;
}

const quote = (text: string) =>
  text
    .split("\n")
    .map((l) => (l ? `> ${l}` : ">"))
    .join("\n");

function renderBlocks(blocks: Block[]): string {
  return blocks
    .map((b) => {
      switch (b.type) {
        case "prose":
          return b.text;
        case "code":
          return `\`${b.file}:${b.startLine}-${b.endLine}\`\n${fence(b.code, b.lang)}`;
        case "diagram":
          return fence(b.source, "mermaid");
        case "beforeAfter":
          return [b.caption, "Before:", fence(b.before, b.lang), "After:", fence(b.after, b.lang)]
            .filter(Boolean)
            .join("\n\n");
        case "concept":
          return `**${b.term}**\n\n${quote(renderBlocks(b.body))}`;
      }
    })
    .join("\n\n");
}

export async function listArtifactFiles(dir: string): Promise<string[]> {
  if (!(await lstat(dir).catch(() => null))?.isDirectory()) return [];
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .sort();
}

// The write-ups that speak to this finding: the verifier, the lenses that raised it, the ledger.
// A Compound Engineering run keeps the upstream run directory instead: the verifier's
// validator-verdicts.json, one <lens>.json per lens, and review.json for the whole run.
const isCe = (f: Finding) => f.source?.producer === "ce-code-review";
export const relevantNames = (f: Finding) =>
  isCe(f)
    ? ["validator-verdicts.json", ...f.verification.reviewers.map((r) => `${r}.json`), "review.json"]
    : ["verifier.md", ...f.verification.reviewers.map((r) => `${r}.md`), "ledger.md"];
const relevantNote = (f: Finding) => `this finding's verifier, lens or ${isCe(f) ? "review" : "ledger"}`;

export async function report(r: Resolved, full: boolean): Promise<string> {
  const { run, finding: f } = r;
  const { pr, runId, headSha } = run.doc;
  const v = run.verdicts[f.id];
  const loc = f.location;
  const postedUrl = run.posted.comments?.[f.id];
  const out = [
    `# ${f.id}: ${f.title}`,
    [
      `- **PR:** ${pr.owner}/${pr.repo}#${pr.number} (${pr.url})`,
      `- **Run:** ${runId ?? "not recorded"}${headSha ? ` at ${headSha.slice(0, 12)}` : ""}, found by ${r.matchedBy}`,
      `- **Type:** ${f.label}, ${f.severity}, ${f.blocking === null ? "blocking not set" : f.blocking ? "blocking" : "non-blocking"}`,
      `- **Location:** \`${loc.file}:${loc.line}${loc.endLine ? `-${loc.endLine}` : ""}\` (${loc.side ?? "RIGHT"})`,
      `- **Reviewer decision:** ${v?.decision ?? "not decided"}${postedUrl ? `, posted at ${postedUrl}` : ""}`,
    ].join("\n"),
    `## Verification\n\n**${f.verification.verdict}**, raised by ${f.verification.reviewers.join(", ") || "no lens recorded"}.\n\n${f.verification.rationale}`,
    r.postedBody !== undefined
      ? `## Comment on GitHub\n\n${fence(r.postedBody, "markdown")}`
      : `## Suggested comment\n\n${fence(v ? commentBody(f, v, "", runId) : f.suggestedComment.body, "markdown")}`,
    `## Explanation\n\n${renderBlocks(f.body) || "(none)"}`,
  ];
  if (f.supportingEvidence.length)
    out.push(
      `## Supporting evidence\n\n${f.supportingEvidence
        .map(
          (e) =>
            `\`${e.file}:${e.startLine}-${e.endLine}\`, ${e.kind} of \`${e.symbol}\`${e.note ? `: ${e.note}` : ""}\n${fence(e.code, e.lang)}`,
        )
        .join("\n\n")}`,
    );
  const paths = r.artifactsDir ? await listArtifactFiles(r.artifactsDir) : [];
  const files = await Promise.all(paths.map(async (path) => ({ path, bytes: (await stat(path)).size })));
  if (!files.length) {
    out.push(`## Write-ups\n\nNone saved for this run${r.artifactsDir ? ` (looked in ${r.artifactsDir})` : ""}.`);
    return out.join("\n\n");
  }
  const wanted = new Set(relevantNames(f));
  const relevant = files.filter((x) => wanted.has(relative(r.artifactsDir!, x.path)));
  out.push(
    `## Write-ups\n\n${r.artifactsDir}\n\n${files
      .map(
        (x) =>
          `- ${relative(r.artifactsDir!, x.path)} (${x.bytes} bytes)${relevant.includes(x) ? ` ← ${relevantNote(f)}` : ""}`,
      )
      .join("\n")}`,
  );
  if (full)
    for (const x of relevant) out.push(`### ${relative(r.artifactsDir!, x.path)}\n\n${await readFile(x.path, "utf8")}`);
  return out.join("\n\n");
}

// What --json prints: the finding, its decision, and where its run and write-ups live.
export async function jsonReport(r: Resolved) {
  const files = r.artifactsDir ? await listArtifactFiles(r.artifactsDir) : [];
  const { doc, verdicts, posted, dir } = r.run;
  return {
    pr: doc.pr,
    runId: doc.runId ?? null,
    headSha: doc.headSha ?? null,
    runDir: dir,
    matchedBy: r.matchedBy,
    finding: r.finding,
    decision: verdicts[r.finding.id] ?? null,
    postedUrl: posted.comments?.[r.finding.id] ?? null,
    artifacts: { dir: r.artifactsDir, files, relevant: relevantNames(r.finding) },
  };
}

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      run: { type: "string" },
      findings: { type: "string" },
      full: { type: "boolean" },
      json: { type: "boolean" },
    },
    allowPositionals: true,
  });
  let r: Resolved;
  if (values.findings && positionals.length === 1) r = await fromFindingsFile(values.findings, positionals[0]);
  else if (positionals.length === 1) r = await fromCommentUrl(positionals[0]);
  else if (positionals.length === 2 && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/\d+$/.test(positionals[0]))
    r = await fromStore(positionals[0], positionals[1], values.run);
  else {
    console.error(
      "usage: pnpm finding <comment-url> | <owner>/<repo>/<number> <findingId> [--run <id>] | --findings <file> <findingId>  [--full] [--json]",
    );
    return 1;
  }
  if (values.json) console.log(JSON.stringify(await jsonReport(r), null, 2));
  else console.log(await report(r, !!values.full));
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`finding: ${e?.stderr?.trim() || e?.message || e}`);
      process.exit(1);
    },
  );
}
