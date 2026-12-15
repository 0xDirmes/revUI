import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// A run an agent triaged: F1 accepted with a reason, F2 left pending with a
// proposed decision. With `posted`, the run loads as submitted once, for F1.
async function openTriaged(page: Page, request: APIRequestContext, number: number, { posted = false } = {}) {
  const doc = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));
  doc.pr.number = number;
  doc.runId = `triaged-${number}`;
  doc.findings = [1, 2].map((n) => ({ ...structuredClone(doc.findings[0]), id: `F${n}`, title: `Finding ${n}` }));
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  const prKey = `example/demo/${number}`;
  const verdicts = { F1: { decision: "accept", reason: "The loop retries four times; the ticket says three." } };
  const proposed = { F2: { decision: "omit", reason: "Only a dev-only setup reaches it." } };
  const saved = await request.post("/api/verdict", { data: { prKey, runId: doc.runId, verdicts, proposed } });
  expect(saved.ok()).toBeTruthy();
  if (posted) {
    const findingsUrl = `/api/findings?pr=${encodeURIComponent(prKey)}`;
    const findings = await (await request.get(findingsUrl)).json();
    const first = { event: "COMMENT", url: "https://github.com/example/demo/pull/1#pullrequestreview-7", count: 1 };
    await page.route(
      (url) => url.pathname + url.search === findingsUrl,
      (route) =>
        route.fulfill({
          json: { ...findings, posted: { ...first, at: "2026-12-04T00:00:00Z", submits: 1, decided: ["F1"] } },
        }),
    );
  }
  await page.goto(`/?pr=${prKey}`);
  await expect(page.getByRole("heading", { name: "Finding 1" })).toBeVisible();
  return doc;
}

test("each decision's reason and a pending finding's proposed decision show on the card", async ({ page, request }) => {
  // GIVEN: an agent's decisions on a run, opened in revUI.
  await openTriaged(page, request, 14030);

  // THEN: the accepted finding shows why it was accepted.
  const why = page.getByText("Why it was accepted", { exact: true }).locator("..");
  await expect(why).toContainText("The loop retries four times; the ticket says three.");

  // WHEN: the pending finding is opened.
  await page.keyboard.press("j");
  await expect(page.getByRole("heading", { name: "Finding 2" })).toBeVisible();

  // THEN: it is still pending and shows the proposed decision with its reason.
  await expect(page.getByRole("main").getByText("Pending", { exact: true })).toBeVisible();
  const proposal = page.getByText("Proposed decision: omit", { exact: true }).locator("..");
  await expect(proposal).toContainText("Only a dev-only setup reaches it.");
  await page.screenshot({ path: "test-results/triage-decisions-proposed.png" });

  // WHEN: the reviewer takes the proposal.
  await page.getByRole("button", { name: /^Omit/ }).click();

  // THEN: the card reads as omitted and the proposal gives way to the decision.
  await expect(page.getByText("Won't be posted", { exact: true })).toBeVisible();
  await expect(page.getByText("Proposed decision: omit", { exact: true })).toHaveCount(0);
});

test("after a submit, findings decided since are submitted again on their own", async ({ page, request }) => {
  // GIVEN: a run submitted once with F1, and F2 still pending.
  await openTriaged(page, request, 14031, { posted: true });
  await expect(page.getByRole("main").getByText("Posted", { exact: true })).toBeVisible();
  const findingsUrl = `/api/findings?pr=${encodeURIComponent("example/demo/14031")}`;
  const findings = await (await request.get(findingsUrl)).json();
  const comment = "https://github.com/x#discussion_r8";
  let sent: { afterSubmits?: number; expectedVerdicts: Record<string, { decision: string }> } | undefined;
  await page.route("**/api/submit", async (route) => {
    sent = route.request().postDataJSON();
    // The server now records both submits, with F2's comment.
    const second = { event: "COMMENT", url: "https://github.com/x#pullrequestreview-8", count: 1, at: null };
    const posted = { ...second, comments: { F2: comment }, submits: 2, decided: ["F1", "F2"] };
    await page.route(
      (url) => url.pathname + url.search === findingsUrl,
      (r) => r.fulfill({ json: { ...findings, posted } }),
    );
    await route.fulfill({
      json: { event: "COMMENT", dryRun: false, posted: 1, url: "https://github.com/x#pullrequestreview-8", submits: 2 },
    });
  });

  // WHEN: the reviewer accepts F2, then submits what was decided since.
  await page.keyboard.press("j");
  await expect(page.getByRole("main").getByText("Pending", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Accept/ }).click();
  await expect(page.getByText("1 finding decided since the last submit.")).toBeVisible();
  await page.screenshot({ path: "test-results/triage-decisions-later-submit.png" });
  await page.getByRole("button", { name: "Submit 1 more" }).click();
  await page.getByRole("button", { name: "Confirm 1 comment" }).click();

  // THEN: the request names the submit it follows, and the bar links the new review.
  await expect(page.getByRole("link", { name: /Posted 1 — view review/ })).toHaveAttribute(
    "href",
    "https://github.com/x#pullrequestreview-8",
  );
  expect(sent?.afterSubmits).toBe(1);
  expect(sent?.expectedVerdicts.F2.decision).toBe("accept");
  await expect(page.getByText("decided since the last submit")).toHaveCount(0);

  // AND: F2's card reads as posted and links its comment, without a reload.
  await expect(page.getByRole("main").getByText("Posted", { exact: true })).toBeVisible();
  await expect(page.getByRole("main").locator(`a[href="${comment}"]`)).toHaveText("View on GitHub");
});

test("after a comment submit, the reviewer approves the PR at its current head", async ({ page, request }) => {
  // GIVEN: a run submitted once as a Comment, on a PR whose head has moved on.
  await openTriaged(page, request, 14033, { posted: true });
  const findingsUrl = `/api/findings?pr=${encodeURIComponent("example/demo/14033")}`;
  const findings = await (await request.get(findingsUrl)).json();
  const head = "c".repeat(40);
  await page.route("**/api/pending-review*", (route) =>
    route.fulfill({ json: { pending: null, headChanged: true, headSha: head, prDraft: false, ownPr: false } }),
  );
  const approval = "https://github.com/x#pullrequestreview-9";
  let sent: { event?: string; approveHead?: string; afterSubmits?: number } | undefined;
  await page.route("**/api/submit", async (route) => {
    sent = route.request().postDataJSON();
    const posted = { event: "APPROVE", url: approval, count: 0, at: null, submits: 2, decided: ["F1"] };
    await page.route(
      (url) => url.pathname + url.search === findingsUrl,
      (r) => r.fulfill({ json: { ...findings, posted } }),
    );
    await route.fulfill({ json: { event: "APPROVE", dryRun: false, posted: 0, url: approval, submits: 2 } });
  });

  // WHEN: the reviewer approves and confirms the current head.
  await page.getByRole("button", { name: "Approve PR" }).click();
  await expect(page.getByText("The PR has new commits since this review.")).toBeVisible();
  await expect(page.getByText(/at its current head ccccccc/)).toBeVisible();
  await page.screenshot({ path: "test-results/triage-decisions-later-approve.png" });
  await page.getByRole("button", { name: "Confirm approval" }).click();

  // THEN: the request approves that head after the first submit, the bar links the
  // approval, and approving is no longer offered.
  await expect(page.getByRole("link", { name: /Approved — view review/ })).toHaveAttribute("href", approval);
  expect(sent).toMatchObject({ event: "APPROVE", approveHead: head, afterSubmits: 1 });
  await expect(page.getByRole("button", { name: "Approve PR" })).toHaveCount(0);
});

test("a submit answered with a review posted elsewhere offers this tab's decisions again", async ({
  page,
  request,
}) => {
  // GIVEN: a run opened before triage submitted it with F1, and the reviewer accepts F2.
  const doc = await openTriaged(page, request, 14032);
  const prKey = `example/demo/${doc.pr.number}`;
  const findingsUrl = `/api/findings?pr=${encodeURIComponent(prKey)}`;
  const findings = await (await request.get(findingsUrl)).json();
  const earlier = { event: "COMMENT", url: "https://github.com/x#pullrequestreview-7", count: 1 };
  await page.route(
    (url) => url.pathname + url.search === findingsUrl,
    (route) => route.fulfill({ json: { ...findings, posted: { ...earlier, at: null, submits: 1, decided: ["F1"] } } }),
  );
  await page.route("**/api/submit", (route) =>
    route.fulfill({ json: { ...earlier, dryRun: false, posted: 1, submits: 1, idempotent: true } }),
  );
  await page.keyboard.press("j");
  await page.getByRole("button", { name: /^Accept/ }).click();

  // WHEN: the reviewer submits, and the server answers with triage's review.
  await page.getByRole("button", { name: "Submit review" }).click();
  await page.getByRole("button", { name: "Confirm 2 comments" }).click();

  // THEN: the bar links triage's review and still offers F2, which no submit posted.
  await expect(page.getByRole("link", { name: /Posted 1 — view review/ })).toHaveAttribute("href", earlier.url);
  await expect(page.getByText("1 finding decided since the last submit.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit 1 more" })).toBeVisible();
});

test("editing from an open tab preserves a triage decision saved after the tab loaded", async ({ page, request }) => {
  const number = 14034;
  const doc = await openTriaged(page, request, number);
  const prKey = `example/demo/${number}`;
  const saved = await request.post("/api/verdict", {
    data: {
      prKey,
      runId: doc.runId,
      verdicts: { F2: { decision: "accept", reason: "Checked by triage." } },
      proposed: {},
    },
  });
  expect(saved.ok()).toBeTruthy();
  await page.getByRole("button", { name: /^Omit/ }).click();
  await expect
    .poll(async () => (await (await request.get(`/api/findings?pr=${prKey}`)).json()).verdicts)
    .toMatchObject({
      F1: { decision: "omit" },
      F2: { decision: "accept", reason: "Checked by triage." },
    });
});

test("Finish review previews only comments for the next submission", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openTriaged(page, request, 14038, { posted: true });
  await page.keyboard.press("j");
  await expect(page.getByRole("heading", { name: "Finding 2" })).toBeVisible();
  await page.getByRole("button", { name: /^Accept/ }).click();
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Finish review" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Finding 2" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Finding 1" })).toHaveCount(0);
});
