import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));
const text =
  "This PR:\n- **Freezing** blocks `transfer()`.\n- Returns `0` for frozen accounts.\n\nCoverage:\n1. Freeze the account.\n2. Check [the result](https://example.com/result).\n   - Include zero amounts.\n\nSeparate paragraph.";

test("overview, finding, and concept prose render Markdown structure", async ({ page, request }) => {
  const doc = {
    ...demo,
    runId: "markdown-prose",
    pr: { ...demo.pr, number: 825 },
    overview: {
      lede: text,
      sections: [{ kind: "effect", title: "Effect", body: [{ type: "prose", text: "Transfers respect freezing." }] }],
    },
    findings: [
      {
        ...demo.findings[0],
        body: [
          { type: "prose", text },
          { type: "concept", term: "Coverage details", body: [{ type: "prose", text }] },
        ],
      },
    ],
  };
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/825&dryRun=1");
  const main = page.getByRole("main");
  async function expectMarkdown(copies: number) {
    await expect(main.locator("ul")).toHaveCount(2 * copies);
    await expect(main.locator("ol.list-decimal")).toHaveCount(copies);
    await expect(main.locator("ul > li").filter({ hasText: "blocks" })).toHaveCount(copies);
    await expect(main.locator("strong").filter({ hasText: "Freezing" })).toHaveCount(copies);
    await expect(main.locator("code").filter({ hasText: "transfer()" })).toHaveCount(copies);
    await expect(main.getByRole("link", { name: "the result" })).toHaveCount(copies);
    await expect(main.getByText("Separate paragraph.", { exact: true })).toHaveCount(copies);
    await expect(main.locator("ul").first()).toHaveCSS("list-style-type", "disc");
    await expect(main.locator("ol.list-decimal").first()).toHaveCSS("list-style-type", "decimal");
  }
  await expectMarkdown(1);
  await page.getByRole("button", { name: "Review 1 finding", exact: true }).click();
  await expectMarkdown(1);
  await page.getByRole("button", { name: "Coverage details", exact: true }).click();
  await expectMarkdown(2);
});

test("prose preserves code and emoji while keeping raw HTML and unsafe links inert", async ({ page, request }) => {
  const text =
    "Ready :smile: with `:smile:`.\n\n[Docs](https://example.com/docs) and [unsafe](javascript:alert(1)).\n\n<script>alert(1)</script>\n\n![Diagram](https://example.com/private.png)";
  const doc = {
    ...demo,
    runId: "markdown-safety",
    pr: { ...demo.pr, number: 826 },
    findings: [],
    overview: {
      lede: text,
      sections: [{ kind: "effect", title: "Effect", body: [{ type: "prose", text: "No behavior change." }] }],
    },
  };
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/826&dryRun=1");
  const main = page.getByRole("main");
  await expect(main).toContainText("Ready 😄 with :smile:.");
  await expect(main.locator("code")).toHaveText(":smile:");
  await expect(main.getByRole("link", { name: "Docs", exact: true })).toHaveAttribute(
    "href",
    "https://example.com/docs",
  );
  await expect(main.locator('a[href^="javascript:"]')).toHaveCount(0);
  await expect(main.getByRole("link", { name: "unsafe" })).toHaveCount(0);
  await expect(main).toContainText("and unsafe.");
  await expect(main.locator("script, img")).toHaveCount(0);
  await expect(main).toContainText("Diagram");
});
