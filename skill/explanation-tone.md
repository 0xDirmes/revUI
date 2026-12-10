# Review explanation tone

Shared writing guidance for the PR overview and finding explanations in revUI. Apply it to the overview's lede and sections, finding titles and body prose, and explanations inside concept blocks. Suggested GitHub comments keep their author-facing guidance in `reviewer-tone.md`; code-comment rewrites keep `code-comments-tone.md`.

## Writing rules

- **Lead with the action or behavior.** Explain what the code does, then what changes or what is wrong. Prefer "Blocks transfers from frozen accounts" over "Updates freezing behavior." Give the reader the behavior needed to understand the concern.
- **Separate distinct points.** Give each its own sentence or bullet. Use bullets for parallel changes and prose for connected reasoning, such as how a bug happens. Within lists, use parallel phrasing so similar points follow similar sentence patterns.
- **Use recognizable, consistent names.** Prefer a familiar function name over an abstract description when it clarifies the behavior. Repeat a useful term instead of introducing synonyms: switching between "frozen accounts" and "restricted accounts" can imply a distinction. Write for someone new to the codebase and explain unfamiliar terms where they first matter.
- **Distinguish code visually.** Put function names, identifiers, and literal values in backticks.
- **Keep conditions beside their effects.** For example: "For frozen accounts, `maxWithdraw()` returns `0`." Keep the condition and the behavior it governs together.
- **Separate behavior from test coverage.** State what the code does separately from what the tests check. Do not make the reader infer which kind of claim a sentence contains.
- **Optimize for understanding, not minimum word count.** Keep the words needed to connect ideas; remove details that do not help explain the point. Do not compress several independent points to meet a sentence count.
- **Put supporting depth where it is needed.** Use concept blocks at the point the explanation first needs them. Include a short explanation and the defining code, so the reader can expand the specific concept they need.
- **Emphasize the consequence.** bold the sentence stating the consequence of the finding.

For an overview, this narrative explains the reason for the PR, the change, and its observable effect. For a finding, it explains the current behavior and the specific concern. The voice is shared; each still serves its own purpose.

## Check before publication

Read the overview and finding explanations together. Both must follow these rules. Check that shortening the prose has not removed a necessary condition, changed the claim, or made the reader reconstruct how several points relate. Keep evidence and uncertainty intact.

When Jordi accepts a new rule, compare it with the existing guidance: retain an equivalent rule, merge overlapping rules, replace wording the feedback corrects, and add a rule only for a missing instruction. Remove superseded wording rather than accumulating exceptions. Keep schema, evidence, and layout requirements in `SKILL.md`.
