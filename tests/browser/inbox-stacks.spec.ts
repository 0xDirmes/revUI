import { test, expect } from "@playwright/test";

test("collapsed stacks retain status, expand without navigation, survive refresh and open dependent reviews", async ({
  page,
}) => {
  const row = (number, baseRefName = "main", over = {}) => ({
    prKey: `example/demo/${number}`,
    owner: "example",
    repo: "demo",
    number,
    title: `Title ${number}`,
    url: `https://github.com/example/demo/pull/${number}`,
    author: "reviewer",
    updatedAt: "2026-01-01",
    baseRefName,
    headRefName: `b${number}`,
    headRepository: "example/demo",
    reviewed: true,
    pending: false,
    commitsSinceReview: 0,
    findings: 2,
    accepted: 2,
    omitted: 0,
    ...over,
  });
  const rows = [row(1), row(2, "b1", { pending: true }), row(3, "b2"), row(4, "b1", { commitsSinceReview: 3 }), row(5)];
  await page.route("**/api/inbox", (route) => route.fulfill({ json: { rows, scopedRepos: 1, stale: false } }));
  await page.goto("/");
  await expect(page.getByRole("columnheader", { name: "Implement queue" })).toHaveCount(0);
  await expect(page.getByText("4 in stack · 2 need attention")).toBeVisible();
  await expect(page.getByRole("link", { name: "Title 2", exact: true })).toHaveCount(0);
  const root = page
    .locator("div.cursor-pointer")
    .filter({ has: page.getByRole("link", { name: "Title 1", exact: true }) });
  await expect(root).not.toHaveClass(/opacity/);
  await page.getByRole("button", { name: "Expand stack 1" }).press("Enter");
  await expect(page).toHaveURL("http://127.0.0.1:5198/");
  await expect(page.getByRole("link", { name: "Title 2", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Title 3", exact: true })).toBeVisible();
  const refreshed = page.waitForResponse("**/api/inbox");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await refreshed;
  await expect(page.getByRole("button", { name: "Collapse stack 1" })).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Collapse stack 1" }).click();
  await expect(page.getByRole("link", { name: "Title 2", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Expand stack 1" }).click();
  await page.getByRole("link", { name: "Title 2", exact: true }).click();
  await expect(page).toHaveURL(/pr=example%2Fdemo%2F2/);
});
