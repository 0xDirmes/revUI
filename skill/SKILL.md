---
name: jordi-review-ui
description: Produce a cross-harness Jordi review for revUI. Runs the shared finder and verification flow, then emits validated findings for revUI instead of walking them in chat. Use when the user says "jordi-review-ui", "/jordi-review-ui", "review <PR> into revUI", or "produce findings for revUI".
---

# Jordi's Review → revUI producer

Same review pass as `/jordi-review`, with one difference: instead of walking findings one at a time in chat, this writes a `findings.json` that the **revUI** app renders. Jordi then accepts/modifies/omits in revUI and posts the pending review from there.

## When to use

- User says "jordi-review-ui", "/jordi-review-ui", "review <PR> into revUI", "produce findings for revUI".
- Reviews **GitHub PRs only** (same as `/jordi-review`).

## How it relates to /jordi-review

With no human or revUI server in the session (a factory, CI, `claude -p`), also read [machine-mode.md](machine-mode.md). It replaces the routing, server, and hand-off steps.

Read the shared routing policy at `~/.agents/skills/jordi-review-workflow/routing.md` before setup or dispatch. It owns Fable/Astra coordination, Conductor dispatch, and OpenUsage admission, overriding inherited model tiers. An already routed Opus session executes this producer without spawning another copy of itself.

**Review agent models come from [intensity.md](intensity.md)**: `low`, `medium` (default) or `high`, passed as `/jordi-review-ui <PR> [low|medium|high]`. Read it before dispatching any finder or verifier.

**Choose the review scope before dispatch.** Initial reviews use the full parent pipeline. When reviewing fixes or when a prior run exists for this PR, read [post-fix-review.md](post-fix-review.md). Its evidence-reuse, lens-selection, completion, and publication rules override the fresh-run requirements here and in the parent, including mandatory full fan-out and comment-cleanup dispatch. Each invocation reviews one pinned revision; a new conversational turn does not restart review.

Steps 1–6 come from `/jordi-review`, with the augmentations below. Do not reimplement them. Resolve the installed `jordi-review` skill from the current harness:

- Codex: `~/.agents/skills/jordi-review`
- Claude Code: `~/.claude/skills/jordi-review`

Both paths point to the same canonical directory. Read its `SKILL.md` and `harness-adapters.md` completely, select the adapter from the available delegation tools, then execute parent steps **1 through 6** with those augmentations:

1. Resolve the PR + grab the diff.
2. Launch the reviewer fan-out in parallel.
3. Brief each agent (cold start, findings only, praise on someone else's PR).
4. Synthesize raw findings (dedupe, assign stable `F<n>` ids).
4b. Gate the raw claims on materiality, before any verifier is spent.
5. Verify the survivors in one batched clean subagent that **quotes the code** per finding and writes its full output to `<artifactDir>/verifier.md`.
6. Reconcile verdicts: drop disproven, promote/demote on the verifier's severity, re-gate anything it reframed, order the survivors.

Then **replace step 7's chat walk** with step 7′ below (emit `findings.json`), subject to the re-review publication checkpoint. Parent step 8 and step 9's posting/tone work do not apply. **Before snapshot cleanup**, once the ledger is written, POST `{"prKey":"<owner>/<repo>/<number>","runId":"<runId>","dir":"<artifactDir>"}` to `http://localhost:5173/api/run-artifacts` and require `"ok":true`, so revUI keeps the write-ups. **Run the comment-cleanup agent on initial reviews and when selected on re-review.** Its output is emitted as `beforeAfter` findings (see step 7″), not walked in chat.

Consult the same `calibration.md` (the materiality gate) and the Pullpo labels table — the producer emits the same badges (embedded below for the JSON).

## Step 1, augmented — hand the `patterns` lens the repository's checklist

Read the snapshot's agent instructions (`AGENTS.md`, `CLAUDE.md`, `CODING_STANDARDS.md`) and the documents they point to. Record those paths in the `patterns` brief. End the `patterns` artifact with a table: rule (quoted or cited), disposition (compliant, violated with `file:line`, not applicable), location. Include this table in the ledger (parent step 9).

A violation of a written rule clears the step-4b gate like a CI-enforced rule; cite the rule. Preferences the checklist does not state remain taste.

## Step 2, augmented — run deterministic checks before the fan-out

Against `headPath`, run the repository's configured lint and typecheck commands without auto-fix, and run `~/.agents/skills/jordi-review/checks/conventions.py all --head <headPath> --diff <diffPath>` (resolve `~/.claude/skills/jordi-review` on Claude Code; same directory). Record each command, exit status and raw output under `<artifactDir>/tools/`.

On re-review, apply the post-fix procedure's equivalence checks before reusing these results. Changed or uncertain inputs require fresh execution; report reused results with their original execution identity.

Each violation introduced by the diff and each script record enters step 4 as a `tool:<name>` claim with `firstEvidence`, gated and verified like lens output. A missing command is `not configured`; a failed command is a coverage gap, not a clean result. An empty array is a completed check.

## Step 5, augmented — quote the off-diff trust context

This is the change that makes revUI worth using. `/jordi-review`'s verifier quotes the code that *exhibits* a finding — almost always the diff hunk itself. But the fact that earns trust is often **off-diff**: the type, constant, config key, or function definition the claim's correctness depends on, in a file the diff never touched.

> Example: a verifier confirms `token.exp < now` by quoting the in-diff line. But the bug only exists because `exp` is documented *inclusive* in `token.ts` — a different file the verifier had no reason to open. Quote the in-diff line alone and `supportingEvidence` is empty exactly for the findings where off-diff context is what builds trust.

So brief the verifier to **also quote, for each finding, the off-diff definition / type / constant / config the claim depends on**, not only the in-diff line that exhibits it. Each such excerpt becomes either a `concept` block's defining code (preferred — attached to the term it explains) or a flat `supportingEvidence` entry (fallback). Keep the existing rule: every verdict still quotes code with `file:line`.

## Step 7′ — emit findings.json

### Reuse one revUI server

Before validation, probe `http://localhost:5173/api/validate` with a bounded POST of `{}`. This endpoint is validation-only: a revUI response is JSON with `ok: false` and an `issues` array for the invalid document. Reuse that server. A different response means the port's service is unverified; report it rather than starting another server.

On connection refusal, resolve the revUI repository from this installed skill's symlink and start `pnpm dev --port 5173 --strictPort` there using the harness's background-process facility. Save the process handle and log path. Probe again with a bounded readiness deadline (30 seconds). Concurrent reviewers may race to start: strict port binding lets only one win; a loser re-probes and reuses the winner. A timeout or failed readiness check is a setup failure, not permission to switch ports. Leave a healthy shared server running; stop only a failed startup process this run owns, and preserve its logs. Once ready, continue with normal contract validation below.

After triage you have an ordered list of surviving findings, each with a verdict, severity, reviewer-cited locations, and quoted evidence (in-diff + off-diff). Turn that into a `FindingsDoc` and write it.

The finders' full reasoning is not in context — it lives in `<artifactDir>/<role>.md` per parent step 3, and parent step 7 hydrates it one card at a time. Do the same here: read a survivor's artifact when you compose its `body` prose and `concept` blocks, so detail for a gated-out finding is never loaded.

Before composing the overview or finding explanations, read [explanation-tone.md](explanation-tone.md). It is the shared tone guideline for both. Apply its publication check to the completed document before validation. The sections below specify content and structure; suggested GitHub comments retain their separate author-facing tone rules.

### Resolve the `pr` block

```
gh pr view <ref> --json number,title,url
```

Derive `owner`, `repo`, and `number` by parsing the PR **url** (`https://github.com/<owner>/<repo>/pull/<number>`) — *not* `headRepository`, which is the contributor's fork on a cross-fork PR. The review posts to the base repo, and the url path is always the base repo. Take `title` and `url` from the JSON.

Copy `runId`, `baseSha`, and `headSha` from the immutable snapshot into the document root. Stamp `generatedAt` with the produce-time UTC instant: `date -u +%Y-%m-%dT%H:%M:%SZ`. Set `version` to `"0.2"`.

### Compose `overview` — the PR's story, even with no findings

Every new review includes a top-level `overview`. It is the first item the reader opens, before any findings. Emit it even when `findings` is empty; do not end the run with only a "no findings" message. It is context, not a finding: no `F<n>` id, severity, verdict, or suggested comment, and its text is not posted as the review summary.

Read the PR body for intent, then independently explain the change from the immutable `baseSha` → `headSha` diff and the code it reaches. Do not copy the author's summary uncritically or describe a newer head.

Reuse the PR intent, snapshot diff, any existing context packet, and verified excerpts already gathered during this review. Composing the story does not add another agent fan-out or verification pass. Read only specific snapshot files needed to fill context gaps; do not bulk-load discarded-finding artifacts. Carry unresolved questions through as limits rather than filling them with assumptions.

Use this shape:

- `lede`: a short introduction to the goal and reason for the PR, following the shared explanation tone. Use Markdown bullets when they make independent points easier to follow.
- `stats` (optional): `{ files, additions, deletions }`, measured from the reviewed diff, never guessed. Omit when unavailable.
- `sections`: ordered `{ kind, title, body: Block[], groups? }` entries for `problem` (why this exists), `change` (the smallest useful code explanation), and `effect` (observable behavior and scope). Use short titles, normally Problem → Change → Effect. revUI appends **Review summary**: total findings, blocking issues, and non-blocking findings, calculated from the existing findings. Do not emit a `verified` or review-summary section, per-finding summaries, or a quality score.

Keep the visible prose around 150–250 words. In one `change` section, use `groups: [{ title, points: [{ label, text, evidence }] }]`: conceptual headings, multiple bullets only when the claims benefit from separate evidence. `label` is a short accessible name for the code icon; `text` is the bullet with inline Markdown. Each point's `evidence` contains existing `code` or `beforeAfter` blocks. The icon selects that point in one shared wide panel. `body` can be empty when groups carry the explanation, or hold introductory prose and a useful diagram. Existing body-only stories remain readable.

Copy code verbatim from the reviewed head snapshot, with absolute file lines and `highlight` on the lines supporting that particular claim. A `beforeAfter` must reproduce the reviewed base/head change; use it when the comparison explains the claim better. Reuse an excerpt across points when useful, but choose highlights for each claim. Put background and test logs in `concept` expandables. Diagrams remain ordinary body blocks, included only when they explain a specific flow faster than prose.

**Story completion check, before validation/publication:** account for every concrete code or behavior claim in the story. Each change point must have evidence that supports its full claim; connect Problem/Effect claims to those points or qualify them as intent or limits. Check excerpt text, paths, line ranges, and highlights against the pinned snapshot; read targeted files for gaps. Verify the group/point/evidence associations, including distinct claims sharing a file. Shape validation cannot prove coverage or truth. Complete this check using the existing review evidence, without another review fan-out. See [the synthetic story example](../fixtures/demo-story.findings.json) for two points sharing code with different highlights.

Ground the Effect section in actual behavior, including scope the PR body understates. Keep detailed defects in their findings; revUI supplies the file-to-findings links. Put verification evidence in a `concept` named "Checks and limits" within Effect: distinguish checks you ran from author-reported results, and state relevant checks not run or unresolved questions. "No findings" is not proof of correctness. If you ran no verification, say so instead of inventing a result.

### Map each finding → a `Finding`

- `id`: the stable `F<n>` from synthesis.
- `title`: terse — it leads the list and the detail header.
- `label` / `blocking` / `severity`: from triage. Severity → label: **must-fix** → `issue` (`blocking: true`); **should-consider** → `issue` (`blocking: false`) or `suggestion`; **nit** → `nitpick`. `blocking` is a boolean only for `label: "issue"`, else `null`.
- `location`: a **diff-valid anchor** — `{ file, line, endLine?, side }` where `line` is the **absolute line number in the head file** (`RIGHT`) or base file (`LEFT`), falling on a line that **exists in `gh pr diff`**, not a position counted in the diff output. For a range, `line` is the first line and `endLine` the last on the same side and diff hunk; the server sends them as GitHub `start_line` and `line`. An off-diff or diff-relative number 422s the whole review. `side: "RIGHT"` for added/context lines (default), `"LEFT"` for a removed line.
- `body`: the explanation, following the shared explanation tone, with concept blocks for depth (see below).
- `supportingEvidence`: off-diff excerpts **not** attached to a concept (fallback).
- `verification`: `{ verdict, rationale, reviewers }` straight from the verify pass (`confirmed | partial | inconclusive`).
- `suggestedComment`: `{ label, blocking, badgeMarkdown, body }` — see terseness rule.

### Compose `body` — shared explanation tone, depth in concept blocks

revUI shows the prose + primary code inline and collapses depth behind inline expandables. So:

- Open with the behavior and concern, following [explanation-tone.md](explanation-tone.md).
- One **primary `code` block**: the in-diff code the finding turns on, with *generous* surrounding context (the whole function, not a 2-line snippet), `highlight` on the load-bearing lines.
- For **each domain concept the explanation leans on** (a config key, a type, an off-diff mechanism), emit a `concept` block **where the concept is introduced** in the prose — `{ type: "concept", term, body: [...] }`. Follow the shared explanation tone for its contents. This is where the step-5 off-diff excerpts go: attach each to the concept it explains, rather than dumping them flat.
- A `diagram` (Mermaid) is **default off** — include one only when a picture is genuinely faster than prose.

### Comment-change findings — before/after, not the full treatment

When a finding's whole point is rewording or tightening a **code comment** (the code's behavior is unchanged), skip the prose + primary-code + concept stack — the swap explains itself. Compose its `body` as:

- at most **one** short prose sentence, and only if the reason isn't obvious from the swap, then
- a single `beforeAfter` block: `before` = the current comment verbatim, `after` = the proposed comment.

Omit `concept` blocks and the large primary-code block. These findings are almost always `nitpick` / `nit`. Keep `suggestedComment.body` to the proposed comment itself (a one-liner); a ` ```suggestion ` fence is ideal, since GitHub renders it as an applyable before/after on the comment line.

## Step 7″ — emit the comment-cleanup track

The comment-cleanup agent from step 2 returns comment rewrites (ticket/Notion/link refs stripped first, then tightened per `code-comments-tone.md`), each as a `before` (the current comment, verbatim) + `after` pair. These are **not** defects, so they skip the verifier per `/jordi-review` step 5. Instead, confirm each `before` block exists **verbatim in `diffPath`**. Drop any that do not, since a suggestion can only anchor on a diff line.

**Re-resolve every line number yourself. Never trust the agent's.** A subagent reports the position it happened to be looking at, often a line in the concatenated diff output rather than the head file. The `before` text is the source of truth. Locate it in `headPath` and derive the anchor there, never from the current working directory. The same applies to every `location.line` and `code` block in step 7′.

Turn each surviving rewrite into a `Finding` merged into the same `findings` array (no separate section — revUI renders them inline alongside the rest):

- `id`: continue the `F<n>` sequence.
- `label`: `nitpick`; `blocking`: `null`; `severity`: `nit`.
- `location`: the `file:line` of the comment, a diff-valid anchor (same rule as step 7′). Resolve it from the `before` text in the head file (previous paragraph), not the agent's reported number. For a multi-line comment, set `line` = the comment's first head-file line and `endLine` = its last, so the ` ```suggestion ` replaces the whole block.
- `body`: a single `beforeAfter` block per the section above (optional one-line prose only if the reason isn't self-evident).
- `verification`: `{ verdict: "confirmed", rationale: "comment present verbatim in diff", reviewers: ["comment-cleanup"] }` — the verbatim-in-diff check *is* the verification for this track.
- `suggestedComment`: the `nitpick` badge in `badgeMarkdown`, and the proposed comment as a ` ```suggestion ` fence in `body`. The fence content must match the `beforeAfter` block's `after` verbatim, and `location.line`..`endLine` must span **exactly** the comment being replaced — no more (clobbers code below), no fewer (leaves a dangling old comment line). The fence's own line count is free: collapsing a 4-line comment to 2 is the whole point, GitHub replaces the anchored span with whatever the fence holds.

Ordering: sort these to the end of `findings` (after the defect/suggestion findings), smallest change first — mirrors the parent skill's "separate track, at the end."

When dispatching the comment-cleanup agent (step 2), brief it to return each rewrite as a verbatim `before` + `after` pair — the UI variant needs `before` both to render the `beforeAfter` block and to re-anchor the line — not only the ` ```suggestion ` block the chat variant uses. Line numbers it reports are advisory; you re-resolve them from `before` (above).

### Terseness — write tighter than the chat cards

- `suggestedComment.body` is **1–3 sentences**. revUI shows it under the label badge and posts `badgeMarkdown`, a blank line, then `body`, so `body` never repeats the badge. Do not put the multi-paragraph explanation here.
- The long zero-knowledge explanation lives in `body` prose (revUI collapses it under "Why"). Depth is available without bloating the scan.
- `badgeMarkdown`: copy **verbatim** from the table below for the chosen label.

### Write the file

- Path: create a fresh temporary `findingsPath` outside `~/.revui`. Never write a new run directly into the live PR directory.
- Build it with the harness's native file-editing tool, never a hand-escaped heredoc. Verbatim code carries newlines and backticks that escaping mangles. Write to `findings.json.tmp`, then `mv` it onto `findings.json` so revUI never reads a half-written file.
- **Validate against the contract (mandatory).** POST the doc to the dev server, which applies the zod gate the app uses at read time:

  ```
  curl -sS -X POST http://localhost:5173/api/validate \
    -H 'content-type: application/json' \
    --data-binary "@<findingsPath>"
  ```

  A valid doc returns `{"ok":true,"count":N}`. Otherwise `{"ok":false,"issues":[...]}`, one entry per offending field. Fix each and re-post until `ok` is true. The check is shape-only. Diff-valid anchors (below) are still yours to get right.
- Publish the validated run through the run endpoint:

  ```
  curl -sS -X POST http://localhost:5173/api/run \
    -H 'content-type: application/json' \
    --data-binary "@<findingsPath>"
  ```

  Require `{"ok":true}` before reporting success, then remove the temporary file. The endpoint archives the prior run and clears its verdict and posted state atomically.
- Reply with counts and `http://localhost:5173/?pr=<owner>/<repo>/<number>`.

## What this skill does NOT do

- **No chat walk** — revUI presents the findings.
- **No posting** — revUI builds and submits the pending review via `gh`.
- **No tone capture** — revUI records modify deltas to `tone-deltas.json`; folding them into `reviewer-tone.md` and `code-comments-tone.md` is deferred. Do not update the tone files here.

## The contract

Before composing, read `contract/index.ts` (zod) in the revUI repo, resolved from this skill's symlink. `/api/validate` enforces exactly that schema. `fixtures/demo.findings.json` and `fixtures/demo-story.findings.json` are valid worked examples.

### Pullpo label badges (emit `badgeMarkdown` verbatim)

| Label | Badge markdown |
|---|---|
| praise | `[![praise](https://img.shields.io/badge/praise-28A745)](https://pullpo.io/cc?l=praise)` |
| nitpick | `[![nitpick](https://img.shields.io/badge/nitpick-F59E0B)](https://pullpo.io/cc?l=nitpick)` |
| suggestion | `[![suggestion](https://img.shields.io/badge/suggestion-3B82F6)](https://pullpo.io/cc?l=suggestion)` |
| todo | `[![todo](https://img.shields.io/badge/todo-E879F9)](https://pullpo.io/cc?l=todo)` |
| issue (blocking) | `[![issue(blocking)](https://img.shields.io/badge/issue-blocking-374151?labelColor=EF4444)](https://pullpo.io/cc?l=issue&d=blocking)` |
| issue (non-blocking) | `[![issue(non-blocking)](https://img.shields.io/badge/issue-non--blocking-9CA3AF?labelColor=EF4444)](https://pullpo.io/cc?l=issue&d=non-blocking)` |
| question | `[![question](https://img.shields.io/badge/question-8B5CF6)](https://pullpo.io/cc?l=question)` |

## Hard rules

- **Always honor snapshot ownership.** Clean both parent worktrees on success or failure.
- **Trace every new `throw` / error type / return shape to its boundary in each consuming app** (parent step 3 + hard rules). The defect is often in *untouched* code the change newly reaches; diff-scoped review is blind to it.
