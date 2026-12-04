import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

const t = "https://tracker.example";
const labels = [
  `<img src=${t}/img.png>`,
  `<span style=background-image:url(${t}/css.png)>styled</span>`,
  `<video poster=${t}/poster.png></video>`,
  `<audio src=${t}/audio.mp3 autoplay></audio>`,
  `<input type=image src=${t}/input.png>`,
  `<table background=${t}/background.png><tr><td>cell</td></tr></table>`,
  `<svg><image href=${t}/svg-image.png width=10 height=10></image></svg>`,
  `<svg><filter id=f><feImage href=${t}/feimage.png></feImage></filter><rect filter=url(#f) width=10 height=10></rect></svg>`,
  `<picture><source srcset=${t}/srcset.png></picture>`,
];

test("diagram labels cannot make the browser fetch from another host", async ({ page, request }) => {
  const source = ["flowchart LR", ...labels.map((label, i) => `  N${i}["${label}"]`)].join("\n");
  const doc = {
    ...demo,
    runId: "diagram-remote",
    pr: { ...demo.pr, number: 827 },
    findings: [{ ...demo.findings[0], body: [{ type: "diagram", format: "mermaid", source }] }],
  };
  const offMachine: string[] = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return route.continue();
    offMachine.push(url.href);
    return route.fulfill({ status: 204 });
  });
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  const response = await page.goto("/?pr=example/demo/827&dryRun=1");
  const csp = response?.headers()["content-security-policy"] ?? "";
  for (const directive of ["img-src 'self' data: blob:", "media-src 'none'", "object-src 'none'", "frame-src 'none'"])
    expect.soft(csp).toContain(directive);
  const diagram = page.locator(".mermaid-svg > svg");
  await expect(diagram).toContainText("styled");
  await page.waitForLoadState("networkidle");
  expect.soft(offMachine).toEqual([]);
  await expect(diagram.locator('img, [style*="url("]')).toHaveCount(0);
});
