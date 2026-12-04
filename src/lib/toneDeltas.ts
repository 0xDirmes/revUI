// The tone-learning corpus: every comment the reviewer rewrote, captured as
// (what the producer suggested) → (what he shipped). Appended to tone-deltas.json
// on a real submit and folded into the tone files later (the fold is deferred).
// Pure + unit-tested; the middleware only appends what this returns.
import { effectiveComment } from "./effectiveComment.ts";
import type { FindingsDoc, PullpoLabel, Verdict } from "../types";
import { effectiveBody, normalizeMarkdown } from "./postReview.ts";

export type ToneDelta = {
  findingId: string;
  label: PullpoLabel;
  file: string;
  line: number;
  original: string; // the producer's suggested comment
  final: string; // what actually shipped (normalized, same as the posted comment)
  at: string; // ISO-8601 timestamp of the submit
};

export function buildToneDeltas(doc: FindingsDoc, verdicts: Record<string, Verdict>, at: string): ToneDelta[] {
  const out: ToneDelta[] = [];
  for (const f of doc.findings) {
    const v = verdicts[f.id];
    if (v?.decision !== "modify") continue;
    const original = v.original ?? f.suggestedComment.body;
    const final = effectiveBody(f, v); // exactly what posts, so the corpus can't drift
    if (final === normalizeMarkdown(original)) continue; // whitespace-only edit, nothing to learn
    out.push({
      findingId: f.id,
      label: effectiveComment(f, v).label,
      file: f.location.file,
      line: f.location.line,
      original,
      final,
      at,
    });
  }
  return out;
}
