import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

test("opens the reviewed line range in a new tab and updates when selecting deleted code", async ({
  page,
  request,
  context,
}) => {
  const doc = structuredClone(demo);
  doc.runId = "github-location";
  doc.findings[0].location = { file: "src/a #b?.ts", line: 2, endLine: 5 };
  doc.findings.push({
    ...structuredClone(doc.findings[0]),
    id: "deleted",
    title: "Deleted code",
    location: { file: "old.ts", line: 7, side: "LEFT" },
  });
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/1");
  const link = page.getByRole("link", { name: "Open in GitHub" });
  const expected = `https://github.com/example/demo/blob/${doc.headSha}/src/a%20%23b%3F.ts?plain=1#L2-L5`;
  await expect(link).toHaveAttribute("href", expected);
  await context.route("https://github.com/**", (route) => route.fulfill({ body: "GitHub" }));
  const popupPromise = page.waitForEvent("popup");
  await link.click();
  const popup = await popupPromise;
  await popup.waitForLoadState();
  expect(popup.url()).toBe(expected);
  await expect(page).toHaveURL(/\?pr=example\/demo\/1$/);
  await popup.close();
  await page.getByRole("button", { name: /Deleted code/ }).click();
  await expect(link).toHaveAttribute("href", `https://github.com/example/demo/blob/${doc.baseSha}/old.ts?plain=1#L7`);
  await expect(page.getByText("Open in Zed")).toHaveCount(0);
});

for (const side of ["LEFT", "RIGHT"]) {
  test(`legacy reviews link to the ${side} side of the PR diff`, async ({ page }) => {
    const doc = structuredClone(demo);
    doc.version = "0.1";
    delete doc.runId;
    delete doc.baseSha;
    delete doc.headSha;
    doc.findings[0].location = { file: "src/retry.ts", line: 2, endLine: 4, side };
    await page.route("**/api/findings?*", (route) =>
      route.fulfill({
        json: {
          prKey: "example/demo/1",
          doc,
          verdicts: {},
          posted: null,
        },
      }),
    );
    await page.goto("/?pr=example/demo/1");
    const hash = createHash("sha256").update("src/retry.ts").digest("hex");
    const prefix = side === "LEFT" ? "L" : "R";
    await expect(page.getByRole("link", { name: "Open in GitHub" })).toHaveAttribute(
      "href",
      `https://github.com/example/demo/pull/1/files#diff-${hash}${prefix}2-${prefix}4`,
    );
  });
}
