import { test, expect, type APIRequestContext } from "@playwright/test";
import type { Verdict } from "../../src/types";
import { readFileSync } from "node:fs";
const demo = JSON.parse(readFileSync(new URL("../../fixtures/demo.findings.json", import.meta.url), "utf8"));

test("in-card classification edits persist and reach the actual dry-run GitHub payload", async ({ page, request }) => {
  const doc = structuredClone(demo);
  doc.pr.number = 810;
  doc.runId = "comment-edit";
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  await page.goto("/?pr=example/demo/810&dryRun=1");
  await expect(page).toHaveTitle("revUI - demo#810");
  await expect(page.getByRole("checkbox", { name: /Implement/ })).toHaveCount(0);
  await page.keyboard.press("i");
  await expect(page.getByRole("button", { name: /^Accept/ })).toBeVisible();
  await page.getByRole("button", { name: /^Edit/ }).click();
  await expect(page.getByRole("textbox", { name: "Edit suggested comment" })).toHaveCount(1);
  await page.getByLabel("Comment type").selectOption("question");
  await expect(page.getByLabel("Blocking", { exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("tabpanel")).toContainText("Could we use i < attempts?");
  await page.getByRole("button", { name: "Update comment", exact: true }).click();
  await expectSavedVerdicts(request, 810, {
    [doc.findings[0].id]: {
      decision: "modify",
      finalComment: doc.findings[0].suggestedComment.body,
      original: doc.findings[0].suggestedComment.body,
      commentLabel: "question",
      commentBlocking: null,
    },
  });
  await page.reload();
  await page.getByRole("button", { name: /^Edit/ }).click();
  await expect(page.getByLabel("Comment type")).toHaveValue("question");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: /^Dry-run submit/ }).click();
  const submitted = page.waitForResponse((r) => r.url().endsWith("/api/submit"));
  await page.getByRole("button", { name: /^Confirm 1 comment$/ }).click();
  const result = await (await submitted).json();
  expect(result.payload.comments[0].body).toBe(
    "[![question](https://img.shields.io/badge/question-8B5CF6)](https://pullpo.io/cc?l=question)\n\n" +
      doc.findings[0].suggestedComment.body +
      `\n\n<!-- revui finding=${doc.findings[0].id} run=${doc.runId} -->`,
  );
  const loaded = await (await request.get("/api/findings?pr=example/demo/810")).json();
  expect(loaded.verdicts[doc.findings[0].id]).toMatchObject({
    decision: "modify",
    commentLabel: "question",
    commentBlocking: null,
  });
  expect(loaded.doc.findings[0].suggestedComment).toEqual(doc.findings[0].suggestedComment);
});

async function publish(request, number: number, count = 1) {
  const doc = structuredClone(demo);
  doc.pr.number = number;
  doc.runId = `edit-${number}`;
  doc.findings = Array.from({ length: count }, (_, i) => ({
    ...structuredClone(demo.findings[0]),
    id: `F${i + 1}`,
    title: `Finding ${i + 1}`,
  }));
  for (const finding of doc.findings) {
    finding.blocking = true;
    finding.suggestedComment.blocking = true;
  }
  expect((await request.post("/api/run", { data: doc })).ok()).toBeTruthy();
  return doc;
}
// A response from an earlier debounced save can arrive after the next action.
// Wait for the exact persisted state that reload/submission will actually read.
async function expectSavedVerdicts(request: APIRequestContext, number: number, verdicts: Record<string, Verdict>) {
  await expect
    .poll(async () => {
      const response = await request.get(`/api/findings?pr=example/demo/${number}`);
      expect(response.ok()).toBeTruthy();
      return (await response.json()).verdicts;
    })
    .toEqual(verdicts);
}

test("Markdown, cancel, re-edit, metadata-only edits and undo retain their semantics", async ({ page, request }) => {
  const doc = await publish(request, 811);
  await page.goto("/?pr=example/demo/811");
  await page.getByRole("button", { name: /^Edit/ }).click();
  await page.getByLabel("Blocking", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Update comment", exact: true }).click();
  const modified: Verdict = {
    decision: "modify",
    finalComment: doc.findings[0].suggestedComment.body,
    original: doc.findings[0].suggestedComment.body,
    commentLabel: "issue",
    commentBlocking: false,
  };
  await expectSavedVerdicts(request, 811, { F1: modified });
  let loaded = await (await request.get("/api/findings?pr=example/demo/811")).json();
  expect(loaded.verdicts.F1).toMatchObject({ decision: "modify", commentLabel: "issue", commentBlocking: false });
  await page.getByRole("button", { name: /^Edit/ }).click();
  const editor = page.getByRole("textbox", { name: "Edit suggested comment" });
  await expect(editor).toBeFocused();
  await editor.fill("discard me");
  await page.getByLabel("Comment type").selectOption("nitpick");
  await editor.press("Escape");
  await page.getByRole("button", { name: /^Edit/ }).click();
  await expect(editor).toHaveValue(doc.findings[0].suggestedComment.body);
  await expect(page.getByLabel("Comment type")).toHaveValue("issue");
  await expect(page.getByLabel("Blocking", { exact: true })).not.toBeChecked();
  const markdown =
    "A long **comment**.\n\n" + "Details.\n".repeat(12) + "\n```suggestion\nfor (let i = 0; i < attempts; i++) {\n```";
  await editor.fill(markdown);
  await editor.press("Shift+Enter");
  await expect(editor).toHaveValue(markdown + "\n");
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(
    page.getByRole("tabpanel").getByText("for (let i = 0; i < attempts; i++) {", { exact: true }),
  ).toBeVisible();
  // Letter shortcuts must also yield while a preview tab owns focus.
  await page.getByRole("tab", { name: "Preview", exact: true }).press("x");
  await expect(page.getByRole("button", { name: "Update comment", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Write", exact: true }).click();
  await editor.press("Enter");
  await expectSavedVerdicts(request, 811, { F1: { ...modified, finalComment: markdown + "\n" } });
  await page.reload();
  await page.getByRole("button", { name: /^Edit/ }).click();
  await expect(editor).toHaveValue(markdown + "\n");
  await expect(page.getByLabel("Blocking", { exact: true })).not.toBeChecked();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "undo", exact: true }).click();
  await expectSavedVerdicts(request, 811, {});
  await page.getByRole("button", { name: /^Edit/ }).click();
  await expect(editor).toHaveValue(doc.findings[0].suggestedComment.body);
  await expect(page.getByLabel("Blocking", { exact: true })).toBeChecked();
  await editor.press("Enter");
  await expectSavedVerdicts(request, 811, { F1: { decision: "accept" } });
  loaded = await (await request.get("/api/findings?pr=example/demo/811")).json();
  expect(loaded.verdicts.F1.decision).toBe("accept");
});

test("finding navigation discards drafts; X omits and advances, O does nothing, and last finding supports undo", async ({
  page,
  request,
}) => {
  await publish(request, 812, 2);
  await page.goto("/?pr=example/demo/812");
  await page.getByRole("button", { name: /^Edit/ }).click();
  await page.getByRole("textbox").fill("xojk");
  await page.getByRole("button", { name: /Finding 2/ }).click();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await page.getByRole("button", { name: /Finding 1/ }).click();
  await page.keyboard.press("o");
  await page.keyboard.press("O");
  await page.keyboard.press("Control+x");
  await expect(page.getByRole("heading", { name: "Finding 1" })).toBeVisible();
  // X omits and advances in one press, as A does.
  await page.keyboard.press("x");
  await expect(page.getByRole("heading", { name: "Finding 2" })).toBeVisible();
  await expectSavedVerdicts(request, 812, { F1: { decision: "omit" } });
  await expect(page.getByRole("button", { name: /^Give feedback/ })).toHaveCount(0);
  await expect(page.getByPlaceholder("reason (optional)")).toHaveCount(0);
  // Back on the omitted finding, feedback is offered and X advances without changing it.
  await page.keyboard.press("k");
  await expect(page.getByRole("heading", { name: "Finding 1" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Give feedback/ })).toBeVisible();
  await page.keyboard.press("x");
  await expect(page.getByRole("heading", { name: "Finding 2" })).toBeVisible();
  await expectSavedVerdicts(request, 812, { F1: { decision: "omit" } });
  // The last finding has nothing to advance to, so it stays open.
  await page.getByRole("button", { name: /^Omit/ }).click();
  await expectSavedVerdicts(request, 812, { F1: { decision: "omit" }, F2: { decision: "omit" } });
  await expect(page.getByRole("heading", { name: "Finding 2" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Give feedback/ })).toBeVisible();
  const loaded = await (await request.get("/api/findings?pr=example/demo/812")).json();
  expect(loaded.verdicts).toEqual({ F1: { decision: "omit" }, F2: { decision: "omit" } });
  await page.getByRole("button", { name: "undo", exact: true }).click();
  await expectSavedVerdicts(request, 812, { F1: { decision: "omit" } });
  await page.keyboard.press("X");
  await expectSavedVerdicts(request, 812, { F1: { decision: "omit" }, F2: { decision: "omit" } });
  await page.goto("/");
  await expect(page).toHaveTitle("revUI");
  await page.goto("/?pr=example/missing/999");
  await expect(page.getByText("Couldn't load findings")).toBeVisible();
  await expect(page).toHaveTitle("revUI");
});

test("Enter saves and advances; Escape cancels without saving", async ({ page, request }) => {
  const doc = await publish(request, 813, 2);
  await page.goto("/?pr=example/demo/813");
  await page.getByRole("button", { name: /^Edit/ }).click();
  const editor = page.getByRole("textbox", { name: "Edit suggested comment" });
  await editor.fill("Updated comment");
  await editor.press("Enter");
  await expect(page.getByRole("heading", { name: "Finding 2" })).toBeVisible();
  const verdicts = {
    F1: {
      decision: "modify" as const,
      finalComment: "Updated comment",
      original: doc.findings[0].suggestedComment.body,
      commentLabel: "issue" as const,
      commentBlocking: true,
    },
  };
  await expectSavedVerdicts(request, 813, verdicts);
  await page.getByRole("button", { name: /^Edit/ }).click();
  await editor.fill("Discard this");
  await editor.press("Escape");
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Finding 2" })).toBeVisible();
  await expectSavedVerdicts(request, 813, verdicts);
  await page.getByRole("button", { name: /^Accept/ }).click();
  await expectSavedVerdicts(request, 813, { ...verdicts, F2: { decision: "accept" } });
});

test("Bold is one native undo step and quote/list only add a newline mid-line", async ({ page, request }) => {
  await publish(request, 814);
  await page.goto("/?pr=example/demo/814");
  await page.getByRole("button", { name: /^Edit/ }).click();
  const editor = page.getByRole("textbox", { name: "Edit suggested comment" });
  await editor.fill("first\nsecond");
  await editor.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 5));
  await page.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(editor).toHaveValue("**first**\nsecond");
  await editor.press("ControlOrMeta+z");
  await expect(editor).toHaveValue("first\nsecond");
  // Preview reads React state, proving undo updated the draft as well as the DOM.
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("tabpanel").locator("strong")).toHaveCount(0);
  await page.getByRole("tab", { name: "Write", exact: true }).click();
  for (const [name, marker] of [
    ["Quote", "> "],
    ["Bulleted list", "- "],
  ]) {
    for (const caret of [0, 6, 3]) {
      await editor.fill("first\nsecond");
      await editor.evaluate((el: HTMLTextAreaElement, at) => el.setSelectionRange(at, at), caret);
      await page.getByRole("button", { name, exact: true }).click();
      const text = "first\nsecond";
      const insertion = (caret === 3 ? "\n" : "") + marker;
      await expect(editor).toHaveValue(text.slice(0, caret) + insertion + text.slice(caret));
    }
  }
});

test("omission feedback persists, advances, and can be edited or canceled", async ({ page, request }) => {
  await publish(request, 815, 2);
  await page.goto("/?pr=example/demo/815");
  await page.getByRole("button", { name: /^Omit/ }).click();
  await expect(page.getByRole("heading", { name: "Finding 2" })).toBeVisible();
  await page.keyboard.press("k");
  await expect(page.getByRole("heading", { name: "Finding 1" })).toBeVisible();
  await page.getByRole("button", { name: /^Give feedback/ }).click();
  const feedback = page.getByRole("textbox", { name: "Why omit this finding? (optional)" });
  await expect(feedback).toBeFocused();
  await feedback.press("x");
  await expect(feedback).toHaveValue("x");
  await feedback.fill("Already handled by validation");
  await page.getByRole("button", { name: "Save feedback & next", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Finding 2" })).toBeVisible();
  await expectSavedVerdicts(request, 815, { F1: { decision: "omit", reason: "Already handled by validation" } });
  await page.reload();
  await page.getByRole("button", { name: /^Edit feedback/ }).click();
  await expect(feedback).toHaveValue("Already handled by validation");
  await feedback.fill("Discard this");
  await feedback.press("Escape");
  await page.keyboard.press("x");
  await expect(page.getByRole("heading", { name: "Finding 2" })).toBeVisible();
  await expectSavedVerdicts(request, 815, { F1: { decision: "omit", reason: "Already handled by validation" } });
});

test("F opens omission feedback; Shift+Enter adds a line and Enter saves", async ({ page, request }) => {
  await publish(request, 816, 2);
  await page.goto("/?pr=example/demo/816");
  await expect(page.getByRole("heading", { name: "Finding 1" })).toBeVisible();
  await page.keyboard.press("f");
  const feedback = page.getByRole("textbox", { name: "Why omit this finding? (optional)" });
  await expect(feedback).toBeFocused();
  await feedback.pressSequentially("one");
  await feedback.press("Shift+Enter");
  await feedback.pressSequentially("two");
  await feedback.press("Enter");
  await expect(page.getByRole("heading", { name: "Finding 2" })).toBeVisible();
  await expectSavedVerdicts(request, 816, { F1: { decision: "omit", reason: "one\ntwo" } });
});
