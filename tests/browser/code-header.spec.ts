import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

test("long code paths leave the range and link on one line", async ({ page, request }) => {
  // GIVEN: a synthetic finding with a long Primary evidence path.
  const file = "node_modules/example-contracts/src/contracts/access-control/SampleAccessControl.sol";
  const doc = structuredClone(demo);
  doc.pr.number = 22001;
  doc.runId = "code-header-22001";
  doc.findings[0].location = { file, line: 92, side: "RIGHT" };
  doc.findings[0].body = [
    {
      type: "code",
      file,
      startLine: 85,
      endLine: 93,
      lang: "solidity",
      code: Array.from({ length: 9 }, (_, i) => `// line ${85 + i}`).join("\n"),
    },
  ];
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  // WHEN: the finding is displayed at the review viewport.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?pr=example/demo/${doc.pr.number}&dryRun=1`);
  const path = page.getByTitle(file, { exact: true });
  const header = path.locator("..");
  // THEN: the full path is available on hover and the header and range occupy one line.
  await expect(path).toHaveAttribute("title", file);
  await expect(header.getByText("L85–93", { exact: true })).toBeVisible();
  await expect(header.getByRole("link", { name: "View on GitHub" })).toBeVisible();
  expect((await header.boundingBox())!.height).toBeLessThan(32);
  expect((await header.getByText("L85–93", { exact: true }).boundingBox())!.height).toBeLessThan(24);
});
