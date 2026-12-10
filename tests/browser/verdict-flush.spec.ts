import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

// Verdicts save on a debounce. Leaving the page inside that window must still
// save the last verdict (#145).

const row = (number: number, headRefName: string, baseRefName: string) => ({
  prKey: `example/demo/${number}`,
  owner: "example",
  repo: "demo",
  number,
  title: `PR ${number}`,
  url: "",
  updatedAt: "",
  author: "a",
  reviewed: true,
  pending: false,
  commitsSinceReview: 0,
  findings: 0,
  accepted: 0,
  omitted: 0,
  headRefName,
  baseRefName,
  headRepository: "example/demo",
});

const exits: { name: string; leave: (page: Page) => Promise<unknown> }[] = [
  // Returning to the inbox saves first, then leaves.
  { name: "H", leave: (page) => page.keyboard.press("h").then(() => page.waitForURL("/")) },
  {
    name: "the revUI home button",
    leave: (page) =>
      page
        .getByRole("button", { name: /^revUI/ })
        .click()
        .then(() => page.waitForURL("/")),
  },
  { name: "the → key", leave: (page) => page.keyboard.press("ArrowRight") },
  { name: "the ← key", leave: (page) => page.keyboard.press("ArrowLeft") },
  { name: "the stack link", leave: (page) => page.getByRole("link", { name: "Next PR in stack" }).click() },
  { name: "a reload", leave: (page) => page.reload() },
];

exits.forEach(({ name, leave }, i) => {
  test(`a verdict set just before leaving by ${name} is saved`, async ({ page, request }) => {
    // The reviewed PR sits in the middle of a three-PR stack so both arrows leave.
    const number = 900 + i * 3 + 1;
    const doc = { ...demo, runId: `flush-${number}`, pr: { ...demo.pr, number } };
    expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
    await page.route("**/api/inbox", (route) =>
      route.fulfill({
        json: {
          rows: [
            row(number - 1, `a${number}`, "main"),
            row(number, `b${number}`, `a${number}`),
            row(number + 1, `c${number}`, `b${number}`),
          ],
          stale: false,
          scopedRepos: 1,
        },
      }),
    );
    const review = `/?pr=example/demo/${number}`;
    await page.goto(review);
    await expect(page.getByText("2/3")).toBeVisible();
    await expect(page.getByRole("banner").getByText("0/1 decided", { exact: true })).toBeVisible();

    await page.keyboard.press("a");
    await leave(page);
    await page.waitForLoadState("load");

    await expect
      .poll(async () => (await (await request.get(`/api/findings?pr=example/demo/${number}`)).json()).verdicts)
      .toEqual({ F1: { decision: "accept" } });
    await page.goto(review);
    await expect(page.getByRole("banner").getByText("1/1 decided", { exact: true })).toBeVisible();
  });
});

test("opening a review writes nothing back", async ({ page, request }) => {
  const doc = { ...demo, runId: "flush-load", pr: { ...demo.pr, number: 930 } };
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  expect(
    (
      await request.post("/api/verdict", {
        data: { prKey: "example/demo/930", runId: "flush-load", verdicts: { F1: { decision: "omit" } } },
      })
    ).ok(),
  ).toBeTruthy();
  // Dev's StrictMode loads the review twice. Hold the second load back so it
  // lands after the first, as it can on a slow server.
  let loads = 0;
  await page.route("**/api/findings?*", async (route) => {
    if (++loads % 2 === 0) await new Promise((resolve) => setTimeout(resolve, 200));
    await route.continue();
  });
  const saves: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/verdict")) saves.push(r.postData() ?? "");
  });
  await page.goto("/?pr=example/demo/930");
  await expect(page.getByRole("banner").getByText("1/1 decided", { exact: true })).toBeVisible();
  await expect.poll(() => loads).toBe(2);
  await page.waitForTimeout(1000);
  expect(saves).toEqual([]);
});
