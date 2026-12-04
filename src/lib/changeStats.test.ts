import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeChanges } from "./changeStats.ts";

test("PR counts separate implementation, tests and other without losing changes", () => {
  assert.deepEqual(
    summarizeChanges([
      { filename: "src/payment.ts", additions: 12, deletions: 4 },
      { filename: "src/payment.test.ts", additions: 30, deletions: 2 },
      { filename: "tests/fixtures/payment.json", additions: 8, deletions: 1 },
      { filename: "README.md", additions: 3, deletions: 0 },
      { filename: "pnpm-lock.yaml", additions: 100, deletions: 80 },
      { filename: "vite.config.ts", additions: 1, deletions: 2 },
      { filename: "src/deleted.ts", additions: 0, deletions: 15 },
      { filename: "public/logo.png", additions: 0, deletions: 0 },
    ]),
    {
      implementation: { additions: 12, deletions: 19, files: 2 },
      tests: { additions: 38, deletions: 3, files: 2 },
      other: { additions: 104, deletions: 82, files: 4 },
    },
  );
});

test("common colocated and directory-based test conventions count as tests", () => {
  for (const filename of [
    "src/a.spec.tsx",
    "src/a.test.integration.ts",
    "src/__tests__/a.ts",
    "src/__mocks__/service.ts",
    "src/__snapshots__/a.snap",
    "test/a.rb",
    "spec/a_spec.rb",
    "e2e/login.ts",
    "cypress/support/commands.ts",
    "pkg/service_test.go",
    "test_service.py",
    "src/ServiceTest.java",
    "src/ServiceTests.cs",
    "src/ServiceSpec.kt",
    "tests\\a.ts",
    "app/src/androidTest/kotlin/com/example/LoginTest.kt",
  ]) {
    const stats = summarizeChanges([{ filename, additions: 2, deletions: 1 }]);
    assert.deepEqual(stats.tests, { additions: 2, deletions: 1, files: 1 }, filename);
  }
});

test("test-like substrings do not turn application code into tests", () => {
  const stats = summarizeChanges(
    ["src/contest.ts", "src/testing.ts", "src/specification.ts", "src/testimonials/page.tsx"].map((filename) => ({
      filename,
      additions: 1,
      deletions: 0,
    })),
  );
  assert.deepEqual(stats.implementation, { additions: 4, deletions: 0, files: 4 });
});

test("by name alone, only a Test or Spec class file in a JVM, .NET or Swift language is a test", () => {
  const names = [
    "src/Latest.kt",
    "src/Contest.java",
    "app/Fastest.swift",
    "lib/Protest.cs",
    "core/Attest.scala",
    "Views/Network/SpeedTest.cshtml",
  ];
  const stats = summarizeChanges(names.map((filename) => ({ filename, additions: 1, deletions: 0 })));
  assert.deepEqual(stats.implementation, { additions: 5, deletions: 0, files: 5 });
  assert.equal(stats.tests.files, 0);
});

test("an empty diff has explicit zero counts in each category", () => {
  assert.deepEqual(summarizeChanges([]), {
    implementation: { additions: 0, deletions: 0, files: 0 },
    tests: { additions: 0, deletions: 0, files: 0 },
    other: { additions: 0, deletions: 0, files: 0 },
  });
});
