// Re-export barrel. Types are defined once at their source and re-exported here so
// the app's `import … from "../types"` convention stays stable.
//   - Finding shapes: ../../contract (the producer surface, zod-canonical).
//   - App-internal persisted shapes: ./lib/schema.
// Block is the lone hand-written type (its recursion defeats z.infer); everything
// else is z.infer'd at its source.
export type {
  Block,
  Excerpt,
  Finding,
  FindingsDoc,
  Overview,
  OverviewNote,
  PullpoLabel,
  Severity,
  VerificationVerdict,
} from "../contract";

export type {
  Decision,
  Verdict,
  RepoConfig,
  RevuiConfig,
} from "./lib/schema";
