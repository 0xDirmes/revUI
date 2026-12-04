import { LABEL_COLORS, ISSUE_DETAIL_COLORS } from "./labels.ts";
import type { Finding, PullpoLabel, Verdict } from "../types";

// Resolve reviewer-owned classification without mutating producer evidence.
export function effectiveComment(finding: Finding, verdict?: Verdict) {
  const original = finding.suggestedComment;
  const modified = verdict?.decision === "modify";
  const label = modified ? (verdict.commentLabel ?? original.label) : original.label;
  const blocking =
    label === "issue"
      ? modified && verdict.commentBlocking !== undefined
        ? verdict.commentBlocking === true
        : original.blocking === true
      : null;
  const unchanged =
    label === original.label && blocking === (original.label === "issue" ? original.blocking === true : null);
  return { label, blocking, badgeMarkdown: unchanged ? original.badgeMarkdown : badgeMarkdown(label, blocking) };
}

export function badgeMarkdown(label: PullpoLabel, blocking: boolean | null): string {
  if (label === "issue") {
    const detail = blocking ? "blocking" : "non-blocking";
    const badge = `${detail.replaceAll("-", "--")}-${ISSUE_DETAIL_COLORS[detail].slice(1)}`;
    return `[![issue(${detail})](https://img.shields.io/badge/issue-${badge}?labelColor=${LABEL_COLORS.issue.slice(1)})](https://pullpo.io/cc?l=issue&d=${detail})`;
  }
  return `[![${label}](https://img.shields.io/badge/${label}-${LABEL_COLORS[label].slice(1)})](https://pullpo.io/cc?l=${label})`;
}
