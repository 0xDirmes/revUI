import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const DARK_CANVAS = "rgb(13, 17, 23)";
const LIGHT_CANVAS = "rgb(255, 255, 255)";

function themeState(page: Page) {
  return page.evaluate(() => ({
    light: document.documentElement.classList.contains("light"),
    dark: document.documentElement.classList.contains("dark"),
    stored: localStorage.getItem("revui.theme"),
    canvas: getComputedStyle(document.body).backgroundColor,
    scheme: getComputedStyle(document.documentElement).colorScheme,
  }));
}

function rgb(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

test("the review opens dark whatever the system prefers; the Theme control switches, remembers and follows the system", async ({
  page,
  request,
}) => {
  // GIVEN: a published review and a system that prefers light.
  const doc = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));
  doc.pr.number = 14020;
  doc.runId = "theme";
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/?pr=example/demo/14020");
  await expect(page.getByRole("heading", { name: doc.findings[0].title })).toBeVisible();
  // THEN: the shipped dark look, with nothing stored.
  expect(await themeState(page)).toEqual({
    light: false,
    dark: true,
    stored: null,
    canvas: DARK_CANVAS,
    scheme: "dark",
  });
  const control = page.getByRole("banner").getByRole("group", { name: "Theme" });
  await expect(control.getByRole("button", { name: "Dark", pressed: true })).toBeVisible();
  const token = page.locator(".code-wrap .shiki span[style*='--shiki-light']").first();
  const darkColor = await token.evaluate((el: HTMLElement) => el.style.color);
  await expect(token).toHaveCSS("color", darkColor);

  // WHEN: Light is picked.
  await control.getByRole("button", { name: "Light" }).click();
  // THEN: the page, the code colors and the stored pick are light.
  expect(await themeState(page)).toEqual({
    light: true,
    dark: false,
    stored: "light",
    canvas: LIGHT_CANVAS,
    scheme: "light",
  });
  await expect(control.getByRole("button", { name: "Light", pressed: true })).toBeVisible();
  const lightColor = await token.evaluate((el: HTMLElement) => el.style.getPropertyValue("--shiki-light").trim());
  expect(lightColor).not.toBe("");
  await expect(token).toHaveCSS("color", rgb(lightColor));

  // WHEN: the page reloads.
  await page.reload();
  await expect(page.getByRole("heading", { name: doc.findings[0].title })).toBeVisible();
  // THEN: the pick holds.
  expect(await themeState(page)).toMatchObject({ light: true, dark: false, stored: "light", canvas: LIGHT_CANVAS });

  // WHEN: System is picked, and the system then flips to dark.
  await control.getByRole("button", { name: "System" }).click();
  expect(await themeState(page)).toMatchObject({ light: true, stored: "system", canvas: LIGHT_CANVAS });
  await page.emulateMedia({ colorScheme: "dark" });
  // THEN: the page follows without a reload, and the pick stays System.
  await expect
    .poll(() => themeState(page))
    .toMatchObject({ light: false, dark: true, stored: "system", canvas: DARK_CANVAS });

  // WHEN: Dark is picked and the page reloads on a light system.
  await control.getByRole("button", { name: "Dark" }).click();
  await page.emulateMedia({ colorScheme: "light" });
  await page.reload();
  await expect(page.getByRole("heading", { name: doc.findings[0].title })).toBeVisible();
  // THEN: dark holds against the system.
  expect(await themeState(page)).toMatchObject({ light: false, dark: true, stored: "dark", canvas: DARK_CANVAS });
});

test("the inbox carries the same control and a stored pick applies before React mounts", async ({ page }) => {
  // GIVEN: a stored light pick and an inbox with one row.
  await page.addInitScript(() => localStorage.setItem("revui.theme", "light"));
  const row = {
    prKey: "example/demo/1",
    owner: "example",
    repo: "demo",
    number: 1,
    title: "Review 1",
    url: "https://github.com/example/demo/pull/1",
    author: "reviewer",
    updatedAt: "2026-01-01",
    baseRefName: "main",
    headRefName: "b1",
    headRepository: "example/demo",
    reviewed: true,
    pending: false,
    commitsSinceReview: 0,
    findings: 3,
    accepted: 1,
    omitted: 1,
  };
  await page.route("**/api/inbox", (route) => route.fulfill({ json: { rows: [row], scopedRepos: 1, stale: false } }));
  // WHEN: the inbox opens.
  await page.goto("/", { waitUntil: "commit" });
  // THEN: the html class is already light before the app renders, and the Top bar control shows the pick.
  await expect.poll(() => page.evaluate(() => document.documentElement.className)).toBe("light");
  const control = page.getByRole("banner").getByRole("group", { name: "Theme" });
  await expect(control.getByRole("button", { name: "Light", pressed: true })).toBeVisible();
  expect(await themeState(page)).toMatchObject({ light: true, dark: false, stored: "light", canvas: LIGHT_CANVAS });
});
