import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo-story.findings.json", import.meta.url), "utf8"));

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function swipe(page: Page, fromX: number, toX: number, end: "touchEnd" | "touchCancel" = "touchEnd") {
  // Start on the title: code blocks and buttons keep their own touches.
  const box = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const point = (x: number) => [{ x, y }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(fromX) });
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: point(fromX + ((toX - fromX) * i) / 8),
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: end, touchPoints: [] });
}

test("on a phone, swiping right accepts a finding and swiping left omits the next", async ({ page, request }) => {
  const doc = structuredClone(demo);
  doc.pr.number = 860;
  doc.runId = "swipe";
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/860");
  await page.getByRole("button", { name: "Show sidebar" }).click();
  await page.getByRole("button", { name: new RegExp(doc.findings[0].title.slice(0, 20)) }).click();
  await expect(page.getByRole("heading", { level: 1, name: doc.findings[0].title })).toBeVisible();
  await swipe(page, 100, 300);
  await expect(page.getByRole("heading", { level: 1, name: doc.findings[1].title })).toBeVisible();
  await swipe(page, 300, 100);
  await expect(page.getByRole("heading", { level: 1, name: doc.findings[2].title })).toBeVisible();
  await expect
    .poll(
      async () => (await (await request.get("/api/findings?pr=example/demo/860")).json()).verdicts[doc.findings[1].id],
    )
    .toMatchObject({ decision: "omit" });
  const saved = await (await request.get("/api/findings?pr=example/demo/860")).json();
  expect(saved.verdicts[doc.findings[0].id]).toMatchObject({ decision: "accept" });
  // Deciding the last finding opens the page to post the review.
  await swipe(page, 100, 300);
  await expect(page.getByRole("heading", { level: 1, name: "Finish review" })).toBeVisible();
  // It lists the comments that will post: the accepted ones, not the omitted one.
  await expect(page.getByRole("button", { name: doc.findings[0].title })).toBeVisible();
  await expect(page.getByRole("button", { name: doc.findings[1].title })).toHaveCount(0);
});

test("a short or vertical drag decides nothing", async ({ page, request }) => {
  const doc = structuredClone(demo);
  doc.pr.number = 861;
  doc.runId = "swipe-short";
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/861");
  await page.getByRole("button", { name: "Show sidebar" }).click();
  await page.getByRole("button", { name: new RegExp(doc.findings[0].title.slice(0, 20)) }).click();
  await swipe(page, 150, 200);
  await expect(page.getByRole("heading", { level: 1, name: doc.findings[0].title })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Omitted/ })).toHaveCount(0);
});

test("cancelling a swipe restores the card without deciding it", async ({ page, request }) => {
  const doc = structuredClone(demo);
  doc.pr.number = 862;
  doc.runId = "swipe-cancel";
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/862");
  await page.getByRole("button", { name: "Show sidebar" }).click();
  await page.getByRole("button", { name: new RegExp(doc.findings[0].title.slice(0, 20)) }).click();
  const title = page.getByRole("heading", { name: doc.findings[0].title });
  const before = await title.boundingBox();
  await swipe(page, 100, 300, "touchCancel");
  await expect(title).toBeVisible();
  await expect.poll(() => title.boundingBox()).toEqual(before);
  await expect(page.getByRole("button", { name: "undo" })).toHaveCount(0);
});
