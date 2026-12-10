# revUI

A side panel listing the open PRs in your revUI inbox, filtered to the ones checked out in the tab or space you're looking at. Each row shows where its review stands, and clicking it opens the PR in revUI.

## What you see

- **Header**, 48px tall with a bottom border: "revUI" (14px, semibold), a bordered "N open" count, then a three-way filter **Tab | Space | All** (11.5px; the selected one on `theme().raised`), a ↗ that opens the revUI inbox, and ↻ to refresh, which shows a spinning `spinner.svg` while loading.
- **List**: PRs grouped under an `owner/repo` heading (11.5px, muted). Each row has:
  - the PR title (truncated);
  - a second line in 11.5px: `#number`, the head branch, "· review requested" in `theme().working` when your review is requested, and "· accepted/findings accepted" once revUI has findings;
  - a state label on the right: "not reviewed" (dim), "stale · N new" (`blocked`) when commits landed since the review, "unsubmitted" (`working`), or "up to date" (`ansi2`).
- **Empty state**: "Loading…", "No open PRs in revUI.", "No PR for <branches>.", "This tab/space has no git checkout.", or in `blocked` color, "revUI not reachable at http://localhost:5173".

## How it behaves

- **Tab** lists PRs checked out in the shown tab's panes, **Space** in any pane of the shown space (the default), and **All** lists every inbox row. A PR matches when a pane is on its head branch, or its HEAD is the PR's head commit, so a detached checkout of a PR still matches.
- The filter choice is shared across copies and persists (`shared("revui.scope")`).
- It refreshes every 60s and on ↻. The last result is kept in `shared("revui.rows")`, so a reopened panel draws instantly.
- Clicking a row opens `http://localhost:5173/?pr=owner/repo/number` in the browser; ↗ opens the inbox.

## Built from

- One mod, `mods/revui/` (`main.js`, `mod.json`, `spinner.svg`, `icon.svg`), docked right at 360px the first time Herdr sees it. `icon.svg` is the revUI robot mark (one color, `currentColor`) for a tab bar or panel switcher to draw with `svg("mods/revui/icon.svg")`.
- `herdr`: `spaces()`, `panes()` (each pane's `tab`, `branch` and `cwd`), `theme()`, `shared`/`setShared`, and `exec` to run `git rev-parse HEAD` in every pane's folder on each refresh.
- Network: `fetch("http://localhost:5173/api/inbox")`, revUI's inbox API. revUI answers before GitHub does, so while any entry in `repos[]` has `state: "checking"`, it asks again with `?since=<version>` and keeps the last rows until none is checking. It reads `rows[]` with `owner`, `repo`, `number`, `title`, `headRefName`, `headSha`, `reviewed`, `pending`, `commitsSinceReview`, `findings`, `accepted` and `requested`.

## Watch out

- It needs revUI running on `localhost:5173` (`pnpm dev` in the revUI repo). The address is a constant at the top of `main.js`.
- "review requested" needs a revUI that sends `requested` on inbox rows. Older revUI just never shows it.
- Matching is by branch name or commit, not repo, so two repos with the same branch name in one space both match.
- SVGs must be real files: Herdr draws nothing for an SVG reached through a symlink (e.g. a dotfiles-managed copy).
- `git rev-parse` runs once per pane folder on each refresh. Pane SHAs only update on refresh, so after a checkout press ↻.

## Done when

- With revUI running, **All** lists the same PRs as the revUI inbox, grouped by repo.
- In a tab whose terminal is on a PR's head branch, or detached at its head commit, **Tab** lists that PR.
- Clicking a row opens that PR in revUI in the browser.
- With revUI stopped, the panel says "revUI not reachable at http://localhost:5173".
