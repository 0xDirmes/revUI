import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

// Hard line breaks, one line each; the comment clamps at 5 × 1.65em (about 5.9 of these 1.4 lines).
for (const [paras, toggle] of [
  [7, false],
  [12, true],
] as const) {
  test(`a comment ${paras} lines long ${toggle ? "gets" : "skips"} show more`, async ({ page, request }) => {
    const doc = structuredClone(demo);
    doc.pr.number = 830 + paras;
    doc.runId = `clamp-${paras}`;
    doc.findings[0].suggestedComment.body = Array.from({ length: paras }, (_, i) => `line ${i + 1}`).join("  \n");
    expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
    await page.goto(`/?pr=example/demo/${830 + paras}`);
    await expect(page.getByText(`line ${paras}`, { exact: true })).toBeAttached();
    await expect(page.getByRole("button", { name: "show more" })).toHaveCount(toggle ? 1 : 0);
  });
}
