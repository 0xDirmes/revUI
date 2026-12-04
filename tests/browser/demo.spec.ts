import { test, expect } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";

let server: ChildProcess;
let mixedUrl: string;
let emptyUrl: string;
let dataDir: string;

test.beforeAll(async () => {
  server = spawn(process.execPath, ["scripts/demo.mjs", "--port", "5199"], { stdio: ["ignore", "pipe", "pipe"] });
  await new Promise<void>((resolve, reject) => {
    let output = "";
    const timeout = setTimeout(() => reject(new Error(`Demo did not start: ${output}`)), 20_000);
    server.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    server.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`Demo exited (${code}): ${output}`));
    });
    server.stderr!.on("data", (chunk) => {
      output += chunk;
    });
    server.stdout!.on("data", (chunk) => {
      output += chunk;
      const mixed = output.match(/Mixed findings: (http:\/\/\S+)/);
      const empty = output.match(/No findings: (http:\/\/\S+)/);
      const data = output.match(/Data: ([^\r\n]+)/);
      if (mixed && empty && data) {
        [mixedUrl, emptyUrl] = [mixed[1], empty[1]];
        dataDir = data[1];
        clearTimeout(timeout);
        resolve();
      }
    });
  });
});

test.afterAll(async () => {
  if (server?.exitCode === null && server.signalCode === null) {
    const stopped = once(server, "exit");
    server.kill("SIGTERM");
    const [code] = await stopped;
    expect([0, 143]).toContain(code);
    if (dataDir) expect(existsSync(dataDir)).toBe(false);
  }
});

test("one command opens a synthetic PR overview with mixed findings", async ({ page }) => {
  await page.goto(mixedUrl);
  await expect(page.getByRole("heading", { name: "Add configurable retry limits", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Review summary", exact: true })).toHaveText(
    /3 findings · 1 blocking · 2 non-blocking/,
  );
  await page.getByRole("button", { name: "Review 3 findings", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "The retry loop makes one extra attempt", exact: true }),
  ).toBeVisible();
});

test("the empty overview can be approved through the real backend without GitHub credentials", async ({ page }) => {
  await page.goto(emptyUrl);
  await expect(page.getByRole("region", { name: "Review summary", exact: true })).toHaveText(
    /0 findings · 0 blocking · 0 non-blocking/,
  );
  await page.getByRole("radio", { name: /^Approve/ }).click();
  await page.getByRole("button", { name: "Dry-run approve", exact: true }).click();
  await expect(page.getByText("Logs the payload to the server console — nothing is posted.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: "Confirm approval", exact: true })).toHaveCount(0);
  await page.getByRole("radio", { name: /^Approve/ }).click();
  await page.getByRole("button", { name: "Dry-run approve", exact: true }).click();
  const submitted = page.waitForResponse((response) => response.url().endsWith("/api/submit"));
  await page.getByRole("button", { name: "Confirm approval", exact: true }).click();
  const response = await submitted;
  expect(response.ok()).toBeTruthy();
  expect(await response.json()).toMatchObject({ event: "APPROVE", dryRun: true, posted: 0 });
  await expect(
    page.getByText("Dry run — approval and 0 comments logged to the server console.", { exact: true }),
  ).toBeVisible();
});

test("the demo enforces dry run even when a client requests a real approval", async ({ request }) => {
  const origin = new URL(emptyUrl).origin;
  const response = await request.post(`${origin}/api/submit`, {
    data: { prKey: "example/demo/2", runId: "demo-empty", verdicts: {}, event: "APPROVE", dryRun: false },
  });
  expect(response.ok()).toBeTruthy();
  expect(await response.json()).toMatchObject({ event: "APPROVE", dryRun: true, posted: 0, url: null });
});
