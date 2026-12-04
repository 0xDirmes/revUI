import { z } from "zod";

// The revUI finding contract is the producer surface. This is the one
// thing a producer and the app share: the shape of a findings.json.
// zod is the single source of truth; the types are z.infer'd from it (Block
// excepted — see below). App-internal persisted shapes (verdicts,
// config) live in src/lib/schema.ts, not here; the producer never emits them.

const zProse = z.object({ type: z.literal("prose"), text: z.string() });

const zCode = z.object({
  type: z.literal("code"),
  file: z.string(),
  startLine: z.number(),
  endLine: z.number(),
  highlight: z.array(z.number()).optional(), // absolute file line numbers
  lang: z.string(),
  code: z.string(),
});

const zDiagram = z.object({ type: z.literal("diagram"), format: z.literal("mermaid"), source: z.string() });

const zBeforeAfter = z.object({
  type: z.literal("beforeAfter"),
  lang: z.string(),
  caption: z.string().optional(),
  before: z.string(),
  after: z.string(),
});

// Block is recursive (a concept's body is itself Block[]), and z.lazy can't be
// z.infer'd — so Block is the one type written by hand, co-located with the
// schema it annotates. An inline, expandable explanation of one concept the
// finding leans on: woven into the prose where the concept is introduced; its
// detail (prose + the code that defines it) is revealed on demand.
export type Block =
  | { type: "prose"; text: string }
  | {
      type: "code";
      file: string;
      startLine: number;
      endLine: number;
      highlight?: number[]; // absolute file line numbers
      lang: string;
      code: string;
    }
  | { type: "diagram"; format: "mermaid"; source: string }
  | {
      type: "beforeAfter";
      lang: string;
      caption?: string;
      before: string;
      after: string;
    }
  | { type: "concept"; term: string; body: Block[] };

// Recursive: z.lazy + the explicit Block annotation break the cycle (TS can't
// infer a self-referential schema).
const zConcept = z.object({
  type: z.literal("concept"),
  term: z.string(),
  body: z.array(z.lazy((): z.ZodType<Block> => zBlock)),
});

const zBlock: z.ZodType<Block> = z.lazy(() =>
  z.discriminatedUnion("type", [zProse, zCode, zDiagram, zBeforeAfter, zConcept]),
);

const zStoryGroup = z.object({
  title: z.string().trim().min(1),
  points: z
    .array(
      z.object({
        label: z.string().trim().min(1),
        text: z.string().trim().min(1),
        evidence: z.array(z.discriminatedUnion("type", [zCode, zBeforeAfter])).min(1),
      }),
    )
    .min(1),
});

// The PR's story is context, separate from actionable findings and comments.
// Optional for existing reviews; producers include it even with zero findings.
const zOverview = z.object({
  lede: z.string().trim().min(1),
  stats: z
    .object({
      files: z.number().int().nonnegative(),
      additions: z.number().int().nonnegative(),
      deletions: z.number().int().nonnegative(),
    })
    .optional(),
  sections: z
    .array(
      z
        .object({
          kind: z.enum(["problem", "change", "effect", "verified"]),
          title: z.string().trim().min(1),
          body: z.array(zBlock),
          groups: z.array(zStoryGroup).min(1).optional(),
        })
        .refine((section) => section.body.length > 0 || !!section.groups, {
          message: "A section needs body blocks or story groups",
        })
        .refine((section) => !section.groups || section.kind === "change", {
          message: "Story groups belong in the change section",
          path: ["groups"],
        }),
    )
    .min(1)
    .refine((sections) => sections.filter((section) => section.groups).length <= 1, {
      message: "Use one grouped change section for the shared code panel",
    }),
  // One-line review notes shown after the review summary: what a producer
  // reports about the run that is not a finding to triage.
  notes: z
    .array(
      z.object({
        kind: z.enum(["run", "pre-existing", "residual-risk", "testing-gap", "deployment", "rejected"]),
        text: z.string().trim().min(1),
      }),
    )
    .optional(),
});

const zExcerpt = z.object({
  symbol: z.string(),
  kind: z.enum(["definition", "reference", "call-site"]),
  file: z.string(),
  startLine: z.number(),
  endLine: z.number(),
  lang: z.string(),
  code: z.string(),
  note: z.string().optional(),
});

const zLabel = z.enum(["praise", "nitpick", "suggestion", "todo", "issue", "question"]);
const zSeverity = z.enum(["must-fix", "should-consider", "nit"]);
// "unverified": no verifier checked the finding; it rests on its lens's evidence.
const zVerificationVerdict = z.enum(["confirmed", "partial", "inconclusive", "unverified"]);

// What the upstream producer recorded for a finding, kept verbatim in `fields`
// so a converted run loses nothing. The named fields are the ones revUI shows.
const zFindingSource = z.object({
  producer: z.string().trim().min(1),
  severity: z.string().optional(),
  confidence: z.number().optional(),
  suggestedFix: z.string().optional(),
  fields: z.record(z.unknown()),
});

const zPng = z.string().startsWith("data:image/png;base64,iVBORw0KGgo");

const zFinding = z.object({
  id: z.string(),
  title: z.string(),
  label: zLabel,
  blocking: z.boolean().nullable(),
  severity: zSeverity,
  location: z
    .object({
      file: z.string(),
      line: z.number().int().positive(),
      endLine: z.number().int().positive().optional(),
      side: z.enum(["RIGHT", "LEFT"]).optional(),
    })
    .refine(({ line, endLine }) => endLine === undefined || endLine >= line, {
      message: "endLine must be at or after line",
      path: ["endLine"],
    }),
  body: z.array(zBlock),
  supportingEvidence: z.array(zExcerpt),
  screenshots: z
    .object({
      caption: z.string().trim().min(1),
      before: zPng,
      after: zPng,
    })
    .optional(),
  verification: z.object({
    verdict: zVerificationVerdict,
    rationale: z.string(),
    reviewers: z.array(z.string()),
  }),
  source: zFindingSource.optional(),
  suggestedComment: z.object({
    label: zLabel,
    blocking: z.boolean().nullable(),
    badgeMarkdown: z.string(),
    body: z.string(),
  }),
});

// owner/repo must be valid GitHub path segments — they get interpolated into
// `gh api` REST paths, so a `/` or `..` could retarget the request.
const zGhSegment = z
  .string()
  .regex(/^[A-Za-z0-9_.-]+$/)
  .refine((s) => s !== "." && s !== "..");

const zFindingsDocBody = z.object({
  pr: z.object({
    owner: zGhSegment,
    repo: zGhSegment,
    number: z.number().int().positive(),
    url: z.string(),
    title: z.string(),
    // Legacy producer metadata, accepted for compatibility but unused by revUI.
    repoPath: z.string().optional(),
  }),
  generatedAt: z.string(),
  overview: zOverview.optional(),
  findings: z.array(zFinding),
});

export const zFindingsDoc = z.discriminatedUnion("version", [
  zFindingsDocBody.extend({
    version: z.literal("0.1"),
    runId: z.undefined().optional(),
    baseSha: z.undefined().optional(),
    headSha: z.undefined().optional(),
  }),
  zFindingsDocBody.extend({
    version: z.literal("0.2"),
    runId: z.string().min(1),
    baseSha: z.string().regex(/^[0-9a-f]{40,64}$/i),
    headSha: z.string().regex(/^[0-9a-f]{40,64}$/i),
  }),
]);

export type PullpoLabel = z.infer<typeof zLabel>;
export type Severity = z.infer<typeof zSeverity>;
export type VerificationVerdict = z.infer<typeof zVerificationVerdict>;
export type Excerpt = z.infer<typeof zExcerpt>;
export type Finding = z.infer<typeof zFinding>;
export type Overview = z.infer<typeof zOverview>;
export type OverviewNote = NonNullable<Overview["notes"]>[number];
export type FindingsDoc = z.infer<typeof zFindingsDoc>;

/** Throws ZodError on a malformed document. */
export function parseFindingsDoc(data: unknown): FindingsDoc {
  return zFindingsDoc.parse(data);
}
