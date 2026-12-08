import { test, expect, type Page } from "@playwright/test";
import { startHeldApp, syntheticRun, type HeldApp } from "../../scripts/held-github.ts";

// The real app and API on a fresh server and store per test, with a GitHub whose
// reads the test holds and releases (scripts/held-github.ts). The inbox's refresh
// interval is shortened, so waiting it out makes the next inbox read start a refresh.
test.use({ baseURL: "http://127.0.0.1:5199" });

const HEAD = "b".repeat(40);
const FINDING = "The retry loop makes one extra attempt"; // the synthetic run's one finding
const ALPHA = { prKey: "example/alpha/1", title: "Alpha retry limits" };
const BETA = { prKey: "example/beta/2", title: "Beta retry limits" };

let app: HeldApp;
test.beforeEach(async () => {
  app = await startHeldApp({ port: 5199 });
  for (const pr of [ALPHA, BETA]) await app.publish(await syntheticRun(pr.prKey, pr.title, HEAD));
  app.gh.list("example/alpha", [{ number: 1, title: ALPHA.title, headSha: HEAD }]);
  app.gh.list("example/beta", [{ number: 2, title: BETA.title, headSha: HEAD }]);
});
test.afterEach(() => app.stop());

const link = (page: Page, title: string) => page.getByRole("link", { name: title, exact: true });
const review = (page: Page) => page.getByText(FINDING).first();
const home = (page: Page) => page.getByRole("button", { name: /^revUI/ });
const makeRefreshDue = () => new Promise((resolve) => setTimeout(resolve, app.ttlMs));
// The inbox reads again when its tab regains focus.
const refocus = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
const caughtUp = (page: Page) => page.getByText("All caught up");

test("a known PR reopens from the inbox while its repository's refresh is held", async ({ page, context }) => {
  // Enough rows that their line counts and state icons, which never answer, would
  // take every connection to the server if each row read its own.
  const more = Array.from({ length: 8 }, (_, i) => ({ number: 10 + i, title: `Alpha PR ${10 + i}`, headSha: HEAD }));
  for (const pr of more) await app.publish(await syntheticRun(`example/alpha/${pr.number}`, pr.title, HEAD));
  app.gh.list("example/alpha", [{ number: 1, title: ALPHA.title, headSha: HEAD }, ...more]);
  app.gh.hold("pr ");
  await page.goto("/");
  await link(page, ALPHA.title).click();
  await expect(review(page)).toBeVisible();

  app.gh.hold("");
  await makeRefreshDue();
  await home(page).click();
  await expect.poll(() => app.gh.waiting("list example/alpha")).toBe(1);
  await link(page, ALPHA.title).click();
  await expect(review(page)).toBeVisible();
  expect(app.gh.waiting("list example/alpha")).toBe(1);

  await page.goto("/");
  await page.reload();
  await link(page, ALPHA.title).click();
  await expect(review(page)).toBeVisible();

  const tab = await context.newPage();
  await tab.goto("/");
  await link(tab, BETA.title).click();
  await expect(review(tab)).toBeVisible();
  await expect(tab.getByRole("banner")).toContainText("example/beta");
  expect(app.gh.waiting("list example/alpha")).toBe(1);
});

test("a first visit shows each repository as it answers, and a held one arrives by itself", async ({ page }) => {
  app.gh.hold("list example/alpha", "list example/beta");
  await page.goto("/");
  const checking = page.getByRole("status").filter({ hasText: "Checking GitHub" });
  await expect(checking).toContainText("example/alpha: never loaded");
  await expect(checking).toContainText("example/beta: never loaded");
  await expect(caughtUp(page)).toHaveCount(0);

  app.gh.release("list example/alpha");
  await expect(link(page, ALPHA.title)).toBeVisible();
  await expect(checking).toContainText("Checking GitHub for example/beta…");
  await expect(checking).toContainText("example/beta: never loaded");

  await link(page, ALPHA.title).click();
  await expect(review(page)).toBeVisible();
  await home(page).click();
  await expect(link(page, ALPHA.title)).toBeVisible();
  await expect(checking).toContainText("example/beta: never loaded");

  app.gh.release("list example/beta");
  await expect(link(page, BETA.title)).toBeVisible();
  await expect(page.getByText("Checking GitHub")).toHaveCount(0);
  await expect(link(page, ALPHA.title)).toBeVisible();
});

test("an unavailable repository is named until it recovers, and keeps its rows when it fails again", async ({
  page,
}) => {
  const unavailable = page.getByRole("status").filter({ hasText: "GitHub couldn't list" });
  // A successful empty listing beside one that never loaded: nothing to show, but not caught up.
  app.gh.list("example/alpha", []);
  app.gh.fail("example/beta", "HTTP 502: Bad Gateway");
  await page.goto("/");
  await expect(unavailable).toContainText("example/beta: never loaded (HTTP 502: Bad Gateway)");
  await expect(page.getByText("No open PRs to show until GitHub lists every repository.")).toBeVisible();
  await expect(caughtUp(page)).toHaveCount(0);

  app.gh.list("example/alpha", [{ number: 1, title: ALPHA.title, headSha: HEAD }]);
  await makeRefreshDue();
  await refocus(page);
  await expect(link(page, ALPHA.title)).toBeVisible();
  await expect(unavailable).toContainText("example/beta: never loaded (HTTP 502: Bad Gateway)");

  app.gh.list("example/beta", [{ number: 2, title: BETA.title, headSha: HEAD }]);
  await makeRefreshDue();
  await refocus(page);
  await expect(link(page, BETA.title)).toBeVisible();
  await expect(unavailable).toHaveCount(0);

  // Alpha now lists nothing while beta fails again: alpha's row goes, beta's stays.
  app.gh.list("example/alpha", []);
  app.gh.fail("example/beta", "HTTP 502: Bad Gateway");
  await makeRefreshDue();
  await refocus(page);
  await expect(link(page, ALPHA.title)).toHaveCount(0);
  await expect(unavailable).toContainText("example/beta: PRs as of less than a minute ago (HTTP 502: Bad Gateway)");
  await expect(caughtUp(page)).toHaveCount(0);
  await link(page, BETA.title).click();
  await expect(review(page)).toBeVisible();
});

test("a decision made just before returning shows at once and survives each refresh", async ({ page }) => {
  app.gh.list("example/beta", []);
  await page.goto("/");
  await link(page, ALPHA.title).click();
  await expect(page.getByRole("banner").getByText("0/1 decided", { exact: true })).toBeVisible();

  app.gh.hold("");
  await makeRefreshDue();
  // A save that takes a moment: the return waits for it rather than racing it.
  await page.route("**/api/verdict", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue();
  });
  await page.keyboard.press("a");
  await home(page).click();
  const row = page.locator("div.cursor-pointer").first();
  await expect(row.getByRole("link", { name: ALPHA.title, exact: true })).toBeVisible();
  // At once: the held listing can't be what brings the decision in.
  await expect(row.getByText("All decided", { exact: true })).toBeVisible({ timeout: 1_000 });
  await expect(row.getByText("1 accepted · 0 omitted", { exact: true })).toBeVisible();
  await expect(page.getByRole("banner")).toContainText("1 open · 1 done");
  await expect.poll(() => app.gh.waiting("list example/alpha")).toBe(1);

  // The unchanged listing lands.
  app.gh.release("list");
  await expect(page.getByText("Checking GitHub")).toHaveCount(0);
  await expect(row.getByText("All decided", { exact: true })).toBeVisible();
  await expect(row.getByText("1 accepted · 0 omitted", { exact: true })).toBeVisible();

  // The PR closes. The review stays on screen when a refresh drops it from the inbox.
  app.gh.list("example/alpha", []);
  app.gh.hold("list");
  await makeRefreshDue();
  await link(page, ALPHA.title).click();
  await expect(page.getByRole("banner").getByText("1/1 decided", { exact: true })).toBeVisible();
  await expect.poll(() => app.gh.waiting("list example/alpha")).toBe(1);
  const dropped = page.waitForResponse(
    async (r) => r.url().includes("/api/inbox") && !(await r.text()).includes(ALPHA.prKey),
  );
  app.gh.release("list");
  await dropped;
  await expect(review(page)).toBeVisible();
  await expect(page.getByRole("banner").getByText("1/1 decided", { exact: true })).toBeVisible();

  await home(page).click();
  await expect(caughtUp(page)).toBeVisible();
  await expect(link(page, ALPHA.title)).toHaveCount(0);
});
