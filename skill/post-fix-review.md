# Post-fix review and evidence reuse

Use when reviewing fixes or when a prior review exists for the same PR. Review changed behavior independently while reusing factual work whose inputs remain valid. This procedure overrides the producer and parent's full-fan-out requirements for re-reviews only.

## 1. Pin the comparison and assess impact

Use the parent snapshot workflow to pin current base/head. Locate the prior run's base/head, artifacts, findings, and decisions; record both run identities. Compare old head → new head for intervening changes and current base → current head for the complete PR scope. Account for rebases and base changes using both comparisons, not ancestry alone.

Map changed behavior to callers, callees, shared types/helpers, consuming apps, configuration, dependencies, tests, documentation, and stated intent. Trace new errors and return shapes through each consuming app to its transport or serialization boundary. Include auth failures and their client-visible signals. Unbounded impact requires full review; missing prior evidence requires fresh work for the affected scope.

Write `<artifactDir>/reuse.md` with the comparisons, impact map, original evidence paths, relevant inputs, equivalence evidence or invalidation reasons, and coverage limits. Preserve previous artifacts rather than overwriting them.

**Done:** every proposed reuse and scope boundary has evidence tied to the two revisions.

## 2. Refresh facts and checks

Reuse dependency analysis and call-path records only when their source, dependencies, configuration, consumers, and assumptions remain equivalent. Unchanged function text alone is insufficient.

Reuse lint, typecheck, convention-check, build, or test results only when all analyzed inputs are demonstrably equivalent: source scope, diff where consumed, configuration, tool versions, commands, and external state. Whole-project checks require equivalence across their whole input scope. Changed tests require their affected checks; an old pass does not prove new code passes. Rerun checks with changed or uncertain inputs.

Keep original execution SHAs, commands, versions, and logs on reused results. Label them `skipped: reused evidence`, separately from newly executed checks. Re-resolve excerpts and anchors against the current snapshot.

Prepare a factual packet for independent reviewers. Keep prior conclusions, severities, human decisions, and suggested fixes in coordinator-only records, including mixed reports linked from those records. Preserve explicit product requirements as requirements without their review history.

**Done:** the current packet distinguishes inherited facts from fresh execution and exposes coverage gaps.

## 3. Check resolution and independently review impact

**Resolution check:** the coordinator maps every prior accepted finding and independent sub-concern to current code/tests. Record `resolved`, `partial`, `unresolved`, or `deferred`, with evidence and any owning PR. Approval, an author's claim, and a resolved thread are not proof of a fix.

**Select roles:** account for every role in the parent's shared lens ledger, including `api-contract`, `reliability`, `adversarial`, and `comment-cleanup`. Select a role whenever changed behavior, intent, or a dependency intersects its criteria. For each exclusion, cite evidence that its surface and assumptions remain valid. Small diffs and test-only labels are not evidence: shared helpers may affect many suites. Select comment-cleanup for affected comments; contradictory comments remain defects subject to verification.

**Independent review:** dispatch selected roles using the parent harness adapter, immutable snapshot, intent, impact map, and sanitized factual packet. Reviewers check resulting behavior and challenge the scope boundary; expand the affected review when they identify unsupported exclusions. They do not receive the resolution check or prior verdicts. An excluded role needs no agent merely to repeat the impact assessment.

Keep the parent's retry and capacity rules. Synthesis waits until every selected role has usable output and every excluded role has an evidence-backed reason. Merge independent candidates with unresolved resolution claims, then apply normal synthesis, materiality gating, and fresh batched verification with current quoted code and off-diff evidence. An empty candidate set needs no verifier dispatch; it does not erase coverage gaps. Comment-only rewrites retain the producer's verbatim validation path.

After verification, reconcile with previous human decisions in coordinator context. Reopen declined/deferred concerns only when new evidence materially changes consequence, applicability, or ownership. Preserve independent outputs and disagreements.

**Done:** every accepted sub-concern has a current resolution status; selected roles completed; exclusions are justified; surviving claims have fresh verification.

## 4. Report and preserve the review

Write `<artifactDir>/review-report.md` with reviewed identities, resolution table, selected/excluded roles, reused/refreshed/rerun evidence, new claims, and coverage limits. Carry unresolved earlier concerns even when the fix diff does not touch them. Compare the live PR head before close-out; a later change makes this review stale. Report the new revision as pending rather than starting an automatic loop.

Preserve the report and referenced artifacts in durable storage outside any temporary snapshot before cleanup, and return the report path to the caller. Existing GitHub threads remain resolution targets. When called by `jordi-review-workflow`, return verification evidence to its reply gate; this producer does not post replies or resolve threads.

Publish a new revUI run only when new findings need triage or the user explicitly requests a refreshed review. Otherwise retain the existing run and its verdict/posted state, and report resolution through the companion report. For a new run, follow the producer's overview, current-snapshot anchors, validation, and run endpoint requirements. Preserve prior run artifacts first: publishing a run archives and resets current triage state. Do not republish existing findings as new comments; retain their status and thread links in the report.

**Done:** the caller has durable evidence for the exact revision and a clear publication outcome. One invocation ends here; further accepted fixes permit affected verification, not an automatic full-review restart.
