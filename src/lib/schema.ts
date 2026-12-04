import { z } from "zod";
import type { FindingsDoc } from "../../contract";

// App-internal persisted-file shapes: the write-back files revUI itself owns
// (verdicts, config). The producer never emits these — the
// finding contract it *does* emit lives in ../../contract. zod is the single
// source of truth; the types are z.infer'd from it.

// Canonical `owner/repo`, the key every config map is held to. These strings
// interpolate into gh API paths, so `.` / `..` / empty segments would escape them.
const REPO_SEGMENT = /^[A-Za-z0-9_.-]+$/;

export function isRepoKey(key: unknown): key is string {
  if (typeof key !== "string") return false;
  const parts = key.split("/");
  return parts.length === 2 && parts.every((p) => REPO_SEGMENT.test(p) && p !== "." && p !== "..");
}

const zDecision = z.enum(["accept", "modify", "omit"]);

export const zVerdict = z
  .object({
    decision: zDecision,
    finalComment: z.string().optional(),
    original: z.string().optional(),
    reason: z.string().optional(),
    commentLabel: z.enum(["issue", "suggestion", "question", "nitpick", "todo", "praise"]).optional(),
    commentBlocking: z.boolean().nullable().optional(),
  })
  .transform((v) => (v.commentLabel && v.commentLabel !== "issue" ? { ...v, commentBlocking: null } : v));

export const zVerdictChanges = z.record(z.string(), zVerdict.nullable());
export const zVerdictsMap = z.record(z.string(), zVerdict);

// One token names the exact run a browser loaded. v0.1 documents
// predate runId, so generatedAt remains their stable compatibility token.
export const reviewRunId = (doc: FindingsDoc): string => doc.runId ?? doc.generatedAt;
export const sameReviewRun = (doc: FindingsDoc, runId: unknown): boolean =>
  typeof runId === "string" && runId === reviewRunId(doc);

// Legacy config entries still define inbox scope. Clone paths/checks are unused.
const zRepoConfig = z.object({ path: z.string(), check: z.string().optional() });

// Keys interpolate into gh API paths, so hold them to canonical `owner/repo`. A
// blank or half-written key fails the whole read rather than sitting in the file
// looking configured.
const zRepoKey = z.string().refine(isRepoKey, 'expected a canonical "owner/repo" key');

// Unrecognized keys are ignored rather than rejected (zod's object default), so a
// config still carrying `review`/`autoReview` from when revUI launched its own
// reviews keeps working for inbox scope instead of reading as malformed.
export const zRevuiConfig = z.object({
  repos: z.record(zRepoKey, zRepoConfig),
});

export type Decision = z.infer<typeof zDecision>;
export type Verdict = z.infer<typeof zVerdict>;
export type RepoConfig = z.infer<typeof zRepoConfig>;
export type RevuiConfig = z.infer<typeof zRevuiConfig>;
