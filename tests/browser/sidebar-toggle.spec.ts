import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

// Three findings under their own PR number and run, so no other spec shares the store.
async function publish(request: APIRequestContext, number: number) {
  const doc = structuredClone(demo);
  doc.pr.number = number;
  doc.runId = `sidebar-toggle-${number}`;
  doc.findings = Array.from({ length: 3 }, (_, i) => ({
    ...structuredClone(demo.findings[0]),
    id: `F${i + 1}`,
    title: `Finding ${i + 1}`,
  }));
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  return doc;
}

async function open(page: Page, number: number) {
  await page.goto(`/?pr=example/demo/${number}`);
  await expect(page.getByRole("heading", { name: "Finding 1" })).toBeVisible();
}

const sidebar = (page: Page) => page.locator("aside").first();
const strip = (page: Page) => sidebar(page).getByRole("button", { name: /^\d+\. Finding/ });
const rowTitle = (page: Page, n: number) => sidebar(page).getByText(`Finding ${n}`, { exact: true });
const hide = (page: Page) => page.getByRole("button", { name: "Hide sidebar", exact: true });
const show = (page: Page) => page.getByRole("button", { name: "Show sidebar", exact: true });
const stored = (page: Page) => page.evaluate(() => localStorage.getItem("revui.sidebar"));

// The shortcut listener attaches after the first paint, so the first Cmd+B
// repeats until it lands. A press that lands toggles at once.
async function collapseByKey(page: Page) {
  await expect
    .poll(async () => {
      await page.keyboard.press("Meta+b");
      return show(page).count();
    })
    .toBe(1);
}

async function expectCollapsed(page: Page) {
  await expect(show(page)).toHaveAttribute("aria-pressed", "false");
  await expect(rowTitle(page, 1)).toBeHidden();
  await expect(page.getByRole("radiogroup", { name: "Review type" })).toBeHidden();
  await expect(strip(page)).toHaveCount(3);
  for (const button of await strip(page).all()) await expect(button).toBeVisible();
}

async function expectExpanded(page: Page) {
  await expect(hide(page)).toHaveAttribute("aria-pressed", "true");
  await expect(rowTitle(page, 1)).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Review type" })).toBeVisible();
  await expect(strip(page)).toHaveCount(0);
}

test("Cmd+B and the Top bar button collapse the sidebar to decision icons and expand it again", async ({
  page,
  request,
}) => {
  // GIVEN: a review with three findings and the expanded sidebar.
  await publish(request, 14101);
  await open(page, 14101);
  await expectExpanded(page);
  await expect(hide(page)).toHaveAttribute("title", "Hide sidebar (⌘B)");

  // WHEN: Cmd+B is pressed. THEN: only the strip of decision icons shows.
  await collapseByKey(page);
  await expectCollapsed(page);
  await expect(show(page)).toHaveAttribute("title", "Show sidebar (⌘B)");
  await expect(strip(page).first()).toHaveAttribute("title", "1. Finding 1");
  expect((await sidebar(page).boundingBox())?.width).toBe(48);

  // WHEN: Show sidebar is clicked. THEN: the rows and the submit controls return.
  await show(page).click();
  await expectExpanded(page);

  // WHEN: Hide sidebar is clicked, then Cmd+B. THEN: it collapses, then expands.
  await hide(page).click();
  await expectCollapsed(page);
  await page.keyboard.press("Meta+b");
  await expectExpanded(page);
});

test("the collapsed sidebar selects findings, follows J and shows new decisions", async ({ page, request }) => {
  // GIVEN: the collapsed sidebar on the first finding.
  await publish(request, 14102);
  await open(page, 14102);
  await hide(page).click();
  const second = strip(page).nth(1);
  const third = strip(page).nth(2);
  await expect(strip(page).first()).toHaveAttribute("aria-current", "true");

  // WHEN: the second finding's button is clicked. THEN: that finding opens and is marked.
  await second.click();
  await expect(page.getByRole("heading", { name: "Finding 2" })).toBeVisible();
  await expect(second).toHaveAttribute("aria-current", "true");
  await expect(strip(page).first()).not.toHaveAttribute("aria-current", "true");

  // WHEN: J is pressed. THEN: the mark moves to the third button.
  await page.keyboard.press("j");
  await expect(third).toHaveAttribute("aria-current", "true");
  await expect(second).not.toHaveAttribute("aria-current", "true");

  // WHEN: A accepts the third finding. THEN: its button shows the accept icon.
  await expect(third.getByTitle("pending", { exact: true })).toBeVisible();
  await page.keyboard.press("a");
  await expect(third.getByTitle("accept", { exact: true })).toBeVisible();
  await expect(third).toHaveAccessibleName("3. Finding 3: accept");
});

test("hovering a decision icon in the collapsed sidebar shows its index and title", async ({ page, request }) => {
  // GIVEN: the collapsed sidebar, with the third finding accepted.
  await publish(request, 14110);
  await open(page, 14110);
  await hide(page).click();
  await strip(page).nth(2).click();
  await page.keyboard.press("a");
  await expect(strip(page).nth(2).getByTitle("accept", { exact: true })).toBeVisible();

  for (const [i, button] of (await strip(page).all()).entries()) {
    // WHEN: the pointer rests on the icon in the middle of the button.
    const box = await button.locator("svg").boundingBox();
    if (!box) throw new Error(`no icon in strip button ${i + 1}`);
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(point.x, point.y);
    // THEN: the native tooltip is the button's index and title, not the icon's decision.
    const tooltip = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest("[title]")?.getAttribute("title"),
      point,
    );
    expect(tooltip).toBe(`${i + 1}. Finding ${i + 1}`);
  }
});

test("the collapsed sidebar holds across reloads and PRs, and expanding removes the stored key", async ({
  page,
  request,
}) => {
  // GIVEN: two reviews.
  await publish(request, 14103);
  await publish(request, 14104);
  await open(page, 14103);
  expect(await stored(page)).toBeNull();

  // WHEN: the sidebar collapses and the page reloads. THEN: it is still collapsed.
  await collapseByKey(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Finding 1" })).toBeVisible();
  await expectCollapsed(page);
  expect(await stored(page)).toBe("collapsed");

  // WHEN: another PR opens. THEN: it opens collapsed too.
  await open(page, 14104);
  await expectCollapsed(page);

  // WHEN: the sidebar expands and the page reloads. THEN: it stays expanded and the key is gone.
  await show(page).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Finding 1" })).toBeVisible();
  await expectExpanded(page);
  expect(await stored(page)).toBeNull();
});

test("Cmd+B toggles the sidebar while the comment editor keeps its focus and draft", async ({ page, request }) => {
  // GIVEN: the comment editor open with a draft typed into it.
  await publish(request, 14105);
  await open(page, 14105);
  const editor = page.getByRole("textbox", { name: "Edit suggested comment" });
  await expect
    .poll(async () => {
      await page.keyboard.press("e");
      return editor.count();
    })
    .toBe(1);
  await expect(editor).toBeFocused();
  await editor.fill("A draft");
  await editor.pressSequentially(" in progress");

  // WHEN: Cmd+B is pressed in the editor.
  await page.keyboard.press("Meta+b");

  // THEN: the sidebar collapses, and the editor keeps its focus and its text.
  await expectCollapsed(page);
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue("A draft in progress");

  // WHEN: Cmd+B is pressed again. THEN: it expands, and the draft is still there.
  await page.keyboard.press("Meta+b");
  await expectExpanded(page);
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue("A draft in progress");
});

test("the bottom button of the collapsed sidebar expands it with the chosen review type kept", async ({
  page,
  request,
}) => {
  // GIVEN: one accepted finding and Approve chosen as the review type.
  await publish(request, 14106);
  await open(page, 14106);
  await page.getByRole("button", { name: /^Accept/ }).click();
  await page.getByRole("radio", { name: /^Approve/ }).click();
  await expect(page.getByRole("radio", { name: /^Approve/ })).toHaveAttribute("aria-checked", "true");

  // WHEN: the sidebar collapses. THEN: the bottom button counts the one comment to post.
  await hide(page).click();
  const toSubmit = page.getByRole("button", { name: "Show sidebar to submit", exact: true });
  await expect(toSubmit).toHaveText("↑ 1");

  // WHEN: the bottom button is pressed. THEN: the sidebar expands with Approve still checked.
  await toSubmit.click();
  await expectExpanded(page);
  await expect(page.getByRole("radio", { name: /^Approve/ })).toHaveAttribute("aria-checked", "true");
  await expect(toSubmit).toHaveCount(0);
});

test("with nothing to post the bottom button shows a check", async ({ page, request }) => {
  await publish(request, 14107);
  await open(page, 14107);
  await hide(page).click();
  await expect(page.getByRole("button", { name: "Show sidebar to submit", exact: true })).toHaveText("✓");
});

test("an unreviewed PR collapses without the bottom button", async ({ page }) => {
  // GIVEN: a stored collapsed sidebar and a PR with no findings document.
  const doc = {
    version: "0.1",
    pr: { owner: "example", repo: "demo", number: 9, url: "https://github.com/example/demo/pull/9", title: "Retries" },
    generatedAt: "",
    findings: [],
  };
  await page.addInitScript(() => localStorage.setItem("revui.sidebar", "collapsed"));
  await page.route("**/api/findings?*", (route) =>
    route.fulfill({
      json: { prKey: "example/demo/9", doc, verdicts: {}, posted: null, commentPrefix: "", unreviewed: true },
    }),
  );
  // WHEN: it opens. THEN: the sidebar is collapsed and has nothing to submit.
  await page.goto("/?pr=example/demo/9");
  await expect(page.getByText("Not reviewed in revUI yet.", { exact: true })).toBeVisible();
  await expect(show(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Show sidebar to submit", exact: true })).toHaveCount(0);
});

test("the shortcut bar and the shortcut help list ⌘B", async ({ page, request }) => {
  await publish(request, 14108);
  await open(page, 14108);
  const hint = page.getByRole("main").locator("kbd", { hasText: "⌘B" });
  await expect(hint).toBeVisible();
  await expect(hint.locator("xpath=..")).toHaveText("⌘Bsidebar");
  const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect
    .poll(async () => {
      if (!(await help.isVisible())) await page.keyboard.press("?");
      return help.isVisible();
    })
    .toBe(true);
  await expect(help.getByText("show or hide sidebar", { exact: true })).toBeVisible();
  await expect(help.locator("kbd", { hasText: "⌘B" })).toBeVisible();
});

test("the inbox has no sidebar button and ignores Cmd+B", async ({ page }) => {
  // GIVEN: an inbox with one row.
  const row = {
    prKey: "example/demo/1",
    owner: "example",
    repo: "demo",
    number: 1,
    title: "Review 1",
    url: "https://github.com/example/demo/pull/1",
    author: "reviewer",
    updatedAt: "2026-01-01",
    baseRefName: "main",
    headRefName: "b1",
    headRepository: "example/demo",
    reviewed: true,
    pending: false,
    commitsSinceReview: 0,
    findings: 3,
    accepted: 1,
    omitted: 1,
  };
  await page.route("**/api/inbox", (route) => route.fulfill({ json: { rows: [row], scopedRepos: 1, stale: false } }));
  // WHEN: it opens and Cmd+B is pressed. THEN: there is no toggle and nothing is stored.
  await page.goto("/");
  await expect(page.getByRole("banner").getByRole("group", { name: "Theme" })).toBeVisible();
  await expect(page.getByText("Review 1")).toBeVisible();
  await expect(page.getByRole("button", { name: /sidebar/i })).toHaveCount(0);
  await page.keyboard.press("Meta+b");
  expect(await stored(page)).toBeNull();
});

test("Ctrl+B leaves the sidebar expanded", async ({ page, request }) => {
  // GIVEN: an expanded sidebar with the shortcut listener live.
  await publish(request, 14109);
  await open(page, 14109);
  await collapseByKey(page);
  await page.keyboard.press("Meta+b");
  await expectExpanded(page);

  // WHEN: Ctrl+B is pressed. THEN: nothing changes.
  await page.keyboard.press("Control+b");
  await expectExpanded(page);
  expect(await stored(page)).toBeNull();
});
