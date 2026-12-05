import { test, expect, type Page } from "@playwright/test";

// The date assertions below expect en-US labels for UTC dates, whatever the machine's settings.
test.use({ locale: "en-US", timezoneId: "UTC" });

const row = (number: number, title: string, updatedAt: string, over = {}) => ({
  prKey: `example/demo/${number}`,
  owner: "example",
  repo: "demo",
  number,
  title,
  url: `https://github.com/example/demo/pull/${number}`,
  author: "reviewer",
  updatedAt,
  createdAt: "2026-11-01",
  additions: 120,
  deletions: 30,
  baseRefName: "main",
  headRefName: `b${number}`,
  headRepository: "example/demo",
  reviewed: true,
  pending: false,
  commitsSinceReview: 0,
  findings: 0,
  accepted: 0,
  omitted: 0,
  ...over,
});

const rows = [
  row(11, "Unread run", "2026-12-04", { pending: true, findings: 5 }),
  row(20, "Unread run, all decided", "2026-12-05", { pending: true, findings: 2, accepted: 1, omitted: 1 }),
  row(12, "Partly decided run", "2026-12-03", { findings: 6, accepted: 2, omitted: 1 }),
  row(19, "Stacked run", "2026-11-20", { baseRefName: "b12", findings: 2, accepted: 1 }),
  row(13, "Stale run with one commit", "2026-12-02", { findings: 4, accepted: 1, commitsSinceReview: 1 }),
  row(14, "Stale run, all decided", "2026-12-01", { findings: 3, accepted: 2, omitted: 1, commitsSinceReview: 4 }),
  row(15, "All omitted run", "2026-11-30", { findings: 3, omitted: 3 }),
  row(16, "Mixed completion run", "2026-11-29", { findings: 7, accepted: 4, omitted: 3 }),
  row(17, "Clean run", "2026-11-28"),
  row(18, "Unreviewed PR", "2026-11-27", { reviewed: false }),
];

async function openInbox(page: Page) {
  await page.route("**/api/inbox", (route) => route.fulfill({ json: { rows, scopedRepos: 1, stale: false } }));
  await page.route("**/api/pr-change-stats?*", (route) =>
    route.fulfill({
      json: {
        counts: {
          implementation: { additions: 96, deletions: 21, files: 3 },
          tests: { additions: 18, deletions: 4, files: 2 },
          other: { additions: 6, deletions: 5, files: 1 },
        },
        partial: false,
        state: "open",
      },
    }),
  );
  await page.goto("/");
  const list = page.locator("div.overflow-hidden.rounded-md.border").filter({ hasText: "Decisions" });
  const listRows = list.locator("div.cursor-pointer");
  const item = (title: string) => listRows.filter({ has: page.getByRole("link", { name: title, exact: true }) });
  const titles = () => listRows.evaluateAll((els) => els.map((el) => el.querySelector("a")?.textContent));
  return { list, item, titles };
}

test("Updated and Decisions are the only columns beside the PR details", async ({ page }) => {
  const { list, item } = await openInbox(page);
  const header = list.locator("> div").first();
  await expect(header.getByRole("button", { name: "Sort by updated" })).toBeVisible();
  await expect(header.getByText("Decisions", { exact: true })).toBeVisible();
  for (const name of ["lines", "findings", "opened"])
    await expect(page.getByRole("button", { name: `Sort by ${name}` })).toHaveCount(0);
  for (const gone of ["Lines", "Findings", "Opened"]) await expect(header).not.toContainText(gone);
  // The standalone +/− total and the Opened date are gone; the categorized counts stay inline.
  const unread = item("Unread run");
  await expect(unread).not.toContainText("+120");
  await expect(unread).not.toContainText("Nov 1");
  await expect(unread).toContainText("Dec 4");
  for (const title of ["Implementation: 3 files", "Tests: 2 files", "Docs, config and other: 1 files"])
    await expect(unread.getByTitle(title, { exact: true }).locator("svg")).toBeVisible();
  await expect(unread.getByTitle("Implementation: 3 files", { exact: true })).toContainText("+96");
});

test("every run state shows its decision label and counts", async ({ page }) => {
  const { item, titles } = await openInbox(page);
  await page.getByRole("button", { name: "Expand stack 12" }).click();
  const expected: [string, string[]][] = [
    ["Unread run", ["Unread"]],
    ["Unread run, all decided", ["All decided", "1 accepted · 1 omitted"]],
    ["Partly decided run", ["3 pending"]],
    ["Stacked run", ["1 pending"]],
    ["Stale run with one commit", ["1 new commit", "Since this run · 3 pending"]],
    ["Stale run, all decided", ["4 new commits", "Since this run · 0 pending"]],
    ["All omitted run", ["All decided", "0 accepted · 3 omitted"]],
    ["Mixed completion run", ["All decided", "4 accepted · 3 omitted"]],
    ["Clean run", ["No findings"]],
    ["Unreviewed PR", ["not reviewed"]],
  ];
  for (const [title, lines] of expected)
    for (const line of lines) await expect(item(title).getByText(line, { exact: true })).toBeVisible();

  // A fully decided stale run still calls attention to its new commits, first.
  await expect(item("Stale run, all decided")).not.toContainText("All decided");
  expect((await titles()).slice(0, 2)).toEqual(["Stale run with one commit", "Stale run, all decided"]);
  const stale = item("Stale run, all decided").getByText("4 new commits", { exact: true });
  await expect(stale).toHaveCSS("color", "rgb(210, 153, 34)");
  await expect(item("Mixed completion run").getByText("All decided", { exact: true })).toHaveCSS(
    "color",
    "rgb(34, 197, 94)",
  );

  // Both stale lines start where the completed treatment's lines start.
  const left = async (title: string, text: string) =>
    (await item(title).getByText(text, { exact: true }).boundingBox())!.x;
  const column = await left("Mixed completion run", "All decided");
  expect(await left("Mixed completion run", "4 accepted · 3 omitted")).toBe(column);
  expect(await left("Stale run, all decided", "4 new commits")).toBe(column);
  expect(await left("Stale run, all decided", "Since this run · 0 pending")).toBe(column);

  // The label describes state; clicking it opens the PR like the rest of the row.
  await item("Partly decided run").getByText("3 pending", { exact: true }).click();
  await expect(page).toHaveURL(/\?pr=example%2Fdemo%2F12$/);
});

test("sorting by Updated keeps stacks together and returns to needs-action order", async ({ page }) => {
  const { titles } = await openInbox(page);
  const updated = page.getByRole("button", { name: "Sort by updated" });
  await updated.click();
  await expect(updated).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Expand stack 12" }).click();
  expect(await titles()).toEqual([
    "Unread run, all decided",
    "Unread run",
    "Partly decided run",
    "Stacked run",
    "Stale run with one commit",
    "Stale run, all decided",
    "All omitted run",
    "Mixed completion run",
    "Clean run",
    "Unreviewed PR",
  ]);
  await updated.click();
  expect((await titles()).at(0)).toBe("Unreviewed PR");
  await updated.click();
  await expect(updated).toHaveAttribute("aria-pressed", "false");
  expect((await titles()).at(0)).toBe("Stale run with one commit");
});
