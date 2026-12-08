// Times the inbox while GitHub is held, against a fresh server per trial:
//
//   pnpm timing:inbox [--trials 3] [--rows 12] [--port 5196] [--app <checkout>]
//
// first link: a fresh navigation to the inbox until its first PR link is visible.
// return: on a review, the click on the header's revUI button until the same
//   PR's review content is visible again, clicking its inbox title as soon as it shows.
//
// Each trial lists every PR once, with PR details never answering, opens one, then holds every GitHub read and
// waits until the inbox's refresh is due, so both journeys run with the listing,
// line counts, PR state and draft-review reads all outstanding. A journey that
// takes longer than --timeout ms is reported as such. --app serves another
// checkout (its server must honor REVUI_INBOX_TTL_MS) to measure a baseline.
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { startHeldApp, syntheticRun } from "./held-github.ts";

const { values } = parseArgs({
  options: {
    trials: { type: "string", default: "3" },
    rows: { type: "string", default: "12" },
    port: { type: "string", default: "5196" },
    timeout: { type: "string", default: "10000" },
    app: { type: "string" },
  },
});
const trials = Number(values.trials);
const rows = Number(values.rows);
const timeout = Number(values.timeout);
const FINDING = "The retry loop makes one extra attempt";

const browser = await chromium.launch();
const results: Array<{ firstLink: number | null; reopen: number | null }> = [];
try {
  for (let trial = 1; trial <= trials; trial++) {
    const app = await startHeldApp({ port: Number(values.port), appDir: values.app });
    try {
      const prs = Array.from({ length: rows }, (_, i) => ({
        repo: `example/repo-${i % 2 === 0 ? "a" : "b"}`,
        number: i + 1,
        title: `Timed PR ${i + 1}`,
      }));
      for (const p of prs) await app.publish(await syntheticRun(`${p.repo}/${p.number}`, p.title));
      for (const repo of ["example/repo-a", "example/repo-b"])
        app.gh.list(
          repo,
          prs
            .filter((p) => p.repo === repo)
            .map((p) => ({ number: p.number, title: p.title, headSha: "b".repeat(40) })),
        );
      const target = prs[0];
      // PR details (line counts, state, draft review) never answer, as when GitHub
      // stalls; the server keeps sharing those outstanding reads.
      app.gh.hold("pr ");
      const context = await browser.newContext({ baseURL: app.origin });
      const page = await context.newPage();
      await page.goto("/", { waitUntil: "commit" });
      await page.getByRole("link", { name: target.title, exact: true }).waitFor();
      await page.waitForFunction(() => !document.body.textContent?.includes("Checking GitHub"));

      // From here every GitHub read waits, and the next inbox read starts a held refresh.
      app.gh.hold("");
      await page.goto(`/?pr=${target.repo}/${target.number}`, { waitUntil: "commit" });
      await page.getByText(FINDING).first().waitFor();
      await page.waitForTimeout(app.ttlMs);

      const fresh = await context.newPage();
      let start = performance.now();
      const firstLink = await fresh
        .goto("/", { waitUntil: "commit" })
        .then(() => fresh.locator('a[href^="?pr="]').first().waitFor({ timeout }))
        .then(
          () => Math.round(performance.now() - start),
          () => null,
        );
      await fresh.close();

      start = performance.now();
      const reopen = await page
        .getByRole("button", { name: /^revUI/ })
        .click()
        .then(() => page.getByRole("link", { name: target.title, exact: true }).click({ timeout }))
        .then(() => page.getByText(FINDING).first().waitFor({ timeout }))
        .then(
          () => Math.round(performance.now() - start),
          () => null,
        );
      if (app.gh.waiting("list") === 0) throw new Error("The inbox listing was not held during the trial.");
      results.push({ firstLink, reopen });
      console.log(`trial ${trial}: first link ${show(firstLink)}, return to reopened review ${show(reopen)}`);
      await context.close();
    } finally {
      await app.stop();
    }
  }
} finally {
  await browser.close();
}

function show(ms: number | null) {
  return ms === null ? `over ${timeout} ms` : `${ms} ms`;
}
function median(xs: Array<number | null>) {
  const sorted = xs.map((x) => x ?? Infinity).sort((a, b) => a - b);
  const m = sorted[Math.floor((sorted.length - 1) / 2)];
  return show(Number.isFinite(m) ? m : null);
}
console.log(
  `median of ${trials} (${rows} rows, GitHub held): first link ${median(results.map((r) => r.firstLink))}, return ${median(results.map((r) => r.reopen))}`,
);
