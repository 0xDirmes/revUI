import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseFindingsDoc } from "./index.ts";
import { validateDoc } from "./validate.ts";

const fixture = JSON.parse(readFileSync(new URL("../fixtures/demo.findings.json", import.meta.url), "utf8"));
const overview = {
  lede: "Keep retries within the configured limit.",
  stats: { files: 1, additions: 1, deletions: 1 },
  sections: [
    {
      kind: "change",
      title: "Change",
      body: [
        { type: "beforeAfter", lang: "ts", before: "i <= attempts", after: "i < attempts" },
        { type: "concept", term: "Retry budget", body: [{ type: "prose", text: "Includes the first attempt." }] },
      ],
    },
  ],
};

test("a producer's story survives parsing even when the review has no findings", () => {
  const doc = parseFindingsDoc({ ...fixture, findings: [], overview });
  assert.deepEqual(doc.overview, overview);
  assert.deepEqual(validateDoc(doc), { ok: true, count: 0 });
});

test("older documents still parse without a story", () => {
  assert.equal(parseFindingsDoc(fixture).overview, undefined);
});

test("invalid story content is rejected at the producer boundary", () => {
  for (const invalid of [
    { ...overview, lede: "" },
    { ...overview, stats: { files: -1, additions: 1, deletions: 0 } },
    { ...overview, sections: [] },
    { ...overview, sections: [{ kind: "unknown", title: "Change", body: [] }] },
    { ...overview, sections: [{ kind: "change", title: "Change", body: [{ type: "diagram", format: "mermaid" }] }] },
  ]) {
    const result = validateDoc({ ...fixture, overview: invalid });
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.issues.some((issue) => issue.startsWith("overview")));
  }
});

test("structured story groups preserve claim evidence alongside legacy blocks", () => {
  const groups = [
    {
      title: "Retry budget",
      points: [
        {
          label: "Bound attempts",
          text: "Stop at the configured limit.",
          evidence: [
            {
              type: "code",
              file: "retry.ts",
              startLine: 4,
              endLine: 4,
              lang: "ts",
              code: "i < attempts",
              highlight: [4],
            },
          ],
        },
      ],
    },
  ];
  const structured = { ...overview, sections: [{ kind: "change", title: "Change", body: [], groups }] };
  assert.deepEqual(parseFindingsDoc({ ...fixture, overview: structured }).overview, structured);
  for (const invalid of [
    [],
    [{ title: "Empty", points: [] }],
    [{ title: "Bad", points: [{ label: "Claim", text: "Claim", evidence: [] }] }],
  ]) {
    assert.equal(
      validateDoc({
        ...fixture,
        overview: { ...structured, sections: [{ ...structured.sections[0], groups: invalid }] },
      }).ok,
      false,
    );
  }
});
