import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FindingsDoc, Verdict } from "./types";
import { labelRank } from "./lib/labels";
import { getFindings, saveVerdicts, type PostedInfo } from "./lib/api";
import { reviewRunId } from "./lib/schema";
import { ReviewSurface } from "./ReviewSurface";
import { Inbox } from "./Inbox";
import { resolveShortcut, isEditableTarget } from "./lib/shortcuts";
import type { ExpandSignal } from "./lib/expand";
import type { VerdictHandle } from "./components/VerdictActions";
import type { StackHandle } from "./components/StackNav";
import { ShortcutHelp } from "./components/ShortcutBar";
import { useSidebarCollapsed } from "./lib/useSidebar";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "empty"; revuiDir?: string }
  | {
      status: "ready";
      prKey: string;
      doc: FindingsDoc;
      proposed: Record<string, Verdict>;
      posted: PostedInfo | null;
      commentPrefix: string;
      unreviewed?: boolean;
    };

// No ?pr= is the home inbox (cross-PR status); ?pr= is the single-PR review. The
// producer deep-links ?pr=, so produce->review still lands straight on the review.
export function App() {
  const pr = new URLSearchParams(window.location.search).get("pr");
  return pr ? <Review /> : <Inbox />;
}

function Review() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({});
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  useEffect(() => {
    const pr = new URLSearchParams(window.location.search).get("pr") ?? undefined;
    getFindings(pr)
      .then((r) => {
        if ("empty" in r) return setLoad({ status: "empty", revuiDir: r.revuiDir });
        setVerdicts(r.verdicts ?? {});
        setLoad({
          status: "ready",
          prKey: r.prKey,
          doc: r.doc,
          proposed: r.proposed ?? {},
          posted: r.posted,
          commentPrefix: r.commentPrefix ?? "",
          unreviewed: r.unreviewed,
        });
      })
      .catch((e: Error) => setLoad({ status: "error", message: e.message }));
  }, []);

  useEffect(() => {
    document.title = load.status === "ready" ? `revUI - ${load.doc.pr.repo}#${load.doc.pr.number}` : "revUI";
    return () => {
      document.title = "revUI";
    };
  }, [load]);

  const findings = useMemo(
    () =>
      load.status === "ready"
        ? [...load.doc.findings].sort((a, b) => labelRank(a.label, a.blocking) - labelRank(b.label, b.blocking))
        : [],
    [load],
  );

  // New reviews open on their overview. Older reviews keep their first finding.
  useEffect(() => {
    if (load.status === "ready" && !load.doc.overview && currentId === null && findings.length)
      // oxlint-disable-next-line react/set-state-in-effect -- legacy reviews open on their first finding once loaded
      setCurrentId(findings[0].id);
  }, [load, findings, currentId]);

  const dirty = useRef<Record<string, Verdict | null>>({});
  const saving = useRef<Promise<void> | null>(null);
  const flush = useCallback(
    async function flushChanges(keepalive = false): Promise<void> {
      if (load.status !== "ready" || load.unreviewed) return;
      if (saving.current) {
        await saving.current;
        return flushChanges(keepalive);
      }
      const changes = dirty.current;
      if (!Object.keys(changes).length) return;
      dirty.current = {};
      saving.current = saveVerdicts(load.prKey, reviewRunId(load.doc), changes, keepalive)
        .then(() => setSaveError(null))
        .catch((error: Error) => {
          dirty.current = { ...changes, ...dirty.current };
          setSaveError(error.message);
          throw error;
        })
        .finally(() => {
          saving.current = null;
        });
      await saving.current;
    },
    [load],
  );
  useEffect(() => {
    const save = () => {
      void flush(true).catch(() => {});
    };
    const timer = window.setTimeout(() => {
      void flush().catch(() => {});
    }, 400);
    window.addEventListener("pagehide", save);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", save);
    };
  }, [verdicts, flush]);

  // Back to the inbox once the last decision is saved, so the inbox's first read
  // already counts it. A failed save still leaves, and pagehide retries it.
  const goHome = useCallback(() => {
    void flush()
      .catch(() => {})
      .finally(() => {
        window.location.href = "/";
      });
  }, [flush]);

  const setVerdict = useCallback((id: string, v: Verdict | undefined) => {
    dirty.current[id] = v ?? null;
    setVerdicts((prev) => {
      const nextV = { ...prev };
      if (v) nextV[id] = v;
      else delete nextV[id];
      return nextV;
    });
  }, []);

  const next = useCallback(() => {
    setCurrentId((id) => {
      const i = findings.findIndex((f) => f.id === id);
      return i < findings.length - 1 ? findings[i + 1].id : id;
    });
  }, [findings]);

  const prev = useCallback(() => {
    setCurrentId((id) => {
      const i = findings.findIndex((f) => f.id === id);
      return i > 0 ? findings[i - 1].id : load.status === "ready" && load.doc.overview ? null : id;
    });
  }, [findings, load]);

  // Keyboard shortcuts. One listener, one pure resolver deciding whether a key
  // acts (it bails on editable focus and held modifiers). Verdict keys route
  // through the ref so VerdictActions keeps its own state. D broadcasts an
  // expand-all toggle, J/K/H navigate, ←/→ step through the PR stack. Cmd+B
  // toggles the sidebar even mid-edit, so it is handled before the editing guard.
  const [sidebarCollapsed, setSidebarCollapsed] = useSidebarCollapsed();
  const verdictRef = useRef<VerdictHandle>(null);
  const stackRef = useRef<StackHandle>(null);
  const [expand, setExpand] = useState<ExpandSignal>({ version: 0, open: false });
  const [helpOpen, setHelpOpen] = useState(false);
  // Reset depth to collapsed per finding so D's first press always expands.
  // Without this the global toggle drifts from what's on screen after J/K.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- collapse depth on every finding change (see above)
    setExpand((s) => ({ version: s.version + 1, open: false }));
  }, [currentId]);
  const ready = load.status === "ready";
  useEffect(() => {
    if (!ready) return;
    const onKey = (e: KeyboardEvent) => {
      const action = resolveShortcut(e, isEditableTarget(document.activeElement));
      if (action === "sidebar") {
        e.preventDefault();
        setSidebarCollapsed((collapsed) => !collapsed);
        return;
      }
      if (verdictRef.current?.isEditing()) return;
      if (!action) return;
      e.preventDefault();
      switch (action) {
        case "accept":
          verdictRef.current?.accept();
          break;
        case "modify":
          verdictRef.current?.modify();
          break;
        case "omit":
          verdictRef.current?.omit();
          break;
        case "feedback":
          verdictRef.current?.feedback();
          break;
        case "expand":
          setExpand((s) => ({ version: s.version + 1, open: !s.open }));
          break;
        case "next":
          next();
          break;
        case "prev":
          prev();
          break;
        case "nextPr":
          stackRef.current?.next();
          break;
        case "prevPr":
          stackRef.current?.prev();
          break;
        case "home":
          goHome();
          break;
        case "help":
          setHelpOpen(true);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ready, next, prev, setSidebarCollapsed, goHome]);

  if (load.status === "loading") return <Centered>Loading review…</Centered>;
  if (load.status === "error")
    return (
      <Centered>
        <div className="max-w-md">
          <div className="mb-1 font-medium text-red-400">
            {load.message.startsWith("PR not found") ? "PR not found" : "Couldn't load findings"}
          </div>
          <div className="text-body text-fg-muted">{load.message}</div>
        </div>
      </Centered>
    );
  if (load.status === "empty") return <FirstRun revuiDir={load.revuiDir} />;
  if (currentId === null && !load.doc.overview && findings.length > 0) return <Centered>Loading review…</Centered>;

  return (
    <>
      <ReviewSurface
        doc={load.doc}
        prKey={load.prKey}
        proposed={load.proposed}
        posted={load.posted}
        onPosted={(posted) => setLoad((l) => (l.status === "ready" ? { ...l, posted } : l))}
        commentPrefix={load.commentPrefix}
        unreviewed={load.unreviewed}
        findings={findings}
        currentId={currentId}
        setCurrentId={setCurrentId}
        next={next}
        verdicts={verdicts}
        flushVerdicts={flush}
        goHome={goHome}
        setVerdict={setVerdict}
        verdictRef={verdictRef}
        stackRef={stackRef}
        expand={expand}
        sidebarCollapsed={sidebarCollapsed}
        setSidebarCollapsed={setSidebarCollapsed}
      />
      {helpOpen && <ShortcutHelp onClose={() => setHelpOpen(false)} />}
      {saveError && (
        <div className="fixed bottom-3 left-3 z-50 rounded-md border border-red-500/40 bg-red-950/80 px-3 py-2 text-small text-red-300">
          Couldn't save verdicts: {saveError}
        </div>
      )}
    </>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex h-screen items-center justify-center px-6 text-center text-fg-secondary">{children}</div>;
}

// First run: an empty ~/.revui is expected, not a failure. Point the
// cloner at the producer step and the path findings land in. The full tutorial
// lives in SETUP.md, not duplicated here.
function FirstRun({ revuiDir }: { revuiDir?: string }) {
  const base = revuiDir ?? "~/.revui";
  return (
    <Centered>
      <div className="max-w-md space-y-3">
        <div className="text-title font-semibold text-fg-emphasis">No reviews yet</div>
        <p className="text-body leading-relaxed text-fg-muted">
          Findings appear here once your producer skill writes them. Run your review wrapper against a PR, then reload.
        </p>
        <p className="text-body leading-relaxed text-fg-muted">
          They land in{" "}
          <code className="rounded bg-canvas-subtle px-1 py-0.5 font-mono text-code text-amber-200">
            {base}/&lt;owner&gt;/&lt;repo&gt;/&lt;number&gt;/findings.json
          </code>
          . See <span className="font-mono text-fg-secondary">SETUP.md</span> to wrap your reviewer.
        </p>
      </div>
    </Centered>
  );
}
