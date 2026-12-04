import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const reviewUrl = "https://github.com/example/demo/pull/1#pullrequestreview-7";
const commentUrl = "https://github.com/example/demo/pull/1#discussion_r1";

for (const individual of [true, false]) {
  test(`posted card links to the ${individual ? "comment" : "review"}`, async ({ page, request }) => {
    // GIVEN: a synthetic posted review with optional comment URLs.
    const doc = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));
    doc.pr.number = individual ? 14013 : 14014;
    doc.runId = `posted-state-${doc.pr.number}`;
    expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
    const pr = `example/demo/${doc.pr.number}`;
    const findingsUrl = `/api/findings?pr=${encodeURIComponent(pr)}`;
    // StrictMode can request findings twice. Read the response before navigation so
    // neither route handler needs to read an API response during browser teardown.
    const response = await request.get(findingsUrl);
    expect(response.ok()).toBeTruthy();
    const findings = await response.json();
    await page.route(
      (url) => url.pathname + url.search === findingsUrl,
      (route) =>
        route.fulfill({
          json: {
            ...findings,
            posted: {
              event: "COMMENT",
              url: reviewUrl,
              count: 1,
              at: "2026-10-28T00:00:00Z",
              ...(individual ? { comments: { F1: commentUrl } } : {}),
            },
          },
        }),
    );
    // WHEN: the finding is opened.
    await page.goto(`/?pr=${pr}`);
    // THEN: its card shows delivery status and the best available URL.
    const pill = page.getByText("Posted", { exact: true });
    await expect(pill).toBeVisible();
    const link = pill.locator("..").getByRole("link", { name: "View on GitHub" });
    await expect(link).toHaveAttribute("href", individual ? commentUrl : reviewUrl);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });
}
