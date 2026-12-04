import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

test("omitting a finding changes its card and undo restores it", async ({ page, request }) => {
  // GIVEN: a fresh synthetic finding.
  const doc = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));
  doc.pr.number = 14012;
  doc.runId = "omitted-state";
  doc.findings = [doc.findings[0]];
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/14012");
  await expect(page.getByRole("heading", { name: doc.findings[0].title })).toBeVisible();
  // WHEN: the finding is omitted.
  await page.keyboard.press("x");
  // THEN: its card looks omitted, the list title does not change, and undo restores the header.
  await expect(page.getByText("Won't be posted", { exact: true })).toBeVisible();
  const title = page.locator("aside").getByText(doc.findings[0].title, { exact: true });
  await expect(title).not.toHaveClass(/line-through|text-fg-muted/);
  await expect(page.getByRole("button", { name: /^Omitted/ })).toBeVisible();
  await page.getByRole("button", { name: "undo", exact: true }).click();
  await expect(page.getByText("Won't be posted", { exact: true })).toHaveCount(0);
  await expect(page.getByText("on", { exact: true })).toBeVisible();
  await expect(page.getByText("you", { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByText("retry.ts:2", { exact: true })).toBeVisible();
});

test("omitting advances to the next finding, as accepting does", async ({ page, request }) => {
  // GIVEN: two pending findings, the first one open.
  const doc = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));
  doc.pr.number = 14013;
  doc.runId = "omit-advances";
  doc.findings = [1, 2].map((n) => ({ ...structuredClone(doc.findings[0]), id: `F${n}`, title: `Finding ${n}` }));
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/14013");
  await expect(page.getByRole("heading", { name: "Finding 1" })).toBeVisible();
  // WHEN: the first finding is omitted.
  await page.getByRole("button", { name: /^Omit/ }).click();
  // THEN: the second finding opens, and the first one's row and card read as omitted.
  await expect(page.getByRole("heading", { name: "Finding 2" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Omitted/ })).toHaveCount(0);
  await expect(page.locator("aside").getByTitle("omit", { exact: true })).toHaveCount(1);
  await page.keyboard.press("k");
  await expect(page.getByRole("heading", { name: "Finding 1" })).toBeVisible();
  await expect(page.getByText("Won't be posted", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Omitted/ })).toBeVisible();
});

// Publishes one synthetic finding, stores its omit verdict, and opens it. With
// `posted`, the review loads as already posted.
async function openOmitted(
  page: Page,
  request: APIRequestContext,
  number: number,
  reason?: string,
  { posted = false } = {},
) {
  const doc = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));
  doc.pr.number = number;
  doc.runId = `omit-feedback-${number}`;
  doc.findings = [doc.findings[0]];
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  const prKey = `example/demo/${number}`;
  const verdicts = { [doc.findings[0].id]: { decision: "omit", ...(reason === undefined ? {} : { reason }) } };
  expect((await request.post("/api/verdict", { data: { prKey, runId: doc.runId, verdicts } })).ok()).toBeTruthy();
  if (posted) {
    const findingsUrl = `/api/findings?pr=${encodeURIComponent(prKey)}`;
    const findings = await (await request.get(findingsUrl)).json();
    await page.route(
      (url) => url.pathname + url.search === findingsUrl,
      (route) =>
        route.fulfill({
          json: { ...findings, posted: { event: "COMMENT", url: null, count: 0, at: "2026-12-03T00:00:00Z" } },
        }),
    );
  }
  await page.goto(`/?pr=${prKey}`);
  await expect(page.getByText("Won't be posted", { exact: true })).toBeVisible();
  return page
    .getByText("Won't be posted", { exact: true })
    .locator("xpath=ancestor::div[contains(@class,'border-dashed')][1]");
}

test("an omitted finding with feedback shows it in its card, with no edit control", async ({ page, request }) => {
  // GIVEN: an omitted finding whose feedback has code and two lines.
  const card = await openOmitted(page, request, 14020, "Already handled by `validate()`.\nSee the retry wrapper.");
  // THEN: the card shows the heading and the feedback without opening the form.
  const heading = card.getByText("Why it was omitted", { exact: true });
  await expect(heading).toBeVisible();
  const section = heading.locator("..");
  await expect(section.getByText("validate()", { exact: true })).toHaveJSProperty("tagName", "CODE");
  await expect(section).toContainText("Already handled by validate().\nSee the retry wrapper.", { useInnerText: true });
  await expect(section.getByRole("button")).toHaveCount(0);
  await expect(section.getByRole("textbox")).toHaveCount(0);
});

test("an omitted finding without feedback has no feedback section", async ({ page, request }) => {
  const card = await openOmitted(page, request, 14021);
  await expect(card.getByText("This loop makes four attempts")).toBeVisible();
  await expect(page.getByText("Why it was omitted")).toHaveCount(0);
});

test("a leading Proposed: is hidden on the card but kept in the form", async ({ page, request }) => {
  // GIVEN: feedback stored with the triage rules' Proposed: marker.
  const card = await openOmitted(page, request, 14022, "Proposed: covered by the caller");
  // THEN: the card shows the feedback without the marker.
  const section = card.getByText("Why it was omitted", { exact: true }).locator("..");
  await expect(section).toContainText("covered by the caller");
  await expect(section).not.toContainText("Proposed");
  // AND: the feedback form still holds the stored value.
  await page.getByRole("button", { name: /^Edit feedback/ }).click();
  await expect(page.getByRole("textbox", { name: "Why omit this finding? (optional)" })).toHaveValue(
    "Proposed: covered by the caller",
  );
});

test("feedback longer than five lines is clamped with show more", async ({ page, request }) => {
  const lines = Array.from({ length: 9 }, (_, i) => `Line ${i + 1} of the feedback`);
  const card = await openOmitted(page, request, 14023, lines.join("\n"));
  const section = card.getByText("Why it was omitted", { exact: true }).locator("..");
  // The feedback's box is cut short, so its last line is hidden, until show more opens it.
  const feedback = section.getByRole("paragraph");
  await expect(feedback).toContainText("Line 9 of the feedback");
  const height = async (locator: typeof feedback) => (await locator.boundingBox())?.height ?? 0;
  const shown = () => height(feedback.locator(".."));
  const showMore = section.getByRole("button", { name: "show more", exact: true });
  await expect(showMore).toBeVisible();
  const full = await height(feedback);
  await expect.poll(shown).toBeLessThan((full * 6) / 9);
  await showMore.click();
  await expect(section.getByRole("button", { name: "show less", exact: true })).toBeVisible();
  await expect.poll(shown).toBeGreaterThanOrEqual(full);
});

test("a posted review shows the feedback on its omitted finding", async ({ page, request }) => {
  const card = await openOmitted(page, request, 14024, "Out of scope for this PR", { posted: true });
  await expect(page.getByText("Review posted.", { exact: true })).toBeVisible();
  await expect(card.getByText("Why it was omitted", { exact: true })).toBeVisible();
  await expect(card.getByText("Out of scope for this PR", { exact: true })).toBeVisible();
});
