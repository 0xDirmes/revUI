import { test, expect } from "@playwright/test";

test("the inbox shows the Top bar, bordered rows, Kind icons and decisions fractions", async ({ page }) => {
  const rows = [1, 2].map((number) => ({
    prKey: `example/demo/${number}`,
    owner: "example",
    repo: "demo",
    number,
    title: `Review ${number}`,
    url: `https://github.com/example/demo/pull/${number}`,
    author: "reviewer",
    updatedAt: "2026-01-01",
    baseRefName: "main",
    headRefName: `b${number}`,
    headRepository: "example/demo",
    reviewed: true,
    pending: false,
    commitsSinceReview: 0,
    findings: 20,
    accepted: 16,
    omitted: 1,
  }));
  await page.route("**/api/inbox", (route) => route.fulfill({ json: { rows, scopedRepos: 1, stale: false } }));
  await page.route("**/api/pr-change-stats?*", (route) =>
    route.fulfill({
      json: {
        counts: {
          implementation: { additions: 10, deletions: 2, files: 1 },
          tests: { additions: 20, deletions: 3, files: 2 },
          other: { additions: 4, deletions: 1, files: 1 },
        },
        partial: false,
        state: "open",
      },
    }),
  );
  await page.goto("/");
  const topBar = page.getByRole("banner");
  await expect(topBar).toContainText("revUI");
  await expect(topBar).toContainText("Inbox");
  await expect(topBar).toContainText("2 open");
  const list = page.locator("div.overflow-hidden.rounded-md.border").filter({ hasText: "Decisions" });
  await expect(list).toHaveCSS("border-top-width", "1px");
  const listRows = list.locator("div.cursor-pointer");
  await expect(listRows).toHaveCount(2);
  for (const row of rows) {
    const link = page.getByRole("link", { name: row.title, exact: true });
    await expect(link).toHaveAttribute("href", `?pr=${encodeURIComponent(row.prKey)}`);
    const item = listRows.filter({ has: link });
    for (const title of ["Implementation: 1 files", "Tests: 2 files", "Docs, config and other: 1 files"]) {
      await expect(item.getByTitle(title, { exact: true }).locator("svg")).toBeVisible();
    }
    const fraction = item.getByText("16/20", { exact: true });
    await expect(fraction).toBeVisible();
    await expect(fraction).toHaveCSS("font-size", "11px");
    await expect(fraction.locator("..").locator("svg")).toHaveAttribute("width", "40");
    await expect(item).toContainText("3 pending");
  }
  await page.getByRole("link", { name: "Review 1", exact: true }).click();
  await expect(page).toHaveURL(/\?pr=example%2Fdemo%2F1$/);
});

test("sort headers keep their labels in place when sorting turns on, flips and turns off", async ({ page }) => {
  const rows = [1, 2].map((number) => ({
    prKey: `example/demo/${number}`,
    owner: "example",
    repo: "demo",
    number,
    title: `Review ${number}`,
    url: "",
    author: "reviewer",
    updatedAt: "2026-01-01",
    createdAt: "2026-01-01",
    additions: number,
    deletions: 0,
    reviewed: true,
    pending: false,
    commitsSinceReview: 0,
    findings: number,
    accepted: 0,
    omitted: 0,
  }));
  await page.route("**/api/inbox", (route) => route.fulfill({ json: { rows, scopedRepos: 1, stale: false } }));
  await page.goto("/");
  for (const name of ["PR number", "lines", "findings", "opened", "updated"]) {
    const header = page.getByRole("button", { name: `Sort by ${name}` });
    const box = async () =>
      await header.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el.lastChild!);
        const r = range.getBoundingClientRect();
        return [r.left, r.right];
      });
    const before = await box();
    for (const pressed of ["true", "true", "false"]) {
      await header.click();
      await expect(header).toHaveAttribute("aria-pressed", pressed);
      expect(await box()).toEqual(before);
    }
  }
});

test("the list header counts the rows the filters leave visible", async ({ page }) => {
  const rows = [1, 2, 3].map((number) => ({
    prKey: `example/demo/${number}`,
    owner: "example",
    repo: "demo",
    number,
    title: number === 3 ? "Docs" : `Review ${number}`,
    url: "",
    author: number === 3 ? "writer" : "reviewer",
    updatedAt: "2026-01-01",
    createdAt: "2026-01-01",
    additions: 0,
    deletions: 0,
    reviewed: false,
    pending: false,
    commitsSinceReview: 0,
    findings: 0,
    accepted: 0,
    omitted: 0,
  }));
  await page.route("**/api/inbox", (route) => route.fulfill({ json: { rows, scopedRepos: 1, stale: false } }));
  await page.goto("/");
  const header = page
    .locator("div.overflow-hidden.rounded-md.border")
    .filter({ hasText: "Decisions" })
    .locator("> div")
    .first();
  await expect(header).toContainText("3 open");
  await page.getByRole("searchbox", { name: "Search PRs" }).fill("@reviewer");
  await expect(header).toContainText("2 of 3 open");
  await page.getByRole("searchbox", { name: "Search PRs" }).fill("");
  await expect(header).toContainText("3 open");
  await expect(header).not.toContainText("of 3");
  await expect(page.locator("html")).toHaveCSS("scrollbar-gutter", "stable");
});
