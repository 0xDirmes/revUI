import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

const injection = '<img src=x onerror="document.documentElement.dataset.revuiProbe=1">';

test("malformed diagram shows the source as text without executing HTML", async ({ page, request }) => {
  const doc = structuredClone(demo);
  doc.findings[0].body = [{ type: "diagram", format: "mermaid", source: injection }];
  const result = await request.post("/api/run", { data: doc });
  expect(result.ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/1");
  await expect(page.locator(".mermaid-svg")).toContainText("UnknownDiagramError");
  expect(await page.locator("html").getAttribute("data-revui-probe")).toBeNull();
  await expect(page.locator(".mermaid-svg")).toContainText(
    /<img src=x onerror=["']document\.documentElement\.dataset\.revuiProbe=1["']>/,
  );
  await expect(page.locator(".mermaid-svg img")).toHaveCount(0);
});

test("valid diagrams render and cannot enable script callbacks through directives", async ({ page, request }) => {
  const doc = structuredClone(demo);
  doc.runId = "valid-diagram";
  doc.findings[0].body = [
    {
      type: "diagram",
      format: "mermaid",
      source: '%%{init: {"securityLevel": "loose"}}%%\nflowchart LR\n  A[Start] --> B[Done]\n  click A revuiCallback',
    },
  ];
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/1");
  await expect(page.locator(".mermaid-svg svg")).toBeVisible();
  await expect(page.locator(".mermaid-svg")).toContainText("Start");
  await page.evaluate(() => {
    (window as any).revuiCallback = () => {
      document.documentElement.dataset.revuiProbe = "1";
    };
  });
  await page.locator(".mermaid-svg .node").filter({ hasText: "Start" }).click();
  expect(await page.locator("html").getAttribute("data-revui-probe")).toBeNull();
});

test("credential-free demo publishes, renders, accepts, and submits a dry run", async ({ page, request }) => {
  expect((await request.post("/api/run", { data: demo })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/1&dryRun=1");
  await expect(page.getByRole("heading", { name: demo.findings[0].title })).toBeVisible();
  await expect(page.locator("pre").first()).toContainText("const attempts");
  if (process.env.REVUI_SCREENSHOT) await page.screenshot({ path: process.env.REVUI_SCREENSHOT });
  await page.getByRole("button", { name: /^Accept/ }).click();
  await page.getByRole("radio", { name: /^Comment/ }).click();
  await page.getByRole("button", { name: "Dry-run submit", exact: true }).click();
  const submitted = page.waitForResponse((r) => r.url().endsWith("/api/submit") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Confirm 1 comment", exact: true }).click();
  const result = await (await submitted).json();
  expect(result.dryRun).toBe(true);
  expect(result.payload.body).toBe(
    "Reviewed with [revUI](http://127.0.0.1:5198/?pr=example/demo/1) — 1 inline comment.",
  );
  expect(result.payload.comments[0]).toMatchObject({ path: "src/retry.ts", line: 2 });
  await expect(page.getByText("Dry run — 1 comment logged to the server console.")).toBeVisible();
});

test("HTML in valid diagram labels cannot execute handlers", async ({ page, request }) => {
  const doc = structuredClone(demo);
  doc.runId = "html-label";
  doc.findings[0].body = [
    {
      type: "diagram",
      format: "mermaid",
      source: `flowchart LR\n  A["<img src=x onerror='document.documentElement.dataset.revuiProbe=1'>"] --> B[Done]`,
    },
  ];
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/1");
  await expect(page.locator(".mermaid-svg svg")).toBeVisible();
  await expect(page.locator(".mermaid-svg [onerror]")).toHaveCount(0);
  expect(await page.locator("html").getAttribute("data-revui-probe")).toBeNull();
});

test("the server comment prefix shows ahead of the badge, in the card and the editor", async ({ page, request }) => {
  expect((await request.post("/api/run", { data: demo })).ok()).toBeTruthy();
  await page.route("**/api/findings*", async (route) => {
    const json = await (await route.fetch()).json();
    await route.fulfill({ json: { ...json, commentPrefix: ":robot:" } });
  });
  await page.goto("/?pr=example/demo/1");
  await expect(page.getByText("🤖", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Edit/ }).click();
  await expect(page.getByRole("region", { name: "Suggested comment" }).getByText("🤖", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Edit suggested comment")).not.toHaveValue(/:robot:/);
  if (process.env.REVUI_PREFIX_SCREENSHOT) await page.screenshot({ path: process.env.REVUI_PREFIX_SCREENSHOT });
});
