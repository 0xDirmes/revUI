// v1 backend, mounted as Vite dev-server middleware (see vite.config.ts).
// A browser tab can't read local files or run gh, so Node does it here, same-origin.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  REVUI_DIR,
  COMMENT_PREFIX,
  dirOf,
  markSeen,
  publishRun,
  withRunLock,
  readReviewDelivery,
  saveRunArtifacts,
  mostRecentPrKey,
  readProposed,
} from "./store";
import { ghErrorDetail } from "./gh";
import { parseFindingsDoc } from "../contract";
import { validateDoc } from "../contract/validate";
import { reviewRunId, sameReviewRun, zVerdictsMap } from "../src/lib/schema";
import { staleDraftError } from "../src/lib/pendingReview";
import { submitHistory } from "../src/lib/submits";
import { checkOrigin, requestFacts } from "../src/lib/originCheck";
import { buildInbox, getLogin } from "./inbox";
import { getPrChangeStats } from "./changeStats";
import { fetchDraft, ghApiGet, readPr } from "./githubReview";
import { PR_KEY, okSegment, send, readBody, loadDocAndVerdicts } from "./http";
import { saveDecisions } from "./decisions";
import { handleSubmit } from "./submit";

export function createRevuiApi() {
  return async function revuiApi(req: any, res: any, next: any) {
    const url: string = req.url || "";
    if (!url.startsWith("/api/")) return next();
    const u = new URL(url, "http://localhost");

    // Before any routing, so a new mutating route is covered the moment it's added
    // rather than the moment someone remembers. Posting reviews changes GitHub state.
    const origin = checkOrigin(requestFacts(req));
    if (!origin.ok) {
      console.warn(`[revui] refused ${req.method} ${u.pathname}: ${origin.reason}`);
      return send(res, 403, { error: `Refused: ${origin.reason}` });
    }

    try {
      // The home inbox: cross-PR list of what needs me, driven by GitHub assignment.
      // ?since=<version> waits briefly for the next GitHub completion after that version.
      if (u.pathname === "/api/inbox" && req.method === "GET") {
        const since = u.searchParams.get("since");
        return send(res, 200, await buildInbox({ since: since && /^\d+$/.test(since) ? Number(since) : undefined }));
      }

      if (u.pathname === "/api/me" && req.method === "GET") {
        return send(res, 200, { login: await getLogin() });
      }

      if (u.pathname === "/api/pr-change-stats" && req.method === "GET") {
        const prKey = u.searchParams.get("pr");
        if (!prKey || !PR_KEY.test(prKey) || prKey.split("/").some((s) => s === "." || s === "..")) {
          return send(res, 400, { error: "invalid PR key" });
        }
        return send(res, 200, await getPrChangeStats(prKey));
      }

      if (u.pathname === "/api/findings" && req.method === "GET") {
        const prParam = u.searchParams.get("pr");
        const prKey = prParam && PR_KEY.test(prParam) ? prParam : await mostRecentPrKey();
        // No prKey with no explicit ?pr is the expected first-run state (empty
        // ~/.revui), not a failure. Return it as such so the client renders a
        // welcoming empty state instead of "Couldn't load findings".
        // A bad/absent explicit ?pr stays a 404 error.
        if (!prKey) {
          if (prParam) return send(res, 404, { error: `No reviews found under ${REVUI_DIR}` });
          return send(res, 200, { empty: true, revuiDir: REVUI_DIR });
        }

        return await withRunLock(prKey, async () => {
          let raw: string;
          try {
            raw = await readFile(join(dirOf(prKey), "findings.json"), "utf8");
          } catch {
            // Not reviewed yet: show the PR with no findings, so its GitHub link is
            // one click away. Only a PR GitHub doesn't know is a 404.
            const [owner, repo, number] = prKey.split("/");
            try {
              const pr = JSON.parse(await ghApiGet(`repos/${owner}/${repo}/pulls/${number}`));
              const doc = {
                version: "0.1",
                pr: { owner, repo, number: Number(number), url: pr.html_url, title: pr.title },
                generatedAt: "",
                findings: [],
              };
              return send(res, 200, {
                prKey,
                doc,
                verdicts: {},
                posted: null,
                commentPrefix: COMMENT_PREFIX,
                unreviewed: true,
              });
            } catch (e: any) {
              const detail = ghErrorDetail(e);
              if (/HTTP 404|Not Found/.test(detail)) return send(res, 404, { error: `PR not found: ${prKey}` });
              return send(res, 502, { error: `No findings.json for ${prKey}, and GitHub lookup failed`, detail });
            }
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(raw);
          } catch (e) {
            return send(res, 422, { error: "findings.json is not valid JSON", detail: String(e) });
          }
          try {
            const doc = parseFindingsDoc(parsed);
            let verdicts: unknown = {};
            try {
              // Validate like the verdict/submit paths do, so a malformed file is
              // dropped here instead of hydrating into the UI as a bad verdict.
              verdicts = zVerdictsMap.parse(JSON.parse(await readFile(join(dirOf(prKey), "verdicts.json"), "utf8")));
            } catch {
              /* none yet, or malformed — fall back to empty */
            }
            // Surface a prior submission so the review reopens with its "view review"
            // link intact (the client only ever held it in transient submit state).
            // count is absent on reviews posted before it was recorded — null, not 0.
            let posted = null;
            try {
              const p = await readReviewDelivery(dirOf(prKey));
              if (p)
                posted = {
                  event: p.event,
                  url: p.url ?? null,
                  count: typeof p.count === "number" ? p.count : null,
                  at: p.at ?? null,
                  ...(p.comments ? { comments: p.comments } : {}),
                  // How many times the run was submitted, and the findings those submits decided.
                  submits: submitHistory(p).length,
                  ...(submitHistory(p).every((r) => r.decided)
                    ? { decided: submitHistory(p).flatMap((r) => r.decided ?? []) }
                    : {}),
                };
            } catch {
              /* not posted yet */
            }
            // Opening a valid review clears its unread state (inbox badge derives from this).
            await markSeen(prKey).catch(() => {});
            const proposed = await readProposed(dirOf(prKey));
            return send(res, 200, { prKey, doc, verdicts, proposed, posted, commentPrefix: COMMENT_PREFIX });
          } catch (e: any) {
            return send(res, 422, { error: "findings.json failed validation", issues: e?.issues ?? String(e) });
          }
        });
      }

      if (u.pathname === "/api/verdict" && req.method === "POST") {
        const body = await readBody(req);
        if (!body?.prKey || !PR_KEY.test(body.prKey)) return send(res, 400, { error: "bad or missing prKey" });

        return await withRunLock(body.prKey, async () => {
          const dir = dirOf(body.prKey);
          const doc = parseFindingsDoc(JSON.parse(await readFile(join(dir, "findings.json"), "utf8")));
          if (!sameReviewRun(doc, body.runId)) {
            return send(res, 409, {
              error: "Review was regenerated. Reload before saving verdicts.",
              runId: reviewRunId(doc),
            });
          }
          if (!body.changes && !body.proposed && existsSync(join(dir, "proposed.json")))
            return send(res, 409, { error: "Triage saved decisions. Reload revUI before editing this run." });
          await saveDecisions(dir, body);
          return send(res, 200, { ok: true });
        });
      }

      // The submit dialog asks this before posting, to offer merging into a draft
      // and to warn when the PR has new commits since the review or is still a draft.
      if (u.pathname === "/api/pending-review" && req.method === "GET") {
        const prParam = u.searchParams.get("pr");
        if (!prParam || !PR_KEY.test(prParam)) return send(res, 400, { error: "bad or missing pr" });
        try {
          const { doc } = await loadDocAndVerdicts(dirOf(prParam));
          const { owner, repo, number } = doc.pr;
          if (!okSegment(owner) || !okSegment(repo))
            return send(res, 422, { error: "findings.json has invalid pr coordinates" });
          // Best-effort for the dialog; live comment submission rechecks the head.
          const [found, { headChanged, headSha, prDraft, ownPr }] = await Promise.all([
            fetchDraft(owner, repo, number),
            readPr(owner, repo, number).then(
              ({ pr, ownPr }) => {
                const sha = pr.head?.sha;
                return {
                  headChanged: !!doc.headSha && typeof sha === "string" && sha !== doc.headSha,
                  headSha: typeof sha === "string" ? sha : null,
                  prDraft: pr.draft === true,
                  ownPr,
                };
              },
              () => ({ headChanged: false, headSha: null, prDraft: false, ownPr: false }),
            ),
          ]);
          if (!found) return send(res, 200, { pending: null, headChanged, headSha, prDraft, ownPr });
          return send(res, 200, {
            headChanged,
            headSha,
            prDraft,
            ownPr,
            pending: {
              comments: found.comments.length,
              url: found.draft.html_url,
              staleError: staleDraftError(found.draft, doc.headSha),
            },
          });
        } catch (e: any) {
          return send(res, 502, {
            error: "Could not check for a draft review",
            detail: ghErrorDetail(e),
          });
        }
      }

      // Shape-validate a findings doc against the contract, server-side. The producer
      // POSTs its doc here instead of shelling out to contract/validate.ts, so the
      // server owns the single contract copy and the skill needs no path to revUI.
      // Same zod gate as /api/findings applies at read time.
      if (u.pathname === "/api/validate" && req.method === "POST") {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        let data: unknown;
        try {
          data = JSON.parse(Buffer.concat(chunks).toString("utf8") || "null");
        } catch (e: any) {
          return send(res, 200, { ok: false, issues: [`not valid JSON: ${e?.message ?? e}`] });
        }
        return send(res, 200, validateDoc(data));
      }

      if (u.pathname === "/api/run" && req.method === "POST") {
        const doc = parseFindingsDoc(await readBody(req));
        if (doc.version !== "0.2") return send(res, 422, { error: "Only v0.2 runs can be published." });
        const prKey = `${doc.pr.owner}/${doc.pr.repo}/${doc.pr.number}`;
        // The same run published again keeps the current run and its decisions.
        await publishRun(prKey, doc);
        return send(res, 200, { ok: true, prKey, runId: doc.runId });
      }

      // The run's write-ups (finder lenses, verifier, ledger), kept by run id for scripts/finding.ts.
      if (u.pathname === "/api/run-artifacts" && req.method === "POST") {
        const { prKey, runId, dir } = await readBody(req);
        if (!PR_KEY.test(prKey ?? "")) return send(res, 400, { error: "bad or missing prKey" });
        try {
          return send(res, 200, { ok: true, path: await saveRunArtifacts(prKey, runId, dir) });
        } catch (e: any) {
          return send(res, 422, { error: String(e?.message ?? e) });
        }
      }

      if (u.pathname === "/api/submit" && req.method === "POST") return await handleSubmit(req, res, u);

      return next();
    } catch (e: any) {
      return send(res, 500, { error: String(e?.message ?? e) });
    }
  };
}
