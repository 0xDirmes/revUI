// revUI inbox as a side panel: open PRs checked out in this tab's or space's panes, or all.
// Click opens the PR in revUI (browser).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, theme, exec, shared, setShared } from "herdr";

const REVUI = "http://localhost:5173";

export default class Revui extends View {
  init(_props, cx) {
    // Inbox takes ~2s (GitHub calls); keep the last result for instant redraws.
    this.rows = shared("revui.rows") ?? null;
    this.heads = new Map(); // pane folder -> HEAD sha, so a detached checkout still matches its PR
    this.error = null;
    this.loading = false;
    this.refresh(cx);
    cx.timer.every(60000, (cx) => this.refresh(cx));
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        // revUI answers before GitHub does. While a repository or a commit count is
        // checking, ask for the next completion and keep the last rows until it's done.
        let inbox;
        for (let url = `${REVUI}/api/inbox`; ; url = `${REVUI}/api/inbox?since=${inbox.version}`) {
          const r = await fetch(url);
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          inbox = await r.json();
          if (!inbox.repos?.some((repo) => repo.state === "checking")) break;
        }
        this.rows = inbox.rows ?? [];
        this.error = null;
        setShared("revui.rows", this.rows);
        const cwds = [
          ...new Set(
            panes()
              .map((p) => p.cwd)
              .filter(Boolean),
          ),
        ];
        const shas = await Promise.all(
          cwds.map((cwd) =>
            exec("git", ["rev-parse", "HEAD"], { cwd }).then(
              (r) => (r.code ? null : r.stdout.trim()),
              () => null,
            ),
          ),
        );
        this.heads = new Map(cwds.map((cwd, i) => [cwd, shas[i]]));
      } catch {
        this.error = `revUI not reachable at ${REVUI}`;
      }
      this.loading = false;
      cx.notify();
    });
  }

  // State label for a PR's review.
  state(t, r) {
    if (!r.reviewed) return { label: "not reviewed", color: t.dim };
    if (r.commitsSinceReview) return { label: `stale · ${r.commitsSinceReview} new`, color: t.blocked };
    if (r.pending) return { label: "unsubmitted", color: t.working };
    return { label: "up to date", color: t.ansi2 };
  }

  render() {
    const t = theme();
    const scopeId = shared("revui.scope") ?? "space"; // "tab" | "space" | "all"
    const all = scopeId === "all";
    // Every branch checked out in the shown tab's or space's panes, not just the first terminal's.
    const space = spaces().find((s) => s.active);
    const tabs = new Set((space?.tabs ?? []).filter((x) => scopeId !== "tab" || x.active).map((x) => x.id));
    const mine = panes().filter((p) => tabs.has(p.tab));
    const branches = new Set(mine.map((p) => p.branch).filter(Boolean));
    const shas = new Set(mine.map((p) => this.heads.get(p.cwd)).filter(Boolean));
    const rows = (this.rows ?? []).filter((r) => all || branches.has(r.headRefName) || shas.has(r.headSha));
    const repos = [...new Set(rows.map((r) => `${r.owner}/${r.repo}`))];

    const scope = (label, value) =>
      div()
        .id(`scope-${value}`)
        .px(8)
        .py(2)
        .rounded(5)
        .text_size(11.5)
        .cursor_pointer()
        .text_color(scopeId === value ? t.foreground : t.dim)
        .when(scopeId === value, (el) => el.bg(t.raised))
        .hover((s) => s.text_color(t.foreground))
        .on_click(() => setShared("revui.scope", value))
        .child(label);

    const row = (r) => {
      const s = this.state(t, r);
      return h_flex()
        .id(`pr-${r.prKey}`)
        .px(10)
        .py(7)
        .gap(10)
        .rounded(8)
        .items_center()
        .cursor_pointer()
        .hover((x) => x.bg(t.hover))
        .on_click(() => exec("open", [`${REVUI}/?pr=${r.owner}/${r.repo}/${r.number}`]))
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(2)
            .child(div().truncate().text_color(t.foreground).child(r.title))
            .child(
              h_flex()
                .gap(6)
                .text_size(11.5)
                .min_w(0)
                .child(div().flex_none().text_color(t.dim).child(`#${r.number}`))
                .child(div().truncate().text_color(t.dim).child(r.headRefName))
                .when(r.requested, (el) =>
                  el.child(div().flex_none().text_color(t.working).child("· review requested")),
                )
                .when(r.findings > 0, (el) =>
                  el.child(div().flex_none().text_color(t.muted).child(`· ${r.accepted}/${r.findings} accepted`)),
                ),
            ),
        )
        .child(div().flex_none().text_size(11.5).text_color(s.color).child(s.label));
    };

    const empty = this.error
      ? this.error
      : this.rows === null
        ? "Loading…"
        : all
          ? "No open PRs in revUI."
          : branches.size
            ? `No PR for ${[...branches].join(", ")}.`
            : `This ${scopeId} has no git checkout.`;

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.background)
      .text_size(13)
      .child(
        h_flex()
          .flex_none()
          .px(14)
          .h(48)
          .gap(8)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .child(div().text_size(14).font_semibold().text_color(t.foreground).child("revUI"))
          .child(
            div()
              .px(6)
              .py(1)
              .rounded(5)
              .border_1()
              .border_color(t.border)
              .text_size(11)
              .text_color(t.muted)
              .child(`${rows.length} open`),
          )
          .child(div().flex_1())
          .child(h_flex().gap(1).child(scope("Tab", "tab")).child(scope("Space", "space")).child(scope("All", "all")))
          .child(
            div()
              .id("open-inbox")
              .px(4)
              .rounded(5)
              .cursor_pointer()
              .text_size(14)
              .text_color(t.dim)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click(() => exec("open", [`${REVUI}/`]))
              .child("↗"),
          )
          .child(
            div()
              .id("refresh")
              .p(4)
              .rounded(5)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => this.refresh(cx))
              .child(
                this.loading
                  ? svg("mods/revui/spinner.svg").size(14).text_color(t.dim).spin(900)
                  : div().text_size(14).text_color(t.dim).child("↻"),
              ),
          ),
      )
      .child(
        rows.length
          ? v_flex()
              .id("list")
              .flex_1()
              .min_h(0)
              .p(6)
              .overflow_y_scrollbar()
              .children(
                repos.flatMap((repo) => [
                  div().px(10).pt(10).pb(2).text_size(11.5).text_color(t.muted).child(repo),
                  ...rows.filter((r) => `${r.owner}/${r.repo}` === repo).map(row),
                ]),
              )
          : div()
              .p(16)
              .text_color(this.error ? t.blocked : t.dim)
              .child(empty),
      );
  }
}
