# revUI design

The reviewer needs enough information to decide whether to post a finding. A producer supplies the claim, supporting code, verification, and a suggested comment. revUI keeps those together and leaves full-file navigation to GitHub links. The [findings contract](contract/index.ts) defines the producer interface.

The inbox shows pull requests grouped by repository. A producer deep-link opens one pull request with `?pr=<owner>/<repo>/<number>`. The overview explains the purpose and effect of the changes. The findings sidebar shows each finding and its verdict. A finding shows its location, suggested comment, evidence and verification. Expandable context can carry definitions beyond the changed hunk.

The reviewer can accept, edit, or omit each finding. Edits and omissions are recorded locally. Comment submission sends accepted and modified comments as one GitHub review. Approval applies to a specific commit. The app blocks comments against a changed head until a producer publishes an updated run.

The [store](docs/agents/revui-store.md) retains earlier runs and can match posted comments to their findings. The server invokes the authenticated GitHub CLI. A [disposable demo](docs/agents/demo-mode.md) simulates GitHub for local development.
