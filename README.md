# revUI

revUI is a local app for reviewing code-review findings before posting them to GitHub. Open a pull request's findings, accept, edit, or omit each one, then submit the result as one GitHub review.

![A synthetic retry finding in revUI, showing its suggested comment, code, and verification](docs/assets/revui.png)

A producer examines the pull request and writes a findings document. revUI displays that document and handles submission. Use [the producer guide](SETUP.md) to connect your own producer or install the optional [Compound Engineering producer](skill-ce/SKILL.md).

[Jordi’s producer](skill/SKILL.md) uses the separately installed `jordi-review` and `jordi-review-workflow` skills. To use it, link `jordi-review-ui` in your harness’s skills directory to this checkout’s `skill/` folder.

## Run the demo

Install Node.js 24, Git, and the pnpm version in [package.json](package.json). From the checkout, run:

```sh
pnpm install --frozen-lockfile
pnpm demo
```

Open one of the URLs printed in the terminal. The demo loads synthetic findings, simulates GitHub responses, and discards its data when it stops. Try editing a suggested comment, omitting another finding, and choosing **Comment** → **Dry-run submit** → **Confirm**.

## Review a GitHub pull request

Install the GitHub CLI and authenticate as the account that will submit reviews. Then run:

```sh
gh auth login
pnpm dev
```

Keep the server on localhost. The app delegates GitHub operations to your authenticated `gh`. Start one server and share it across producers and checkout directories. After a producer publishes a run, open `http://localhost:5173/?pr=<owner>/<repo>/<number>`. The inbox starts empty until a producer publishes a review or you configure a repository.

Choose **Comment** or **Approve** in the sidebar footer. Confirm publishes immediately to GitHub. If the pull request has new commits, regenerate the review before submitting comments. Approval applies to the reviewed commit.

The app keeps reviews and decisions in `~/.revui` by default. Choose another location with `REVUI_DIR`. See [store and finding lookup](docs/agents/revui-store.md) to recover the finding behind a GitHub comment.

## Herdr panel

[`herdr/`](herdr/) has a [Herdr](https://herdr.dev) mod that shows your revUI inbox beside your terminals, filtered to the PRs checked out in the current tab or space. To add it, ask your Herdr agent to install the mod in this repo's `herdr/` folder (see [`herdr/RECIPE.md`](herdr/RECIPE.md)).

## Develop

```sh
pnpm exec playwright install chromium
pnpm check
```

CI runs formatting, lint, type checks, unit tests, the production build, and browser tests. Browser tests use isolated stores and simulated submissions.

See the [application design](DESIGN.md), [glossary](GLOSSARY.md), and [findings contract](contract/index.ts).
