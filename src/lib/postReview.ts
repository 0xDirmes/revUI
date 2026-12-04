// Pure assembly of a GitHub pull-request review from findings + verdicts.
// No I/O: the middleware reads the files and execs `gh`; this decides *what*
// gets posted (which comments, what text, what line). Unit-tested in isolation,
// and imported by the browser for live counts so the two can't drift.
import { effectiveComment } from "./effectiveComment.ts";
import { findingMarker } from "./findingMarker.ts";
import { omissionFeedback } from "./omissionFeedback.ts";
import type { Finding, FindingsDoc, Verdict } from "../types";

// GitHub ranges end at `line`; start_line/start_side are only sent for ranges.
export type ReviewComment = {
  path: string;
  line: number;
  side: "RIGHT" | "LEFT";
  start_line?: number;
  start_side?: "RIGHT" | "LEFT";
  body: string;
};
export type ReviewEvent = "COMMENT" | "APPROVE";
export type ReviewPayload = { event: ReviewEvent; body?: string; comments: ReviewComment[]; commit_id?: string };

export type Counts = { accepted: number; modified: number; omitted: number; pending: number };

export function counts(doc: FindingsDoc, verdicts: Record<string, Verdict>): Counts {
  const c: Counts = { accepted: 0, modified: 0, omitted: 0, pending: 0 };
  for (const f of doc.findings) {
    const d = verdicts[f.id]?.decision;
    if (d === "accept") c.accepted++;
    else if (d === "modify") c.modified++;
    else if (d === "omit") c.omitted++;
    else c.pending++;
  }
  return c;
}

// Only touch user-typed text: a textarea yields LF already, but a paste can carry
// CRLF, and trailing blank lines render as awkward gaps. Deliberately conservative
// so a `suggestion` fence the user kept survives byte-for-byte. Accepted comments
// skip this entirely (producer output is already clean).
export function normalizeMarkdown(md: string): string {
  return md.replace(/\r\n?/g, "\n").trim();
}

export function anchorOf(f: Finding): Omit<ReviewComment, "body"> {
  const { file, line, endLine, side = "RIGHT" } = f.location;
  return endLine !== undefined && endLine > line
    ? { path: file, line: endLine, side, start_line: line, start_side: side }
    : { path: file, line, side };
}

// The comment text that will be posted: a modify is normalized, everything else
// passes through byte-identical. Exported so the UI preview renders exactly what
// posts (no badge — the preview shows that as a separate chip).
export function effectiveBody(f: Finding, v?: Verdict): string {
  return v?.decision === "modify"
    ? normalizeMarkdown(v.finalComment ?? f.suggestedComment.body)
    : f.suggestedComment.body;
}

// The full posted body: optional prefix, badge, comment, then the hidden marker
// that leads back to the finding (findingMarker.ts).
// prefix is the server's REVUI_COMMENT_PREFIX (e.g. "🤖"), set on the badge line.
export function commentBody(f: Finding, v: Verdict, prefix = "", runId?: string): string {
  const badge = effectiveComment(f, v).badgeMarkdown;
  return `${prefix ? `${prefix} ${badge}` : badge}\n\n${effectiveBody(f, v)}\n\n${findingMarker(f.id, runId)}`;
}

// Accept + modify become comments; omit and pending (undecided) are dropped.
export function buildComments(doc: FindingsDoc, verdicts: Record<string, Verdict>, prefix = ""): ReviewComment[] {
  const out: ReviewComment[] = [];
  for (const f of doc.findings) {
    const v = verdicts[f.id];
    if (!v || (v.decision !== "accept" && v.decision !== "modify")) continue;
    out.push({ ...anchorOf(f), body: commentBody(f, v, prefix, doc.runId) });
  }
  return out;
}

// The app URL for this PR's review, matching the inbox's ?pr=owner/repo/number
// contract so the link lands on the same view.
export function reviewUrl(doc: FindingsDoc, appOrigin: string): string {
  const { owner, repo, number } = doc.pr;
  return `${appOrigin.replace(/\/$/, "")}/?pr=${owner}/${repo}/${number}`;
}

// "revUI" links back to this review so the reviewer can hop PR ↔ review. The link
// is reviewer-local (usually localhost), so it only works for the reviewer.
function revuiMark(doc: FindingsDoc, appOrigin?: string): string {
  return appOrigin ? `[revUI](${reviewUrl(doc, appOrigin)})` : "revUI";
}

// GitHub refuses a review body over 65,536 characters; the omitted lines get
// most of it, and each reason a few sentences.
const OMITTED_BUDGET = 60_000;
const MAX_TEXT = 300;
// One line, capped, and with a zero-width space after each "@" so a name in a
// title or reason notifies nobody.
const oneLine = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim();
  const capped = line.length > MAX_TEXT ? `${line.slice(0, MAX_TEXT - 1).trimEnd()}…` : line;
  return capped.replace(/@(?=[A-Za-z0-9])/g, "@\u200b");
};

// One line per omitted finding, with the consumer's reason when there is one, so
// the pull request shows what was found and not posted. Pending findings are not
// omitted and are left out. A leading "Proposed:" is dropped, as on the card.
// Lines past the budget are counted in a last line instead.
export function omittedLines(doc: FindingsDoc, verdicts: Record<string, Verdict>): string {
  const lines = doc.findings
    .filter((f) => verdicts[f.id]?.decision === "omit")
    .map((f) => {
      const reason = omissionFeedback(verdicts[f.id].reason);
      const where = `\`${f.location.file}:${f.location.line}\``;
      return `- ${oneLine(f.title)} (${where})${reason ? `: ${oneLine(reason)}` : ""}`;
    });
  let size = 0;
  const kept = lines.filter((line) => (size += line.length + 1) <= OMITTED_BUDGET);
  if (kept.length < lines.length) kept.push(`- …and ${lines.length - kept.length} more.`);
  return kept.length ? `\n\nOmitted:\n${kept.join("\n")}` : "";
}

export function topLevelBody(doc: FindingsDoc, verdicts: Record<string, Verdict>, appOrigin?: string): string {
  const n = buildComments(doc, verdicts).length;
  const posted = n === 0 ? "no inline comments" : `${n} inline ${n === 1 ? "comment" : "comments"}`;
  return `Reviewed with ${revuiMark(doc, appOrigin)} — ${posted}.${omittedLines(doc, verdicts)}`;
}

export function buildReview(
  doc: FindingsDoc,
  verdicts: Record<string, Verdict>,
  event: ReviewEvent = "COMMENT",
  prefix = "",
  appOrigin?: string,
): ReviewPayload {
  if (event === "APPROVE") {
    if (!doc.headSha) throw new Error("This review has no commit identity. Regenerate the review before approving.");
    return {
      event,
      commit_id: doc.headSha,
      body: `Approved with ${revuiMark(doc, appOrigin)}.${omittedLines(doc, verdicts)}`,
      comments: buildComments(doc, verdicts, prefix),
    };
  }
  return {
    event: "COMMENT",
    ...(doc.headSha ? { commit_id: doc.headSha } : {}),
    body: topLevelBody(doc, verdicts, appOrigin),
    comments: buildComments(doc, verdicts, prefix),
  };
}
