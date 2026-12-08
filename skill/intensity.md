# Review intensity

Intensity sets the model and effort of each dispatched review agent on the Claude Code adapter. Parse it from the invocation (`/jordi-review-ui <PR> [low|medium|high]`); default **medium**. It replaces the `Model` column of the parent's Claude Code adapter table and the reviewer model row in `routing.md` for this producer. The orchestrator keeps the session model.

Every intensity runs the full lens roster (or the post-fix selection). Intensity changes models, never coverage.

| Role | Low | Medium | High |
|---|---|---|---|
| `comment-cleanup` | Haiku | Haiku | Opus |
| `naming-structure` | Haiku | Haiku | Opus |
| `typescript` | Haiku | Haiku | Opus |
| `patterns` | Haiku | Sonnet | Opus |
| `simplicity` | Haiku | Sonnet | Opus |
| `performance` | Haiku | Sonnet | Opus |
| `data-integrity` | Haiku | Sonnet | Opus |
| `elegant-redesign` | Haiku | Sonnet | Opus |
| `api-contract` | Haiku | Sonnet | Opus |
| `reliability` | Haiku | Sonnet | Opus |
| `security` | Sonnet | Opus | Opus |
| `assumptions` | Sonnet | Opus | Opus |
| `alternatives` | Sonnet | Opus | Opus |
| `architecture-reuse` | Sonnet | Opus | Opus |
| `adversarial` | Sonnet | Opus | Opus |
| Verifier (step 5) | Opus, medium effort | Opus, medium effort | Opus, high effort |

Opus finders run at medium effort on medium intensity and high effort on high intensity. Pass `model` (`haiku`, `sonnet`, `opus`) and, for Opus, `effort` on each Agent call. Subagent type and seed prompt still come from the parent adapter.

The verifier is the trust layer, so it stays on Opus at every intensity.

Record the intensity, and each role's model and effort, in the run ledger.

**Codex:** no Haiku tier. Keep the parent's Codex routing and report at close-out that the requested intensity was not applied.
