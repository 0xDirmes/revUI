import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

// gh is disabled in browser tests, so the draft/head check is routed.
// Each test gets a fresh synthetic PR so persisted Verdicts cannot leak between cases.
async function openSubmit(
  page,
  request,
  pending = null,
  { headChanged = false, button = "Submit review", dryRun = false, prDraft = false, ownPr = false } = {},
) {
  const doc = structuredClone(demo);
  doc.pr.number = 850 + test.info().line;
  doc.runId = `draft-review-${doc.pr.number}`;
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.route("**/api/pending-review*", (route) =>
    route.fulfill({ json: { pending, headChanged, prDraft, ownPr } }),
  );
  await page.goto(`/?pr=example/demo/${doc.pr.number}` + (dryRun ? "&dryRun=1" : ""));
  await page.getByRole("button", { name: /^Accept/ }).click();
  await page.getByRole("radio", { name: button === "Approve PR" ? /^Approve/ : /^Comment/ }).click();
  await page.getByRole("button", { name: button, exact: true }).click();
}

test("a draft review on GitHub is offered for merging", async ({ page, request }) => {
  await openSubmit(page, request, {
    comments: 2,
    url: "https://github.com/example/demo/pull/1#pullrequestreview-7",
    staleError: null,
  });
  await expect(
    page.getByText("with 2 comments. These comments will be added to it and submitted together."),
  ).toBeVisible();
  if (process.env.REVUI_DRAFT_SCREENSHOT)
    await page.screenshot({ path: process.env.REVUI_DRAFT_SCREENSHOT + "-merge.png" });
  let sent;
  await page.route("**/api/submit", (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ json: { event: "COMMENT", dryRun: false, posted: 1, url: null } });
  });
  await page.getByRole("button", { name: "Confirm 1 comment", exact: true }).click();
  await expect(page.getByText("Posted 1 comment.")).toBeVisible();
  expect(sent).toMatchObject({ event: "COMMENT", mergePending: true });
});

test("a draft on another commit is a warning and blocks posting", async ({ page, request }) => {
  await openSubmit(page, request, {
    comments: 1,
    url: "u",
    staleError:
      "Your draft review on GitHub is on an older commit (aaaaaaa) than this review (bbbbbbb). Submit or discard the draft on GitHub, then try again.",
  });
  await expect(page.getByText(/older commit \(aaaaaaa\)/)).toBeVisible();
  if (process.env.REVUI_DRAFT_SCREENSHOT)
    await page.screenshot({ path: process.env.REVUI_DRAFT_SCREENSHOT + "-stale.png" });
  await expect(page.getByRole("button", { name: "Confirm 1 comment", exact: true })).toBeDisabled();
});

test("a draft PR warns but still allows approving and commenting", async ({ page, request }) => {
  await openSubmit(page, request, null, { button: "Approve PR", prDraft: true });
  await expect(page.getByText("This PR is still a draft. GitHub may reject approving a draft.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm approval", exact: true })).toBeEnabled();
  await openSubmit(page, request, null, { prDraft: true });
  await expect(page.getByText("This PR is still a draft. The author may still be changing it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm 1 comment", exact: true })).toBeEnabled();
});

test("Approve is disabled with a reason on your own PR", async ({ page, request }) => {
  await openSubmit(page, request, null, { button: "Approve PR", ownPr: true });
  const reason = page.getByText("You can't approve your own PR. GitHub doesn't allow it.");
  await expect(reason).toBeVisible();
  if (process.env.REVUI_DRAFT_SCREENSHOT)
    await page.screenshot({ path: process.env.REVUI_DRAFT_SCREENSHOT + "-own-pr.png" });
  await expect(page.getByRole("button", { name: "Confirm approval", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  // The author is known now, so Approve stays off without reopening the dialog.
  await expect(page.getByRole("radio", { name: /^Approve/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Approve PR", exact: true })).toBeDisabled();
  await page.getByRole("radio", { name: /^Comment/ }).click();
  await expect(reason).toHaveCount(0);
  await page.getByRole("button", { name: "Submit review", exact: true }).click();
  await expect(page.getByRole("button", { name: "Confirm 1 comment", exact: true })).toBeEnabled();
});

test("a failed recheck clears the previous draft PR warning", async ({ page, request }) => {
  await openSubmit(page, request, null, { button: "Approve PR", prDraft: true });
  await expect(page.getByText("This PR is still a draft. GitHub may reject approving a draft.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.route("**/api/pending-review*", (route) =>
    route.fulfill({
      status: 502,
      json: { error: "Could not check for a draft review" },
    }),
  );
  await page.getByRole("button", { name: "Approve PR", exact: true }).click();
  await expect(page.getByRole("button", { name: "Confirm approval", exact: true })).toBeEnabled();
  await expect(page.getByText(/This PR is still a draft/)).toHaveCount(0);
});

test("no draft posts as before", async ({ page, request }) => {
  await openSubmit(page, request);
  await expect(page.getByRole("button", { name: "Confirm 1 comment", exact: true })).toBeEnabled();
  await expect(page.getByText(/draft review/)).toHaveCount(0);
});

test("new commits since the review warn but do not block approval", async ({ page, request }) => {
  await openSubmit(page, request, null, { headChanged: true, button: "Approve PR" });
  await expect(
    page.getByText("The PR has new commits since this review. The approval applies to the reviewed commit."),
  ).toBeVisible();
  if (process.env.REVUI_DRAFT_SCREENSHOT)
    await page.screenshot({ path: process.env.REVUI_DRAFT_SCREENSHOT + "-head-changed.png" });
  await expect(page.getByRole("button", { name: "Confirm approval", exact: true })).toBeEnabled();
  let sent;
  await page.route("**/api/submit", (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ json: { event: "APPROVE", dryRun: false, posted: 1, url: null } });
  });
  await page.getByRole("button", { name: "Confirm approval", exact: true }).click();
  await expect(page.getByText("Posted 1 comment.")).toBeVisible();
  expect(sent).toMatchObject({ event: "APPROVE", dryRun: false });
});

test("a changed PR head blocks comments and asks for a regenerated review", async ({ page, request }) => {
  await openSubmit(page, request, null, { headChanged: true });
  await expect(
    page.getByText("The PR has new commits since this review. Regenerate the review before submitting comments."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm 1 comment", exact: true })).toBeDisabled();
  if (process.env.REVUI_DRAFT_SCREENSHOT)
    await page.screenshot({ path: process.env.REVUI_DRAFT_SCREENSHOT + "-comments-stale.png" });
});

test("a changed PR head still allows a dry-run payload preview", async ({ page, request }) => {
  await openSubmit(page, request, null, { headChanged: true, button: "Dry-run submit", dryRun: true });
  await expect(page.getByRole("button", { name: "Confirm 1 comment", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Confirm 1 comment", exact: true }).click();
  await expect(page.getByText("Dry run — 1 comment logged to the server console.")).toBeVisible();
});

test("posting requires the Inline confirm and Cancel does not post", async ({ page, request }) => {
  const sent = [];
  await page.route("**/api/submit", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { event: "COMMENT", dryRun: false, posted: 1, url: null } });
  });
  await openSubmit(page, request);
  await expect(page.getByRole("button", { name: "Confirm 1 comment", exact: true })).toBeEnabled();
  await expect(page.getByText(/Posts now to/)).toBeVisible();
  expect(sent).toHaveLength(0);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: "Confirm 1 comment", exact: true })).toHaveCount(0);
  expect(sent).toHaveLength(0);
  await page.getByRole("button", { name: "Submit review", exact: true }).click();
  await expect(page.getByRole("button", { name: "Confirm 1 comment", exact: true })).toBeEnabled();
  expect(sent).toHaveLength(0);
  await page.getByRole("button", { name: "Confirm 1 comment", exact: true }).click();
  await expect(page.getByText("Posted 1 comment.")).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ event: "COMMENT", mergePending: false });
});

for (const dryRun of [false, true]) {
  test(`accepting a fresh finding defaults to Comment (dryRun=${dryRun})`, async ({ page, request }) => {
    // GIVEN: a fresh review without an explicit review type choice.
    const doc = structuredClone(demo);
    doc.pr.number = dryRun ? 11002 : 11001;
    doc.runId = `fresh-comment-${doc.pr.number}`;
    expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
    await page.goto(`/?pr=example/demo/${doc.pr.number}` + (dryRun ? "&dryRun=1" : ""));
    // WHEN: the first finding is accepted.
    await page.getByRole("button", { name: /^Accept/ }).click();
    // THEN: the default submission is a comment review.
    await expect(page.getByRole("radio", { name: /^Comment/ })).toHaveAttribute("aria-checked", "true");
    await expect(
      page.getByRole("button", { name: dryRun ? "Dry-run submit" : "Submit review", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: dryRun ? "Dry-run approve" : "Approve PR", exact: true }),
    ).toHaveCount(0);
  });
}

test("changing a verdict closes the Inline confirm", async ({ page, request }) => {
  // GIVEN: an accepted finding with its Inline confirm open.
  await openSubmit(page, request);
  await expect(page.getByRole("button", { name: "Confirm 1 comment", exact: true })).toBeEnabled();
  await page.locator("aside").getByRole("button").filter({ hasText: demo.findings[0].title }).click();
  // WHEN: the accepted finding is omitted with its shortcut.
  await page.keyboard.press("x");
  // THEN: confirmation closes instead of offering to post zero comments.
  await expect(page.getByRole("button", { name: /^Confirm/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Approve PR", exact: true })).toBeVisible();
});

test("Escape closes the Inline confirm", async ({ page, request }) => {
  // GIVEN: an Inline confirm ready to submit an accepted finding.
  await openSubmit(page, request);
  await expect(page.getByRole("button", { name: "Confirm 1 comment", exact: true })).toBeEnabled();
  // WHEN: Escape is pressed.
  await page.keyboard.press("Escape");
  // THEN: the original submit button replaces the Inline confirm.
  await expect(page.getByRole("button", { name: /^Confirm/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Submit review", exact: true })).toBeVisible();
});
