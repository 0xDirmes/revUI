import type { PullpoLabel, Severity, VerificationVerdict } from "../types";

export const LABEL_COLORS: Record<PullpoLabel, string> = {
  praise: "#28A745",
  nitpick: "#F59E0B",
  suggestion: "#3B82F6",
  todo: "#E879F9",
  issue: "#EF4444",
  question: "#8B5CF6",
};

export const ISSUE_DETAIL_COLORS = {
  blocking: "#374151",
  "non-blocking": "#9CA3AF",
};

export function labelText(label: PullpoLabel, blocking?: boolean | null): string {
  if (label === "issue") return blocking ? "issue (blocking)" : "issue (non-blocking)";
  return label;
}

export const VERDICT_COLORS: Record<VerificationVerdict, string> = {
  confirmed: "#28A745",
  partial: "#F59E0B",
  inconclusive: "#9CA3AF",
  unverified: "#9CA3AF",
};

export const VERDICT_LABEL: Record<VerificationVerdict, string> = {
  confirmed: "Confirmed",
  partial: "Partial",
  inconclusive: "Inconclusive",
  unverified: "Not verified",
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  "must-fix": "Must fix",
  "should-consider": "Should consider",
  nit: "Nit",
};

// Presentation order = the skill's order.
const ORDER: PullpoLabel[] = ["issue", "suggestion", "question", "todo", "nitpick", "praise"];
export function labelRank(label: PullpoLabel, blocking?: boolean | null): number {
  const base = ORDER.indexOf(label) * 2;
  return label === "issue" && !blocking ? base + 1 : base;
}
