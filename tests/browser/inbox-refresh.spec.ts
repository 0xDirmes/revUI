import { test, expect } from "@playwright/test";

const row = (repo: string, number: number) => ({
  prKey: `example/${repo}/${number}`,
  owner: "example",
  repo,
  number,
  title: `${repo} PR ${number}`,
  url: `https://github.com/example/${repo}/pull/${number}`,
  author: "reviewer",
  updatedAt: "2026-12-01",
  createdAt: "2026-12-01",
  additions: 1,
  deletions: 1,
  headSha: "a".repeat(40),
  baseRefName: "main",
  headRefName: `${repo}-${number}`,
  headRepository: `example/${repo}`,
  requested: false,
  reviewed: true,
  pending: false,
  commitsSinceReview: 0,
  findings: 2,
  accepted: 0,
  omitted: 0,
});
type State = "checking" | "available" | "unavailable";
const status = (repo: string, state: State, checkedAt: string | null = null, error?: string) => ({
  repo: `example/${repo}`,
  state,
  checkedAt,
  ...(error ? { error } : {}),
});

test("the inbox shows each repository as GitHub lists it, and says which it couldn't list", async ({ page }) => {
  const checkedAt = new Date(Date.now() - 3 * 60_000).toISOString();
  // Answers by the version the page asks to follow: each answer is one completion.
  const answers = [
    { rows: [], repos: [status("fast", "checking"), status("slow", "checking")] },
    { rows: [row("fast", 1)], repos: [status("fast", "available", checkedAt), status("slow", "checking")] },
    {
      rows: [row("fast", 1)],
      repos: [status("fast", "available", checkedAt), status("slow", "unavailable", null, "HTTP 502: Bad Gateway")],
    },
  ];
  const asked: string[] = [];
  const release: Array<() => void> = [];
  await page.route("**/api/inbox**", async (route) => {
    const since = new URL(route.request().url()).searchParams.get("since");
    asked.push(since ?? "none");
    const version = since === null ? 0 : Number(since) + 1;
    if (version > 0) await new Promise<void>((resolve) => release.push(resolve));
    const answer = answers[Math.min(version, answers.length - 1)];
    await route.fulfill({ json: { ...answer, version, stale: version === 2, scopedRepos: 2 } });
  });
  await page.route("**/api/pr-change-stats?*", (route) => route.fulfill({ status: 500, json: {} }));
  await page.goto("/");

  await expect(page.getByText("Checking GitHub for example/fast, example/slow…")).toBeVisible();
  await expect(page.getByText("example/slow: never loaded")).toBeVisible();
  await expect(page.getByText("All caught up")).toHaveCount(0);

  await expect.poll(() => release.length).toBe(1);
  release.shift()!();
  await expect(page.getByRole("link", { name: "fast PR 1", exact: true })).toBeVisible();
  await expect(page.getByRole("status").getByText("Checking GitHub for example/slow…")).toBeVisible();
  await expect(page.getByRole("status").getByText("example/slow: never loaded")).toBeVisible();

  await expect.poll(() => release.length).toBe(1);
  release.shift()!();
  const banner = page.getByRole("status").filter({ hasText: "GitHub couldn't list" });
  await expect(banner).toContainText("example/slow: never loaded (HTTP 502: Bad Gateway)");
  await expect(page.getByText("Checking GitHub")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "fast PR 1", exact: true })).toBeVisible();
  expect(asked).toEqual(["none", "0", "1"]);
});
