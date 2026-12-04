import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { badgeMarkdown } from "./effectiveComment.ts";
import { importTsx } from "./importTsx.ts";
import type { PullpoLabel } from "../types.ts";

const { ShieldsBadge } = await importTsx<typeof import("../components/SuggestedComment.tsx")>(
  new URL("../components/SuggestedComment.tsx", import.meta.url),
);

const colors: Record<PullpoLabel, string> = {
  praise: "#28A745",
  nitpick: "#F59E0B",
  suggestion: "#3B82F6",
  todo: "#E879F9",
  issue: "#EF4444",
  question: "#8B5CF6",
};
for (const label of Object.keys(colors) as PullpoLabel[]) {
  for (const blocking of [true, false, null]) {
    test(`ShieldsBadge matches posted markdown: ${label}, blocking=${blocking}`, () => {
      const html = renderToStaticMarkup(createElement(ShieldsBadge, { label, blocking }));
      const segments = [...html.matchAll(/background-color:(#[0-9A-F]+)[^"]*">([^<]+)<\/span>/g)].map((m) => ({
        color: m[1],
        text: m[2],
      }));
      const markdown = badgeMarkdown(label, blocking);
      const imageUrl = new URL(markdown.match(/\]\((https:\/\/img\.shields\.io\/[^)]+)\)/)![1]);
      const detail = blocking ? "blocking" : "non-blocking";
      const expected = [{ color: colors[label], text: label }];
      if (label === "issue") expected.push({ color: blocking ? "#374151" : "#9CA3AF", text: detail });
      assert.deepEqual(segments, expected);
      if (label === "issue") {
        assert.equal(imageUrl.searchParams.get("labelColor"), segments[0].color.slice(1));
        assert.equal(
          imageUrl.pathname,
          `/badge/issue-${segments[1].text.replaceAll("-", "--")}-${segments[1].color.slice(1)}`,
        );
        assert.ok(markdown.includes(`[![issue(${detail})]`));
        assert.ok(markdown.endsWith(`(https://pullpo.io/cc?l=issue&d=${detail})`));
      } else {
        assert.equal(imageUrl.pathname, `/badge/${segments[0].text}-${segments[0].color.slice(1)}`);
        assert.ok(markdown.startsWith(`[![${label}]`));
        assert.ok(markdown.endsWith(`(https://pullpo.io/cc?l=${label})`));
      }
    });
  }
}
