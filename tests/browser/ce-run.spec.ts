import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

test("a converted Compound Engineering run shows its review notes and each finding's upstream assessment", async ({
  page,
  request,
}) => {
  const overview = {
    lede: "Keep retries within the configured limit.",
    sections: [{ kind: "change", title: "Change", body: [{ type: "prose", text: "The loop stops at the limit." }] }],
    notes: [
      { kind: "run", text: "Verdict: Ready with fixes; depth: lite; lenses: correctness." },
      { kind: "residual-risk", text: "Refunds are untested." },
      { kind: "rejected", text: "Missing validation (`src/pay.ts:10`): The caller already validates." },
    ],
  };
  const finding = {
    ...demo.findings[0],
    verification: { verdict: "unverified", rationale: "No verifier checked this finding.", reviewers: ["correctness"] },
    source: {
      producer: "ce-code-review",
      severity: "P1",
      confidence: 75,
      suggestedFix: "Compare with `<` so the first call counts.",
      fields: { "#": 1, autofix_class: "gated_auto" },
    },
  };
  const doc = { ...demo, overview, findings: [finding], runId: "ce-run", pr: { ...demo.pr, number: 831 } };
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/831&dryRun=1");

  const notes = page.getByRole("region", { name: "Review notes", exact: true });
  await expect(page.getByLabel("Review verdict", { exact: true })).toHaveText(
    "Verdict: Ready with fixes; depth: lite; lenses: correctness.",
  );
  await expect(notes.getByRole("listitem")).toHaveText([
    "Residual riskRefunds are untested.",
    "RejectedMissing validation (src/pay.ts:10): The caller already validates.",
  ]);

  await page.getByRole("button", { name: "Review 1 finding" }).click();
  await expect(page.getByText("Not verified", { exact: true })).toBeVisible();
  const upstream = page.getByRole("region", { name: "Upstream assessment", exact: true });
  await expect(upstream).toContainText("ce-code-review");
  await expect(upstream.getByText("P1", { exact: true })).toBeVisible();
  await expect(upstream.getByText("confidence 75", { exact: true })).toBeVisible();
  await expect(upstream).toContainText("Compare with < so the first call counts.");
});
