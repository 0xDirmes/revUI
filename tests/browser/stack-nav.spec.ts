import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

const row = (number, headRefName, baseRefName) => ({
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

test("stacked PR shows previous/next links", async ({ page, request }) => {
  expect((await request.post("/api/run", { data: demo })).ok()).toBeTruthy();
  await page.route("**/api/inbox", (route) =>
    route.fulfill({ json: { rows: [row(1, "a", "main"), row(2, "b", "a")], stale: false, scopedRepos: 1 } }),
  );
  await page.goto("/?pr=example/demo/1");
  await expect(page.getByText("1/2")).toBeVisible();
  await expect(page.getByRole("link", { name: "Next PR in stack" })).toHaveAttribute("href", "/?pr=example/demo/2");
  await expect(page.getByRole("link", { name: "Previous PR in stack" })).toHaveCount(0);
});

test("unstacked PR shows no stack nav", async ({ page, request }) => {
  expect((await request.post("/api/run", { data: demo })).ok()).toBeTruthy();
  await page.route("**/api/inbox", (route) =>
    route.fulfill({ json: { rows: [row(1, "a", "main")], stale: false, scopedRepos: 1 } }),
  );
  await page.goto("/?pr=example/demo/1");
  await expect(page.getByRole("button", { name: /^Accept/ })).toBeVisible();
  await expect(page.getByLabel(/PR in stack/)).toHaveCount(0);
});

test("arrow keys open the previous and next PR in the stack, and stop at its ends", async ({ page, request }) => {
  const second = { ...demo, pr: { ...demo.pr, number: 2, url: "https://github.com/example/demo/pull/2" } };
  for (const data of [demo, second]) expect((await request.post("/api/run", { data })).ok()).toBeTruthy();
  await page.route("**/api/inbox", (route) =>
    route.fulfill({ json: { rows: [row(1, "a", "main"), row(2, "b", "a")], stale: false, scopedRepos: 1 } }),
  );
  await page.goto("/?pr=example/demo/1");
  await expect(page.getByText("1/2")).toBeVisible();
  // WHEN: Left is pressed on the first PR, nothing happens.
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(/\?pr=example\/demo\/1$/);
  // WHEN: Right is pressed, the next PR opens, as a click on → would.
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\?pr=example\/demo\/2$/);
  await expect(page.getByText("2/2")).toBeVisible();
  // WHEN: Right is pressed on the last PR, nothing happens.
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("2/2")).toBeVisible();
  await expect(page).toHaveURL(/\?pr=example\/demo\/2$/);
  // WHEN: Left is pressed, the previous PR opens.
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(/\?pr=example\/demo\/1$/);
  await expect(page.getByText("1/2")).toBeVisible();
});

test("arrow keys yield to typing", async ({ page, request }) => {
  expect((await request.post("/api/run", { data: demo })).ok()).toBeTruthy();
  await page.route("**/api/inbox", (route) =>
    route.fulfill({ json: { rows: [row(1, "a", "main"), row(2, "b", "a")], stale: false, scopedRepos: 1 } }),
  );
  await page.goto("/?pr=example/demo/1");
  await expect(page.getByText("1/2")).toBeVisible();
  await page.keyboard.press("j");
  await page.getByRole("button", { name: /^Edit/ }).click();
  const editor = page.getByRole("textbox", { name: "Edit suggested comment" });
  await editor.fill("ab");
  await editor.press("ArrowLeft");
  await editor.press("ArrowRight");
  // An open edit box also holds the keys when focus leaves its text field.
  await page.getByRole("tab", { name: "Preview", exact: true }).press("ArrowRight");
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\?pr=example\/demo\/1$/);
  await expect(page.getByText("1/2")).toBeVisible();
});

test("arrow keys do nothing on an unstacked PR", async ({ page, request }) => {
  expect((await request.post("/api/run", { data: demo })).ok()).toBeTruthy();
  let inboxRead = false;
  await page.route("**/api/inbox", (route) => {
    inboxRead = true;
    return route.fulfill({ json: { rows: [row(1, "a", "main")], stale: false, scopedRepos: 1 } });
  });
  await page.goto("/?pr=example/demo/1");
  await expect(page.getByRole("button", { name: /^Accept/ })).toBeVisible();
  await expect.poll(() => inboxRead).toBe(true);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\?pr=example\/demo\/1$/);
});

test("the shortcut help lists the arrows and holds them while it is open", async ({ page, request }) => {
  expect((await request.post("/api/run", { data: demo })).ok()).toBeTruthy();
  await page.route("**/api/inbox", (route) =>
    route.fulfill({ json: { rows: [row(1, "a", "main"), row(2, "b", "a")], stale: false, scopedRepos: 1 } }),
  );
  await page.goto("/?pr=example/demo/1");
  await expect(page.getByText("1/2")).toBeVisible();
  await page.keyboard.press("?");
  const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(help.getByText("next PR")).toBeVisible();
  await expect(help.getByText("prev PR")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\?pr=example\/demo\/1$/);
  await expect(help).toBeVisible();
});
