import { test, expect } from "@playwright/test";

test("an unreviewed PR shows an empty review page with its GitHub link and nothing to submit", async ({ page }) => {
  const doc = {
    version: "0.1",
    pr: {
      owner: "example",
      repo: "demo",
      number: 9,
      url: "https://github.com/example/demo/pull/9",
      title: "Add retries",
    },
    generatedAt: "",
    findings: [],
  };
  await page.route("**/api/findings?*", (route) =>
    route.fulfill({
      json: { prKey: "example/demo/9", doc, verdicts: {}, posted: null, commentPrefix: "", unreviewed: true },
    }),
  );
  await page.goto("/?pr=example/demo/9");
  await expect(page.getByText("Not reviewed in revUI yet.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "GitHub" }).first()).toHaveAttribute("href", doc.pr.url);
  await expect(page.getByText("No findings. Read the overview", { exact: false })).toHaveCount(0);
});

test("a PR GitHub does not know says PR not found", async ({ page }) => {
  await page.route("**/api/findings?*", (route) =>
    route.fulfill({ status: 404, json: { error: "PR not found: example/demo/9" } }),
  );
  await page.goto("/?pr=example/demo/9");
  await expect(page.getByText("PR not found", { exact: true })).toBeVisible();
});
