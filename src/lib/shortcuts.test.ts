// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { isEditableTarget, resolveShortcut } from "./shortcuts.ts";

test("maps each bare letter to its action, case-insensitively", () => {
  assert.equal(resolveShortcut({ key: "a" }, false), "accept");
  assert.equal(resolveShortcut({ key: "A" }, false), "accept");
  assert.equal(resolveShortcut({ key: "x" }, false), "omit");
  assert.equal(resolveShortcut({ key: "e" }, false), "modify");
  assert.equal(resolveShortcut({ key: "f" }, false), "feedback");
  assert.equal(resolveShortcut({ key: "i" }, false), null);
  assert.equal(resolveShortcut({ key: "d" }, false), "expand");
  assert.equal(resolveShortcut({ key: "j" }, false), "next");
  assert.equal(resolveShortcut({ key: "k" }, false), "prev");
  assert.equal(resolveShortcut({ key: "h" }, false), "home");
  assert.equal(resolveShortcut({ key: "?" }, false), "help");
});

test("left and right arrows step through the PR stack", () => {
  assert.equal(resolveShortcut({ key: "ArrowRight" }, false), "nextPr");
  assert.equal(resolveShortcut({ key: "ArrowLeft" }, false), "prevPr");
  assert.equal(resolveShortcut({ key: "ArrowUp" }, false), null);
  assert.equal(resolveShortcut({ key: "ArrowDown" }, false), null);
});

test("unmapped keys are not shortcuts", () => {
  assert.equal(resolveShortcut({ key: "o" }, false), null);
  assert.equal(resolveShortcut({ key: "O" }, false), null);
  assert.equal(resolveShortcut({ key: "b" }, false), null);
  assert.equal(resolveShortcut({ key: "m" }, false), null);
  assert.equal(resolveShortcut({ key: "Enter" }, false), null);
  assert.equal(resolveShortcut({ key: "Escape" }, false), null);
});

test("editable focus suppresses every shortcut so typing wins", () => {
  assert.equal(resolveShortcut({ key: "a" }, true), null);
  assert.equal(resolveShortcut({ key: "h" }, true), null);
  assert.equal(resolveShortcut({ key: "ArrowRight" }, true), null);
  assert.equal(resolveShortcut({ key: "ArrowLeft" }, true), null);
});

test("held modifiers pass through to the browser/OS", () => {
  assert.equal(resolveShortcut({ key: "a", metaKey: true }, false), null);
  assert.equal(resolveShortcut({ key: "a", ctrlKey: true }, false), null);
  assert.equal(resolveShortcut({ key: "a", altKey: true }, false), null);
  assert.equal(resolveShortcut({ key: "ArrowLeft", altKey: true }, false), null);
  assert.equal(resolveShortcut({ key: "ArrowRight", metaKey: true }, false), null);
});

test("Cmd+B toggles the sidebar, even while a text field has focus", () => {
  assert.equal(resolveShortcut({ key: "b", metaKey: true }, false), "sidebar");
  assert.equal(resolveShortcut({ key: "B", metaKey: true }, false), "sidebar");
  assert.equal(resolveShortcut({ key: "b", metaKey: true }, true), "sidebar");
});

test("Ctrl+B, Cmd+Shift+B, Cmd+Alt+B and plain b are not shortcuts", () => {
  assert.equal(resolveShortcut({ key: "b", ctrlKey: true }, false), null);
  assert.equal(resolveShortcut({ key: "b", ctrlKey: true }, true), null);
  assert.equal(resolveShortcut({ key: "b", metaKey: true, ctrlKey: true }, false), null);
  assert.equal(resolveShortcut({ key: "B", metaKey: true, shiftKey: true }, false), null);
  assert.equal(resolveShortcut({ key: "b", metaKey: true, altKey: true }, false), null);
  assert.equal(resolveShortcut({ key: "b" }, false), null);
  assert.equal(resolveShortcut({ key: "b" }, true), null);
});

test("isEditableTarget spots inputs, textareas, contentEditable, and nothing else", () => {
  assert.equal(isEditableTarget({ tagName: "SELECT" }), true);
  assert.equal(isEditableTarget({ tagName: "INPUT" }), true);
  assert.equal(isEditableTarget({ tagName: "TEXTAREA" }), true);
  assert.equal(isEditableTarget({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isEditableTarget({ tagName: "DIV" }), false);
  assert.equal(isEditableTarget({ tagName: "BUTTON" }), false);
  assert.equal(isEditableTarget(null), false);
});
