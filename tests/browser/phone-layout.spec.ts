import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

test.use({ viewport: { width: 390, height: 844 } });

test("on a phone the list and the detail take turns on the full screen", async ({ page, request }) => {
  const doc = structuredClone(demo);
  doc.pr.number = 850;
  doc.runId = "phone";
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/850");
  const finding = page.getByRole("button", { name: new RegExp(doc.findings[0].title.slice(0, 20)) });
  await expect(finding).toBeHidden();
  await page.getByRole("button", { name: "Show sidebar" }).click();
  await finding.click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(finding).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
