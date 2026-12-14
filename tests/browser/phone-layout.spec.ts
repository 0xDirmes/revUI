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

test("on a phone the inbox fits the screen with each PR title visible", async ({ page }) => {
  const title = "Leave returns, refunds and pending deliveries out of a transaction's received amount";
  const row = {
    prKey: "example/demo/851",
    owner: "example",
    repo: "demo",
    number: 851,
    title,
    url: "https://github.com/example/demo/pull/851",
    author: "app/devin-ai-integration",
    updatedAt: "2026-01-01",
    baseRefName: "main",
    headRefName: "b",
    headRepository: "example/demo",
    reviewed: true,
    pending: false,
    commitsSinceReview: 1991,
    findings: 10,
    accepted: 4,
    omitted: 4,
  };
  await page.route("**/api/inbox", (route) => route.fulfill({ json: { rows: [row], scopedRepos: 1, stale: false } }));
  await page.goto("/");
  const link = page.getByRole("link", { name: title });
  await expect(link).toBeVisible();
  expect((await link.boundingBox())!.width).toBeGreaterThan(200);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("on a phone the comment type, blocking and feedback controls stay on screen", async ({ page, request }) => {
  const doc = structuredClone(demo);
  doc.pr.number = 852;
  doc.runId = "phone-controls";
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto(`/?pr=example/demo/852`);
  await page.getByRole("button", { name: "Show sidebar" }).click();
  await page.getByRole("button", { name: new RegExp(doc.findings[0].title.slice(0, 20)) }).click();
  await page.getByRole("button", { name: /^Edit/ }).click();
  await expect(page.getByLabel("Comment type")).toBeInViewport({ ratio: 1 });
  await page.getByLabel("Comment type").selectOption("issue");
  await expect(page.getByLabel("Blocking", { exact: true })).toBeInViewport({ ratio: 1 });
  // While editing, the bottom bar becomes Cancel and Save.
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: /^Omit/ }).click();
  // The only finding is the last, so Omit opens Finish review; go back to it.
  await page.getByRole("button", { name: "Back to findings" }).click();
  await expect(page.getByRole("button", { name: /^Give feedback/ })).toBeInViewport({ ratio: 1 });
});
