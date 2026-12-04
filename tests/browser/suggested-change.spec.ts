import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

for (const matching of [true, false]) {
  test(`suggestion renders ${matching ? "removed and added lines" : "added lines only"}`, async ({ page, request }) => {
    // GIVEN: a synthetic finding with a suggestion and optional matching original.
    const doc = structuredClone(demo);
    doc.pr.number = matching ? 21801 : 21802;
    doc.runId = `suggestion-${doc.pr.number}`;
    doc.findings[0].body = matching
      ? [{ type: "beforeAfter", lang: "ts", before: "old value", after: "new value" }]
      : [{ type: "prose", text: "No original lines available." }];
    doc.findings[0].suggestedComment.body = "```suggestion\nnew value\n```";
    expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
    // WHEN: the suggested comment is rendered.
    await page.goto(`/?pr=example/demo/${doc.pr.number}&dryRun=1`);
    const change = page.getByLabel("Suggested change", { exact: true });
    // THEN: the header and markers distinguish available evidence from the fallback.
    await expect(change.getByText("Suggested change", { exact: true })).toBeVisible();
    await expect(change.locator('[data-suggestion-row="+"]')).toContainText("+new value");
    await expect(change.locator('[data-suggestion-row="-"]')).toHaveCount(matching ? 1 : 0);
    if (matching) await expect(change.locator('[data-suggestion-row="-"]')).toContainText("−old value");
    await page.getByRole("button", { name: /^Edit/ }).click();
    await page.getByRole("tab", { name: "Preview" }).click();
    await expect(page.getByRole("tabpanel").getByLabel("Suggested change")).toBeVisible();
  });
}
