import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

async function publish(request: APIRequestContext, number: number) {
  const doc = structuredClone(demo);
  doc.pr.number = number;
  doc.runId = `finding-width-${number}`;
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  return doc;
}

// The finding column is the heading's container. Measure it against the
// detail pane beside the sidebar.
async function column(page: Page, title: string) {
  const heading = page.getByRole("heading", { level: 1, name: title });
  await expect(heading).toBeVisible();
  return heading.evaluate((el) => {
    const col = el.parentElement!.getBoundingClientRect();
    const main = el.closest("main")!.getBoundingClientRect();
    const style = getComputedStyle(el.parentElement!);
    return {
      width: col.width,
      main: main.width,
      left: col.left - main.left,
      right: main.right - col.right,
      padding: [style.paddingLeft, style.paddingRight],
    };
  });
}

async function openFirstFinding(page: Page, number: number, title: string) {
  await page.goto(`/?pr=example/demo/${number}&dryRun=1`);
  await page.locator("aside").first().getByText(title, { exact: true }).click();
}

test("the finding column caps at 1120px and stays centered on a wide window", async ({ page, request }) => {
  const doc = await publish(request, 832);
  const title = doc.findings[0].title;
  await page.setViewportSize({ width: 1830, height: 920 });
  await openFirstFinding(page, 832, title);
  const box = await column(page, title);
  expect(box.width).toBe(1120);
  expect(box.main).toBeGreaterThan(1120);
  expect(Math.abs(box.left - box.right)).toBeLessThanOrEqual(1);
  expect(box.padding).toEqual(["32px", "32px"]);
});

test("the finding column fills the detail pane on a 1280px window", async ({ page, request }) => {
  const doc = await publish(request, 833);
  const title = doc.findings[0].title;
  await page.setViewportSize({ width: 1280, height: 800 });
  await openFirstFinding(page, 833, title);
  const box = await column(page, title);
  expect(box.main).toBeLessThanOrEqual(1120);
  expect(box.width).toBe(box.main);
  expect(box.padding).toEqual(["32px", "32px"]);
});
