import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 700 },
]) {
  test(`the list follows keyboard navigation at ${viewport.width}px`, async ({ page, request }) => {
    // GIVEN: twelve synthetic findings and a PR story.
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const doc = structuredClone(demo);
    doc.pr.number = 12000 + viewport.width;
    doc.runId = `list-follow-${viewport.width}`;
    doc.overview = {
      lede: "Synthetic PR story",
      sections: [{ kind: "change", title: "Change", body: [{ type: "prose", text: "Synthetic changes." }] }],
    };
    doc.findings = Array.from({ length: 12 }, (_, i) => ({
      ...structuredClone(demo.findings[0]),
      id: `F${i + 1}`,
      title: `Finding ${i + 1}: ${demo.findings[0].title}`,
    }));
    expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
    await page.goto(`/?pr=example/demo/${doc.pr.number}`);
    const list = page.locator("aside .overflow-y-auto");
    await expect(list.getByRole("button", { name: /^Finding 12:/ })).toBeAttached();
    const active = list.locator('[aria-current="true"]');
    // WHEN: J advances beyond the initially visible rows. The shortcut listener
    // attaches after the first paint, so the first press repeats until it lands.
    await expect
      .poll(async () => {
        await page.keyboard.press("j");
        return active.count();
      })
      .toBe(1);
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("j");
      // THEN: every active row stays inside the list.
      await expect
        .poll(async () => {
          const row = await active.boundingBox();
          const box = await list.boundingBox();
          return !!row && !!box && row.y >= box.y && row.y + row.height <= box.y + box.height + 1;
        })
        .toBe(true);
    }
    const beforeClick = await list.evaluate((el) => el.scrollTop);
    await active.click();
    expect(await list.evaluate((el) => el.scrollTop)).toBe(beforeClick);
    for (let i = 0; i < 9; i++) await page.keyboard.press("k");
    await expect(active).toHaveCount(0);
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(0);
    await page.keyboard.press("j");
    const initialTop = await list.evaluate((el) => el.scrollTop);
    await page.keyboard.press("j");
    await expect(active).toContainText("Finding 2:");
    expect(await list.evaluate((el) => el.scrollTop)).toBe(initialTop);
    for (let i = 0; i < 12; i++) await page.keyboard.press("j");
    await expect(active).toContainText("Finding 12:");
  });
}
