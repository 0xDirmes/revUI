import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));
const overview = {
  lede: "Keep retries within the configured limit.",
  stats: { files: 1, additions: 1, deletions: 1 },
  sections: [
    { kind: "problem", title: "Problem", body: [{ type: "prose", text: "The loop runs one extra attempt." }] },
    {
      kind: "change",
      title: "Change",
      body: [
        { type: "beforeAfter", lang: "ts", before: "i <= attempts", after: "i < attempts" },
        {
          type: "concept",
          term: "Retry budget",
          body: [{ type: "prose", text: "The first call counts toward the limit." }],
        },
        { type: "diagram", format: "mermaid", source: "flowchart LR\n A[Attempt] --> B[Stop at limit]" },
      ],
    },
    {
      kind: "effect",
      title: "Effect",
      body: [{ type: "prose", text: "Three configured attempts means three calls." }],
    },
    { kind: "verified", title: "Verified", body: [{ type: "prose", text: "The retry regression passes." }] },
  ],
};

test("the overview replaces verification with a compact count of blocking and non-blocking findings", async ({
  page,
  request,
}) => {
  const findings = [
    {
      ...demo.findings[0],
      id: "F1",
      title: "Respect the retry limit",
      label: "issue",
      blocking: true,
      severity: "must-fix",
    },
    {
      ...demo.findings[0],
      id: "F2",
      title: "Consider retry jitter",
      label: "issue",
      blocking: false,
      severity: "should-consider",
    },
    {
      ...demo.findings[0],
      id: "F3",
      title: "Tighten the retry comment",
      label: "nitpick",
      blocking: null,
      severity: "nit",
    },
  ];
  expect(
    (
      await request.post("/api/run", {
        data: { ...demo, overview, findings, runId: "summary", pr: { ...demo.pr, number: 823 } },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto("/?pr=example/demo/823&dryRun=1");
  const summary = page.getByRole("region", { name: "Review summary", exact: true });
  await expect(summary.getByRole("paragraph")).toHaveText("3 findings · 1 blocking · 2 non-blocking");
  for (const finding of findings) await expect(summary).not.toContainText(finding.title);
  await expect(page.getByRole("heading", { name: "Verified", exact: true })).toHaveCount(0);
  await expect(page.getByText("The retry regression passes.", { exact: true })).toHaveCount(0);
  await summary.getByRole("button", { name: "Checks and limits", exact: false }).click();
  await expect(page.getByText("The retry regression passes.", { exact: true })).toBeVisible();
});

test("a nitpick-only review counts every finding as non-blocking without a generated verification section", async ({
  page,
  request,
}) => {
  const findings = [{ ...demo.findings[0], label: "nitpick", blocking: null, severity: "nit" }];
  const story = { ...overview, sections: overview.sections.filter((section) => section.kind !== "verified") };
  expect(
    (
      await request.post("/api/run", {
        data: { ...demo, overview: story, findings, runId: "nits", pr: { ...demo.pr, number: 824 } },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto("/?pr=example/demo/824&dryRun=1");
  const summary = page.getByRole("region", { name: "Review summary", exact: true });
  await expect(summary.getByRole("paragraph")).toHaveText("1 finding · 0 blocking · 1 non-blocking");
  await expect(summary.getByRole("button")).toHaveCount(0);
});

test("the PR's narrative is called the overview on its page and in the sidebar", async ({ page, request }) => {
  const doc = { ...demo, overview, runId: "overview-name", pr: { ...demo.pr, number: 828 } };
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/828&dryRun=1");
  await expect(page.getByRole("heading", { name: doc.pr.title, exact: true })).toBeVisible();
  const row = page.getByRole("button", { name: /What this PR does/ });
  await expect(row.getByText("Overview", { exact: true })).toBeVisible();
  // The sidebar row's badge, the label above the title and the badge under it.
  await expect(page.getByText("Overview", { exact: true })).toHaveCount(3);
  await expect(page.getByRole("list", { name: "Overview steps" })).toBeVisible();
  await expect(page.getByText(/\bstory\b/i)).toHaveCount(0);
});

test("a published overview leads the review, supports depth and navigation, and never becomes a comment", async ({
  page,
  request,
}) => {
  const doc = { ...demo, overview, runId: "story", pr: { ...demo.pr, number: 820 } };
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/820&dryRun=1");
  await expect(page.getByRole("heading", { name: doc.pr.title, exact: true })).toBeVisible();
  await expect(page.getByText(overview.lede, { exact: true })).toBeVisible();
  await expect(page.getByRole("banner").getByText("0/1 decided", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Accept/ })).toHaveCount(0);
  await expect(page.locator(".mermaid-svg svg")).toBeVisible();
  await page.keyboard.press("a");
  await page.keyboard.press("x");
  await page.keyboard.press("d");
  await expect(page.getByText("The first call counts toward the limit.", { exact: true })).toBeVisible();
  await page.keyboard.press("j");
  await expect(page.getByRole("heading", { name: demo.findings[0].title })).toBeVisible();
  await page.keyboard.press("k");
  await expect(page.getByText(overview.lede, { exact: true })).toBeVisible();
  await expect(page.getByText("The first call counts toward the limit.", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Review 1 finding", exact: true }).click();
  await page.getByRole("button", { name: /^Accept/ }).click();
  await page.getByRole("button", { name: /What this PR does/ }).click();
  await expect(page.getByRole("banner").getByText("1/1 decided", { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: /^Comment/ }).click();
  await page.getByRole("button", { name: "Dry-run submit", exact: true }).click();
  const submitted = page.waitForResponse((r) => r.url().endsWith("/api/submit"));
  await page.getByRole("button", { name: "Confirm 1 comment", exact: true }).click();
  const result = await (await submitted).json();
  expect(result.payload.comments).toHaveLength(1);
  expect(result.payload.body).toBe(
    "Reviewed with [revUI](http://127.0.0.1:5198/?pr=example/demo/820) — 1 inline comment.",
  );
  expect(JSON.stringify(result.payload)).not.toContain(overview.lede);
  await expect
    .poll(async () => {
      const loaded = await (await request.get("/api/findings?pr=example/demo/820")).json();
      return Object.keys(loaded.verdicts);
    })
    .toEqual([demo.findings[0].id]);
});

test("a review with no findings keeps its overview and offers a confirmed approval", async ({ page, request }) => {
  const doc = { ...demo, overview, findings: [], runId: "empty-story", pr: { ...demo.pr, number: 821 } };
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.route("**/api/pending-review*", (route) => route.fulfill({ json: { pending: null } }));
  await page.goto("/?pr=example/demo/821");
  await expect(page.getByText(overview.lede, { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Review summary", exact: true }).getByRole("paragraph")).toHaveText(
    "0 findings · 0 blocking · 0 non-blocking",
  );
  await expect(page.getByRole("button", { name: /Submit review/ })).toHaveCount(0);
  await expect(
    page.getByText("No findings. Read the overview, then approve when ready.", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("j");
  await page.keyboard.press("k");
  await expect(page.getByRole("heading", { name: doc.pr.title, exact: true })).toBeVisible();
  await page.getByRole("radio", { name: /^Approve/ }).click();
  await page.getByRole("button", { name: "Approve PR", exact: true }).click();
  await expect(page.getByRole("button", { name: "Confirm approval", exact: true })).toBeEnabled();
  await expect(page.getByText(/Posts now to example\/demo#821/)).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: "Confirm approval", exact: true })).toHaveCount(0);
  await page.getByRole("radio", { name: /^Approve/ }).click();
  await page.getByRole("button", { name: "Approve PR", exact: true }).click();
  // The real GitHub boundary and head checks are covered by server/approval.test.ts.
  let sent;
  await page.route("**/api/submit", (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ json: { event: "APPROVE", dryRun: false, posted: 0, url: null } });
  });
  await page.getByRole("button", { name: "Confirm approval", exact: true }).click();
  await expect(page.getByText("PR approved.", { exact: false })).toBeVisible();
  expect(sent).toMatchObject({ event: "APPROVE", runId: "empty-story", expectedVerdicts: {} });
});

test("an older empty review has a useful landing page without inventing an overview", async ({ page, request }) => {
  expect(
    (
      await request.post("/api/run", {
        data: { ...demo, findings: [], runId: "old-empty", pr: { ...demo.pr, number: 822 } },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto("/?pr=example/demo/822");
  await expect(page.getByRole("heading", { name: demo.pr.title, exact: true })).toBeVisible();
  await expect(page.getByText("This review was created without an overview.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve PR", exact: true })).toBeEnabled();
});

test("overview points select one shared panel with matching code, highlights, and keyboard focus", async ({
  page,
  request,
}) => {
  const evidence = {
    type: "code",
    file: "src/retry.ts",
    startLine: 1,
    endLine: 2,
    lang: "ts",
    code: "const attempts = 3;\nawait operation();",
    highlight: [1],
  };
  const groups = [
    {
      title: "Retry budget",
      points: [
        { label: "Configure attempts", text: "Configure the retry budget.", evidence: [evidence] },
        { label: "Call operation", text: "Invoke the operation.", evidence: [{ ...evidence, highlight: [2] }] },
      ],
    },
    {
      title: "Stop work",
      points: [
        {
          label: "Return result",
          text: "Return the result.",
          evidence: [{ ...evidence, file: "src/result.ts", code: "return result;", endLine: 1 }],
        },
      ],
    },
  ];
  const doc = {
    ...demo,
    overview: {
      ...overview,
      sections: overview.sections.map((s) => (s.kind === "change" ? { ...s, body: [], groups } : s)),
    },
    runId: "grouped",
    pr: { ...demo.pr, number: 825 },
  };
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/?pr=example/demo/825&dryRun=1");
  const panel = page.getByRole("complementary", { name: "Code for selected overview point" });
  const first = page.getByRole("button", { name: "Show code: Configure attempts" });
  const second = page.getByRole("button", { name: "Show code: Call operation" });
  await expect(panel).toHaveCount(1);
  await expect(panel).toContainText("Select a");
  await expect(page.getByRole("list", { name: "Overview steps" }).locator(":scope > li")).toHaveCount(4);
  await first.click();
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await expect(panel.locator(".hl")).toContainText("const attempts");
  await second.click();
  await expect(first).toHaveAttribute("aria-expanded", "false");
  await expect(panel.locator(".hl")).toContainText("await operation");
  await expect(panel.getByRole("link", { name: "View on GitHub" })).toHaveAttribute("href", /src\/retry.ts/);
  expect((await panel.boundingBox())!.width).toBeGreaterThan(650);
  await page.getByRole("button", { name: "Show code: Return result" }).click();
  await expect(panel).toContainText("src/result.ts");
  await expect(panel.locator(".hl")).toContainText("return result");
  await panel.getByRole("button", { name: "Close code panel" }).click();
  await expect(page.getByRole("button", { name: "Show code: Return result" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel).toContainText("return result");
  await page.keyboard.press("Enter");
  await expect(panel).toContainText("Select a");
  await first.click();
  await panel.getByRole("button", { name: "Close code panel" }).focus();
  await page.keyboard.press("Escape");
  await expect(first).toBeFocused();
  await expect(panel).toContainText("Select a");
  await page.setViewportSize({ width: 1000, height: 800 });
  // Below xl the shared panel gives way to the code opening under its claim.
  await expect(panel).toBeHidden();
  await first.click();
  const claim = page.locator("li:has(> button[aria-label='Show code: Configure attempts'])");
  await expect(claim.getByText("const attempts = 3;")).toBeInViewport();
  await first.click();
  await expect(claim.getByText("const attempts = 3;")).toHaveCount(0);
});

test("mixed overview evidence highlights and wraps diff rows, and renders inline code in titles", async ({
  page,
  request,
}) => {
  const before =
    "    organizationScope: {\n      create: Object.keys(OrganizationScopeName).map((scopeName) => ({\n        activatedOn: null,\n      })),\n    }";
  const after = before.replace("activatedOn: null", "activatedOn: activatedScope === scopeName ? new Date() : null");
  const groups = [
    {
      title: "The `createSubOrg` operation",
      points: [
        {
          label: "Write `scope`",
          text: "Activate the chosen scope.",
          evidence: [
            {
              type: "code",
              file: "src/create.ts",
              startLine: 108,
              endLine: 108,
              lang: "ts",
              code: "const scope = request.scope;",
            },
            { type: "beforeAfter", lang: "ts", caption: "src/scope.ts:51–54", before, after },
          ],
        },
      ],
    },
  ];
  const doc = {
    ...demo,
    overview: { ...overview, sections: [{ kind: "change", title: "Change", body: [], groups }] },
    runId: "mixed-story",
    pr: { ...demo.pr, number: 826 },
  };
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto("/?pr=example/demo/826&dryRun=1");
  await expect(
    page.getByRole("heading", { name: "The createSubOrg operation", exact: true }).locator("code"),
  ).toHaveText("createSubOrg");
  await page.getByRole("button", { name: "Show code: Write `scope`", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "Code for selected overview point" });
  await expect(panel.getByRole("heading").locator("code")).toHaveText("createSubOrg");
  await expect(panel.getByText("Write scope", { exact: true }).locator("code")).toHaveText("scope");
  await expect(panel.locator(".shiki")).toHaveCount(2);
  const diff = panel.locator(".diff-wrap");
  await expect(diff.locator(".diff-removed")).toHaveText("        activatedOn: null,");
  await expect(diff.locator(".diff-added")).toHaveText(
    "        activatedOn: activatedScope === scopeName ? new Date() : null,",
  );
  await expect(diff.locator('.code-text span[style*="color"]')).not.toHaveCount(0);
  const geometry = await diff.locator(".diff-added").evaluate((line) => {
    const text = line.querySelector(".code-text")!;
    return {
      top: line.getBoundingClientRect().top,
      textTop: text.getBoundingClientRect().top,
      width: line.clientWidth,
      scrollWidth: line.scrollWidth,
      marker: getComputedStyle(line, "::before").content,
    };
  });
  expect(geometry.top).toBe(geometry.textTop);
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width);
  expect(geometry.marker).toBe('"+"');
});
