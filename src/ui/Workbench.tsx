import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Copy,
  Lightbulb,
  RotateCcw,
  Undo2,
  Play,
  ListOrdered,
} from "lucide-react";
import { actionLabel, type Lab } from "../content";
import {
  useSession,
  fitsSource,
  sourceByteLength,
  SOURCE_LIMIT_BYTES,
  prefersPlainText,
  savePlainText,
  draftCheck,
  roles,
  type Role,
  type Progress,
} from "../session";
import { toggleBookmark, useBookmarks } from "../session/bookmarks";
import {
  diagnose,
  replay,
  checkTest,
  hasInvalidExpected,
  suite,
  review,
  formatAtPath,
  type CaseResult,
  type TestComparison,
} from "../grading/roles";
import type { Action, State } from "../runner/engine";
import { Tabs, Count, Diff, next, title, link, roleUrl } from "./App";
import { Simulation, Evidence, SnapshotControls } from "./Simulation";
import { Steps } from "./Steps";
import { undoLastEvent } from "./undoTrace";
import type { DraftSelection } from "./Editor";
import s from "./App.module.css";
const Editor = lazy(() => import("./Editor"));
const headings = {
  detective: "Diagnose the bug",
  tester: "Write a regression test",
  developer: "Fix the JavaScript",
  reviewer: "Review the patch",
};
const instructions = {
  detective:
    "Use the app to reproduce the report. Find the first event that behaves unexpectedly.",
  tester:
    "Build a sequence that fails on the original and passes on the reference. Assert the final value.",
  developer:
    "Edit step(state, action) to return the correct next state. Pass every check to complete this role.",
  reviewer:
    "Run the patch against the test cases. Find a failing case to request changes or pass the full suite to approve.",
};
type Verdict = {
  passed: boolean;
  message: string;
  comparison?: TestComparison;
};
type CasePreview = {
  title: string;
  step: number;
  actions: Action[];
  rows: State[];
  source: string;
};
export function Workbench({
  lab,
  role,
  number,
}: {
  lab: Lab;
  role: Role;
  number: string;
}) {
  const {
    progress: p,
    snapshot,
    status,
    update,
    revealHint,
    operate,
    busy,
    stop,
    resolve,
    reset,
    staleDraft,
    checkpoint,
    saveCheckpoint,
    restoreCheckpoint,
  } = useSession(lab, role);
  const bookmarked = useBookmarks().includes(lab.id);
  const [rows, setRows] = useState<State[]>([]),
    [results, setResults] = useState<CaseResult[]>([]),
    [viewingStep, setViewingStep] = useState<number | null>(null);
  const [casePreview, setCasePreview] = useState<CasePreview | null>(null);
  const [previewViewingStep, setPreviewViewingStep] = useState<number | null>(
    null,
  );
  const [plain, setPlain] = useState(prefersPlainText),
    [show, setShow] = useState(false);
  const [outcome, setOutcome] = useState<Verdict>(),
    [fixture, setFixture] = useState("");
  const [retry, setRetry] = useState<() => void>();
  const [previewError, setPreviewError] = useState<string>();
  const [previewRetry, setPreviewRetry] = useState<() => void>();
  const [expectedInvalid, setExpectedInvalid] = useState(false),
    [expectedFocusTick, setExpectedFocusTick] = useState(0);
  const expectedInputRef = useRef<HTMLInputElement>(null);
  const expectedErrorId = useId();
  const checkpointHelpId = useId();
  const [storageNotice, setStorageNotice] = useState<string>();
  const [shareNotice, setShareNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const directUrl = roleUrl(lab, role);
  const shareTargetRef = useRef(directUrl);
  shareTargetRef.current = directUrl;
  useEffect(() => {
    setShareNotice(null);
  }, [lab.id, role]);
  const announcedSessionOnly = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const focusOriginRef = useRef<Element | null>(null);
  const pendingSelectionRef = useRef<DraftSelection | null>(null);
  const [comparing, setComparing] = useState(false);
  const captureSelectionRef = useRef<(() => DraftSelection | null) | null>(
    null,
  );
  useLayoutEffect(() => {
    if (!plain || !pendingSelectionRef.current || !textareaRef.current) return;
    const el = textareaRef.current;
    const { anchor, head } = pendingSelectionRef.current;
    pendingSelectionRef.current = null;
    focusOriginRef.current = null;
    el.focus();
    el.setSelectionRange(
      Math.min(anchor, head),
      Math.max(anchor, head),
      anchor > head ? "backward" : "forward",
    );
  }, [plain]);
  function toggleEditorMode() {
    focusOriginRef.current = document.activeElement;
    if (plain) {
      const el = textareaRef.current;
      pendingSelectionRef.current = el
        ? el.selectionDirection === "backward"
          ? { anchor: el.selectionEnd, head: el.selectionStart }
          : { anchor: el.selectionStart, head: el.selectionEnd }
        : null;
    } else {
      if (captureSelectionRef.current) {
        pendingSelectionRef.current = captureSelectionRef.current();
        captureSelectionRef.current = null;
      }
    }
    setPlain(!plain);
    savePlainText(!plain);
  }
  useEffect(() => {
    if (status === "session-only") {
      if (!announcedSessionOnly.current) {
        announcedSessionOnly.current = true;
        setStorageNotice("Session only · Storage unavailable");
      }
    } else if (status === "saved") {
      announcedSessionOnly.current = false;
      setStorageNotice(undefined);
    }
  }, [status]);
  const trace = p.traces[role],
    hints = p.hints[role],
    remaining = next(p);
  const patch = lab.candidates.find((c) => c.id === p.candidate)!;
  const decision = p.reviews[p.candidate];
  const totalPatches = lab.candidates.length;
  const reviewedCount = lab.candidates.filter(
    (c) => p.reviews[c.id]?.passed,
  ).length;
  const remainingCount = totalPatches - reviewedCount;
  const selectedFixture = fixture
    ? lab.fixtures.find((f) => f.id === fixture)
    : undefined;

  const example = lab.fixtures.find((f) => f.id === lab.example)!.actions;
  const isReview = role === "reviewer",
    isDev = role === "developer",
    isTest = role === "tester",
    draft = isDev && !!p.draftPreview;
  const variant = isReview
    ? patch.title
    : draft || casePreview?.source === p.source
      ? "Draft"
      : "Original";
  const source = isReview ? patch.source : draft ? p.source : lab.original;
  const activeCasePreview =
    casePreview?.source === p.source ? casePreview : null;
  // Until replay succeeds, trace-based controls would contradict the initial state.
  const restoringTrace = trace.length > 0 && !rows.length;
  const restoringSimulation = !activeCasePreview && restoringTrace;
  const simulationActions = activeCasePreview?.actions ?? trace;
  const simulationRows = activeCasePreview?.rows ?? rows;
  const simulationViewingStep = activeCasePreview
    ? previewViewingStep
    : viewingStep;
  function clear() {
    setOutcome(undefined);
    setRetry(undefined);
    setPreviewError(undefined);
    setPreviewRetry(undefined);
    setExpectedInvalid(false);
  }
  function edit(change: Partial<Progress>) {
    clear();
    update(change);
  }
  function report(message: string) {
    setOutcome({ passed: false, message });
  }
  async function execute(job: () => Promise<void>, isPreview = false) {
    if (isPreview) {
      setPreviewError(undefined);
      setPreviewRetry(undefined);
    } else {
      clear();
    }
    try {
      await job();
    } catch (error) {
      const e = error as Error & { step?: number };
      const message = (e.step ? "Step " + e.step + " · " : "") + e.message;
      if (isPreview) {
        setPreviewError(message);
        setPreviewRetry(() => () => execute(job, true));
      } else {
        report(message);
        setRetry(() => () => execute(job));
      }
    }
  }
  function play(
    actions: Action[],
    useDraft = draft,
    candidate = patch,
    restore = false,
    afterReplay?: () => void,
  ) {
    setCasePreview(null);
    const current = isReview
      ? candidate.source
      : useDraft
        ? snapshot().progress.source
        : lab.original;
    return execute(async () => {
      const snapshots = await operate(
        (_, signal) => replay(lab, current, actions, signal),
        restore
          ? undefined
          : () => ({
              traces: { ...p.traces, [role]: actions },
              ...(isDev ? { draftPreview: useDraft || undefined } : {}),
              ...(role === "detective" && p.event > actions.length
                ? { event: 0 }
                : {}),
            }),
      );
      if (snapshots) {
        setRows(snapshots);
        setViewingStep(null);
        afterReplay?.();
      }
    });
  }
  function handleUndoLastEvent() {
    if (busy || role !== "detective" || !trace.length) return;
    const undone = undoLastEvent(trace, p.event);
    const notice = undone.trace.length
      ? undone.clearedEvent
        ? "Removed the last event and cleared your selected event because it is no longer in the trace."
        : undefined
      : undone.clearedEvent
        ? "Removed the only event and cleared your selected event."
        : "Removed the only event.";
    if (!undone.trace.length) {
      stop();
      setRows([]);
      edit({
        traces: { ...p.traces, detective: [] },
        ...(undone.clearedEvent ? { event: 0 } : {}),
      });
      if (notice) setOutcome({ passed: false, message: notice });
      return;
    }
    void play(
      undone.trace,
      false,
      patch,
      false,
      notice ? () => setOutcome({ passed: false, message: notice }) : undefined,
    );
  }
  // Library and debrief read storage during render, before session cleanup.
  useLayoutEffect(() => {
    const flush = () => {
      if (snapshot().status === "saving") update({});
    };
    window.addEventListener("hashchange", flush, true);
    return () => window.removeEventListener("hashchange", flush, true);
  }, [snapshot, update]);
  function restorePreview() {
    // Reconstructing a saved preview must not send a second cross-tab edit.
    // The controller may have resolved a conflict since this render.
    const { traces, draftPreview, candidate } = snapshot().progress;
    const saved = lab.candidates.find((c) => c.id === candidate)!;
    if (traces[role].length)
      void play(traces[role], isDev && !!draftPreview, saved, true);
  }
  useEffect(restorePreview, []);
  useEffect(() => {
    if (expectedInvalid) expectedInputRef.current?.focus();
  }, [expectedInvalid, expectedFocusTick]);
  function changeSource(value: string) {
    if (!fitsSource(value))
      return report("Draft exceeds the 16 KiB limit. Shorten your change.");
    if (p.source === value) return;
    setCasePreview(null);
    edit({ source: value });
    if (draft) setRows([]);
  }
  function resetView() {
    setRows([]);
    setResults([]);
    setViewingStep(null);
    setCasePreview(null);
    setShow(false);
    clear();
  }
  function openDebriefIfReady() {
    const current = snapshot();
    if (current.status !== "conflict" && !next(current.progress))
      location.hash = link(lab, "debrief");
  }
  function finish(v: Verdict, completed = v.passed) {
    if (!completed || p.earned[role]) return setOutcome(v);
    // This check changed progress, so p is already out of date here.
    const { progress, status } = snapshot(),
      upcoming = next(progress);
    let { message } = v;
    if (upcoming || status === "conflict")
      message += ` Roles complete: ${roles.filter((r) => progress.earned[r]).length} of 4.`;
    // A conflict hides the Continue link until the learner resolves it.
    if (upcoming && status !== "conflict")
      message += ` Continue to ${title(upcoming)}.`;
    setOutcome({ ...v, message });
    openDebriefIfReady();
  }
  function resolveConflict(choice: "reload" | "keep") {
    resolve(choice);
    if (choice === "reload") {
      resetView();
      restorePreview();
    }
    openDebriefIfReady();
  }
  function submit() {
    if (busy) return;
    if (isReview) {
      const verdict = review(
        lab,
        patch.id,
        decision.approve,
        decision.reason,
        results,
      );
      if (verdict.passed)
        update({
          reviews: { ...p.reviews, [patch.id]: { ...decision, passed: true } },
        });
      finish(
        verdict,
        verdict.passed &&
          lab.candidates.every(
            (c) => c.id === patch.id || p.reviews[c.id].passed,
          ),
      );
      return;
    }
    if (isDev) return runSuite();
    void execute(async () => {
      const verdict = await operate(
        (_, signal) =>
          isTest
            ? checkTest(lab, p.test, signal)
            : diagnose(lab, trace, p.event, p.cause, signal),
        (v) =>
          v.passed
            ? isTest
              ? { accepted: p.test }
              : { earned: { ...p.earned, detective: true } }
            : {},
      );
      if (verdict) {
        if (isTest && !verdict.passed && hasInvalidExpected(lab, p.test)) {
          setExpectedInvalid(true);
          setExpectedFocusTick((n) => n + 1);
        } else {
          setExpectedInvalid(false);
        }
        finish(verdict);
      }
    });
  }
  function runSuite() {
    if (busy) return;
    // Preserve the exact submitted draft even if the interpreter throws
    // before the normal result commit and the learner immediately leaves.
    if (isDev && snapshot().status === "saving") update({});
    const code = isDev ? p.source : source;
    void execute(async () => {
      setResults([]);
      setCasePreview(null);
      const cases = await operate(
        (_, signal) =>
          suite(
            lab,
            code,
            isDev ? p.accepted : null,
            signal,
            fixture || undefined,
          ),
        (rows) =>
          isDev && rows.every((r) => r.passed)
            ? { earned: { ...p.earned, developer: true } }
            : {},
      );
      if (!cases) return;
      setResults(cases);
      if (isDev) {
        const passedCount = cases.filter((r) => r.passed).length;
        const totalCount = cases.length;
        const passed = cases.every((r) => r.passed);
        const summary = `${passedCount} of ${totalCount} checks passed.`;

        finish({
          passed,
          message: passed
            ? `Every check passed. ${summary}`
            : `Some checks failed. ${summary} Inspect the first mismatch below.`,
        });
      }
    });
  }
  function previewTestCase(result: CaseResult) {
    if (busy) return;
    const actions = result.actions.slice(0, result.step);
    const current = snapshot().progress.source;
    setCasePreview(null);
    void execute(async () => {
      const snapshots = await operate((_, signal) =>
        replay(lab, current, actions, signal),
      );
      if (!snapshots) return;
      setCasePreview({
        title: result.title,
        step: result.step,
        actions,
        rows: snapshots,
        source: current,
      });
      setPreviewViewingStep(null);
      document.getElementById("App")?.scrollIntoView({ block: "start" });
    }, true);
  }
  // Caught before the editor sees it: CodeMirror inserts a blank line on this key.
  function runFromEditor(e: KeyboardEvent) {
    if (e.key !== "Enter" || e.shiftKey || e.altKey) return;
    if (e.ctrlKey === e.metaKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) runSuite();
  }
  function jump(id: string) {
    document.getElementById(id)?.focus();
  }
  async function copyRoleLink() {
    const url = roleUrl(lab, role);
    if (!navigator.clipboard?.writeText) {
      setShareNotice({
        ok: false,
        message: `Clipboard unavailable. Copy this link manually: ${url}`,
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      if (shareTargetRef.current !== url) return;
      setShareNotice({
        ok: true,
        message: `Copied link for ${title(role)} (${lab.title}).`,
      });
    } catch {
      if (shareTargetRef.current !== url) return;
      setShareNotice({
        ok: false,
        message: `Could not copy automatically. Copy this link manually: ${url}`,
      });
    }
  }
  return (
    <>
      <div className={s.bar}>
        <a href="#/">
          <ArrowLeft />
          All labs
        </a>
        <span>
          {status === "saved"
            ? "Saved on this device"
            : status === "saving"
              ? "Saving…"
              : status === "session-only"
                ? "Session only · Storage unavailable"
                : "Another tab changed this lab"}
        </span>
      </div>
      {status === "conflict" && (
        <div className={s.actions} role="alert">
          Reload their changes or keep this tab’s progress?
          <button onClick={() => resolveConflict("reload")}>
            Reload changes
          </button>
          <button onClick={() => resolveConflict("keep")}>Keep this tab</button>
        </div>
      )}
      <div className={s.bar}>
        <h1>
          <small>Lab {number}</small> {lab.title}
        </h1>
        <button
          type="button"
          className={s.bookmark}
          aria-label={"Bookmark: " + lab.title}
          aria-pressed={bookmarked}
          onClick={() => toggleBookmark(lab.id)}
        >
          <Bookmark
            aria-hidden="true"
            fill={bookmarked ? "currentColor" : "none"}
          />
          Bookmark
        </button>
        <Count p={p} />
      </div>
      <p className={s.report}>{lab.report}</p>
      <p className={s.meta} role="group" aria-label="Lab metadata">
        <span>Revision {lab.revision}</span>
        <a href={`https://github.com/D1VYOM/BreakLab/tree/main/labs/${lab.id}`}>
          View lab source
        </a>
        <span>
          Lab ID: <code>{lab.id}</code>
        </span>
      </p>
      <div className={s.actions}>
        <button type="button" onClick={() => void copyRoleLink()}>
          <Copy aria-hidden="true" />
          Copy role link
        </button>
        <span>
          Share link: <code>{directUrl}</code>
        </span>
      </div>
      <div aria-live="polite">
        {shareNotice && (
          <p className={shareNotice.ok ? s.pass : s.error}>
            {shareNotice.message}
          </p>
        )}
      </div>

      <nav className={s.jump} aria-label="Jump to">
        {["App", "Task", "Evidence"].map((t) => (
          <button key={t} onClick={() => jump(t)}>
            {t}
          </button>
        ))}
      </nav>
      <div className={s.bench}>
        <Tabs lab={lab} p={p} active={role} />
        <div className={s.grid}>
          <section
            id="App"
            tabIndex={-1}
            aria-labelledby="app-heading"
            className={s.sim}
          >
            <div className={s.bar}>
              <h2 id="app-heading">
                {lab.view.kind === "shop"
                  ? "Stationery shop"
                  : lab.view.kind === "receipt"
                    ? "Coupon desk"
                    : "Search results"}
              </h2>
              <span className={s.badge}>{variant}</span>
            </div>
            {activeCasePreview && (
              <div
                className={s.ticket}
                role="group"
                aria-label="Developer test preview"
              >
                <strong>Developer test preview</strong>
                <p role="status">
                  Showing {activeCasePreview.title} through step{" "}
                  {activeCasePreview.step}:{" "}
                  {actionLabel(
                    lab,
                    activeCasePreview.actions,
                    activeCasePreview.step - 1,
                  )}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setCasePreview(null)}
                >
                  Return to simulation
                </button>
              </div>
            )}
            {previewError && (
              <p className={s.error} role="alert">
                Preview failed: {previewError}
              </p>
            )}
            {previewRetry && (
              <button
                type="button"
                disabled={busy}
                onClick={previewRetry}
              >
                Retry preview
              </button>
            )}
            {restoringSimulation ? (
              // The task's persistent status already announces busy and error states.
              <p>
                {busy
                  ? "Restoring steps for " + variant + "…"
                  : "Replay steps to restore the simulation for " +
                    variant +
                    "."}
              </p>
            ) : (
              (() => {
                const isViewingHistory =
                  simulationViewingStep !== null &&
                  simulationViewingStep < simulationRows.length;
                const inspectedState = isViewingHistory
                  ? simulationViewingStep === 0
                    ? lab.view.initial
                    : simulationRows[simulationViewingStep - 1]
                  : (simulationRows.at(-1) ?? lab.view.initial);
                return (
                  <>
                    <Simulation
                      lab={lab}
                      actions={simulationActions}
                      busy={busy || isViewingHistory || !!activeCasePreview}
                      state={inspectedState}
                      play={(a) => {
                        if (!isViewingHistory && !activeCasePreview) void play(a);
                      }}
                    />
                    <SnapshotControls
                      lab={lab}
                      actions={simulationActions}
                      total={simulationRows.length}
                      viewingStep={simulationViewingStep}
                      busy={busy}
                      onSelect={
                        activeCasePreview
                          ? setPreviewViewingStep
                          : setViewingStep
                      }
                    />
                  </>
                );
              })()
            )}
            {(isDev || isReview) && (
              <button disabled={busy} onClick={() => void play(example)}>
                Load example
              </button>
            )}
            {!busy && restoringSimulation && (
              <button onClick={restorePreview}>Replay steps</button>
            )}
          </section>
          <section
            id="Task"
            tabIndex={-1}
            aria-labelledby="task-heading"
            className={s.task}
          >
            <h2 id="task-heading">{headings[role]}</h2>
            <p>{instructions[role]}</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              {role === "detective" && (
                <>
                  <label>
                    First unexpected event
                    <select
                      disabled={busy}
                      required
                      value={p.event || ""}
                      onChange={(e) => edit({ event: +e.target.value })}
                    >
                      <option value="">
                        {trace.length
                          ? "Choose an event"
                          : "Record an event in the app"}
                      </option>
                      {trace.map((_, i) => (
                        <option key={i} value={i + 1}>
                          {i + 1}. {actionLabel(lab, trace, i)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Likely cause
                    <select
                      disabled={busy}
                      required
                      value={p.cause}
                      onChange={(e) => edit({ cause: e.target.value })}
                    >
                      <option value="">Choose a cause</option>
                      {lab.causes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              {isTest && (
                <>
                  <h3>Scratch slot</h3>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      edit({
                        test: p.scratch ?? {
                          actions: [],
                          field: lab.view.fields[0].path,
                          value: "",
                        },
                        scratch: p.test,
                      })
                    }
                  >
                    Swap with scratch slot
                  </button>
                  <p>
                    <small>
                      Scratch slot: {p.scratch?.actions.length ?? 0} actions
                    </small>
                  </p>
                  <h3>Current draft</h3>
                  <Steps
                    lab={lab}
                    test={p.test}
                    accepted={p.accepted}
                    edit={(test) => edit({ test })}
                    copy={trace.length ? trace : p.traces.detective}
                    example={example}
                    expectedInputRef={expectedInputRef}
                    expectedInvalid={expectedInvalid}
                    expectedErrorId={expectedErrorId}
                  />
                </>
              )}
              {isReview && (
                <>
                  <label>
                    Patch
                    <select
                      value={patch.id}
                      onChange={(e) => {
                        const candidate = lab.candidates.find(
                          (c) => c.id === e.target.value,
                        )!;
                        setResults([]);
                        setRows([]);
                        edit({ candidate: candidate.id });
                        if (trace.length) void play(trace, false, candidate);
                      }}
                    >
                      {lab.candidates.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                          {p.reviews[c.id].passed ? " · Reviewed" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p>
                    <small>
                      {reviewedCount} of {totalPatches} patches reviewed ·{" "}
                      {remainingCount} remaining
                    </small>
                  </p>

                  <Diff lab={lab} source={source} />
                  <label>
                    Test case
                    <select
                      value={fixture}
                      disabled={busy}
                      onChange={(e) => {
                        setFixture(e.target.value);
                        setResults([]);
                        clear();
                      }}
                    >
                      <option value="">Full suite</option>
                      {lab.fixtures.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selectedFixture && (
                    <section aria-label="Fixture actions">
                      <p>
                        <small>Actions in this fixture</small>
                      </p>
                      <ol className={s.events}>
                        {selectedFixture.actions.map((_, i) => (
                          <li key={i}>
                            {i + 1}.{" "}
                            {actionLabel(lab, selectedFixture.actions, i)}
                          </li>
                        ))}
                      </ol>
                    </section>
                  )}
                  <button type="button" aria-disabled={busy} onClick={runSuite}>
                    <Play />
                    Run evidence
                  </button>
                  <Results cases={results} />
                  <label>
                    Verdict
                    <select
                      disabled={busy}
                      required
                      aria-describedby="verdict-hint"
                      value={
                        decision.approve === null
                          ? ""
                          : decision.approve
                            ? "approve"
                            : "reject"
                      }
                      onChange={(e) =>
                        edit({
                          reviews: {
                            ...p.reviews,
                            [patch.id]: {
                              ...decision,
                              approve: e.target.value
                                ? e.target.value === "approve"
                                : null,
                            },
                          },
                        })
                      }
                    >
                      <option value="">Choose a verdict</option>
                      <option value="approve">Approve</option>
                      <option value="reject">Request changes</option>
                    </select>
                  </label>
                  <small id="verdict-hint">
                    Approve needs a passing full suite. Request changes needs a
                    failing test case.
                  </small>
                  <label>
                    Reason
                    <select
                      disabled={busy}
                      required
                      value={decision.reason}
                      onChange={(e) =>
                        edit({
                          reviews: {
                            ...p.reviews,
                            [patch.id]: { ...decision, reason: e.target.value },
                          },
                        })
                      }
                    >
                      <option value="">Choose a reason</option>
                      {lab.reasons.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              {isDev && (
                <p id="draft-check">
                  <small>{draftCheck(lab, p)}</small>
                </p>
              )}
              <div className={s.actions}>
                <button
                  className={s.primary}
                  aria-disabled={busy}
                  aria-describedby={isDev ? "draft-check" : undefined}
                >
                  {isDev
                    ? "Run checks"
                    : isTest
                      ? "Check test"
                      : isReview
                        ? "Submit review"
                        : "Check diagnosis"}
                  <ArrowRight />
                </button>
                {isDev && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void play(trace.length ? trace : example, true)
                      }
                    >
                      Try draft
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void play(trace.length ? trace : example, false)
                      }
                    >
                      Try original
                    </button>
                  </>
                )}
                {hints < 3 && (
                  <button
                    className={s.hint}
                    type="button"
                    aria-label={`Reveal hint ${hints + 1} of 3`}
                    disabled={busy}
                    onClick={revealHint}
                  >
                    <Lightbulb />
                    Hint {hints + 1} of 3
                  </button>
                )}
              </div>
            </form>

            <div role="status" aria-atomic="false">
              {busy
                ? "Running JavaScript in isolation…"
                : outcome && (
                    <>
                      <p
                        id={expectedInvalid ? expectedErrorId : undefined}
                        className={outcome.passed ? s.pass : s.error}
                      >
                        {outcome.message}
                      </p>
                      {isTest && outcome.comparison && (
                        <div
                          className={s.ticket}
                          role="region"
                          aria-label="Final value comparison"
                        >
                          <strong>Final value comparison</strong>
                          <div>
                            <span>Expected</span>
                            <b>{outcome.comparison.expected}</b>
                          </div>
                          <div>
                            <span>Original</span>
                            <b>{outcome.comparison.original}</b>
                          </div>
                          <div>
                            <span>Reference</span>
                            <b>{outcome.comparison.reference}</b>
                          </div>
                        </div>
                      )}
                    </>
                  )}
              {storageNotice && <p>{storageNotice}</p>}
            </div>
            {busy && (
              <button
                onClick={() => {
                  stop();
                  report("Run stopped. No score changed.");
                }}
              >
                Stop
              </button>
            )}
            {retry && <button onClick={retry}>Retry</button>}
            {p.earned[role] && status !== "conflict" && (
              <a className={s.next} href={link(lab, remaining ?? "debrief")}>
                {remaining ? "Continue to " + title(remaining) : "View debrief"}
                <ArrowRight />
              </a>
            )}
            {isReview && !p.earned.reviewer && decision.passed && (
              <p>Select another patch to finish your review.</p>
            )}
            {lab.hints.slice(0, hints).map((h, i) => (
              <p className={s.tip} key={i}>
                Hint {i + 1} · {h}
              </p>
            ))}
            {isTest && p.accepted && (
              <>
                <h3>Accepted case</h3>
                <p>
                  <small>
                    {p.accepted.actions.length}{" "}
                    {p.accepted.actions.length === 1 ? "action" : "actions"},
                    used by the Developer checks
                  </small>
                </p>
              </>
            )}
            {isDev && (
              <>
                <Results
                  cases={results}
                  stale={results.length > 0 && results[0].source !== p.source}
                  onPreview={previewTestCase}
                  previewBusy={busy}
                />
                <div className={s.bar}>
                  <small>
                    Ctrl+Enter or ⌘+Enter in the editor runs the checks. Escape
                    then Tab to leave the editor. Draft size:{" "}
                    {sourceByteLength(p.source)} / {SOURCE_LIMIT_BYTES} bytes
                    (16 KiB limit).
                  </small>
                  <button onClick={toggleEditorMode}>
                    {plain ? "Code editor" : "Plain text"}
                  </button>
                </div>
                <div className={s.editor} onKeyDownCapture={runFromEditor}>
                  {plain ? (
                    <textarea
                      ref={textareaRef}
                      spellCheck={false}
                      aria-label="JavaScript draft"
                      rows={14}
                      value={p.source}
                      onChange={(e) => changeSource(e.target.value)}
                    />
                  ) : (
                    <Suspense fallback={<p>Loading editor…</p>}>
                      <Editor
                        value={p.source}
                        onChange={changeSource}
                        onLimit={() =>
                          report("Draft exceeds the 16 KiB limit.")
                        }
                        selectionRef={pendingSelectionRef}
                        captureSelectionRef={captureSelectionRef}
                        focusOriginRef={focusOriginRef}
                      />
                    </Suspense>
                  )}
                </div>
                <details>
                  <summary>Original function</summary>
                  <pre>{lab.original}</pre>
                </details>
                <details onToggle={(e) => setComparing(e.currentTarget.open)}>
                  <summary>Compare with original</summary>
                  {comparing && (
                    <div className={s.compare}>
                      <Diff
                        lab={lab}
                        source={p.source}
                        labels={["Original code", "Your draft"]}
                      />
                    </div>
                  )}
                </details>
                <button
                  onClick={() => {
                    if (
                      !confirm("Replace this draft with the original function?")
                    )
                      return;
                    if (p.source !== lab.original) saveCheckpoint(p.source);
                    changeSource(lab.original);
                  }}
                >
                  Restore original
                </button>
                {checkpoint && checkpoint !== p.source && (
                  <>
                    <button
                      type="button"
                      aria-describedby={checkpointHelpId}
                      onClick={() => {
                        if (restoreCheckpoint() !== null) {
                          setResults([]);
                          setRows([]);
                          void runSuite();
                        }
                      }}
                    >
                      Restore checkpoint
                    </button>
                    <small id={checkpointHelpId}>
                      Restore checkpoint replaces your current draft with the
                      saved one. Current draft: {draftStats(p.source)}. Saved
                      checkpoint: {draftStats(checkpoint)}. Run checks again
                      before relying on the result.
                    </small>
                  </>
                )}
                {staleDraft && (
                  <button
                    onClick={() => {
                      if (
                        !confirm(
                          "Replace this draft with one from an older revision?",
                        )
                      )
                        return;
                      if (p.source !== staleDraft) saveCheckpoint(p.source);
                      changeSource(staleDraft);
                    }}
                  >
                    Recover older draft
                  </button>
                )}
              </>
            )}
          </section>
        </div>
        <section
          className={s.evidence}
          id="Evidence"
          tabIndex={-1}
          aria-labelledby="evidence-heading"
        >
          <div className={s.bar}>
            <h2 id="evidence-heading">
              <ListOrdered /> Evidence · {trace.length}{" "}
              {trace.length === 1 ? "event" : "events"}
            </h2>
            <div className={s.actions}>
              {role === "detective" && (
                <button
                  type="button"
                  disabled={busy || trace.length === 0}
                  onClick={handleUndoLastEvent}
                  title={
                    p.event > 0 && p.event === trace.length
                      ? "Removes the last event and clears your selected event"
                      : "Removes the last event and replays the remaining steps"
                  }
                >
                  <Undo2 />
                  Undo last event
                </button>
              )}
              <button
                aria-describedby="evidence-heading"
                disabled={trace.length === 0}
                onClick={() => {
                  stop();
                  setRows([]);
                  setCasePreview(null);
                  edit({
                    traces: { ...p.traces, [role]: [] },
                    ...(role === "detective" ? { event: 0 } : {}),
                  });
                }}
              >
                <RotateCcw />
                Restart simulation
              </button>
            </div>
          </div>
          {restoringTrace ? (
            <p>Events will appear after replay.</p>
          ) : (
            <Evidence lab={lab} actions={trace} rows={rows} />
          )}
        </section>
      </div>
      <div className={s.bar}>
        <button
          aria-expanded={show}
          aria-controls={show ? "solution" : undefined}
          onClick={() => {
            if (
              show ||
              confirm("Reveal the solution? This will not award credit.")
            )
              setShow(!show);
          }}
        >
          {show ? "Hide solution" : "Reveal solution"}
        </button>
        <button
          onClick={() => {
            if (
              confirm(
                "Permanently clear all drafts, traces and progress for this lab?",
              )
            ) {
              reset();
              resetView();
            }
          }}
        >
          Clear lab data
        </button>
      </div>
      {show && (
        <div
          id="solution"
          className={s.paper}
          role="region"
          aria-label="Solution"
        >
          <p>{lab.debrief}</p>
          <Diff lab={lab} source={lab.reference} />
        </div>
      )}
    </>
  );
}
function draftStats(text: string) {
  const lines = text.length === 0 ? 0 : text.split(/\r\n|\r|\n/).length;
  const bytes = sourceByteLength(text);
  return `${lines} ${lines === 1 ? "line" : "lines"}, ${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
}

// Only a panel that scrolls sideways needs a tab stop and a name.
function Snapshots({ label, text }: { label: string; text: string }) {
  const ref = useRef<HTMLPreElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setScrolls(el.scrollWidth > el.clientWidth);
    measure();
    // Also reports the first size when the closed result is opened.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);
  return (
    <pre
      ref={ref}
      {...(scrolls && { tabIndex: 0, role: "group", "aria-label": label })}
    >
      {text}
    </pre>
  );
}
function Results({
  cases,
  stale,
  onPreview,
  previewBusy = false,
}: {
  cases: CaseResult[];
  stale?: boolean;
  onPreview?: (result: CaseResult) => void;
  previewBusy?: boolean;
}) {
  const firstFailure = useRef<HTMLDetailsElement | null>(null);
  const firstFailedId = cases.find((c) => !c.passed)?.id;
  // Opens the first failing row where the learner is looking, without moving
  // their focus away from whatever they were doing.
  function jumpToFailure() {
    const row = firstFailure.current;
    if (!row) return;
    row.open = true;
    const reduce = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    )?.matches;
    row.scrollIntoView({
      block: "center",
      behavior: reduce ? "auto" : "smooth",
    });
  }
  function jumpToTask() {
    const task = document.getElementById("Task");
    task?.focus({ preventScroll: true });
    task?.scrollIntoView({ block: "start" });
  }
  return (
    <>
      {stale && <p>Stale results · Run checks again.</p>}
      {firstFailedId !== undefined && (
        <p>
          <button type="button" onClick={jumpToFailure}>
            Jump to the first failing check
          </button>
        </p>
      )}
      {cases.map((c) => (
        <details
          key={c.id}
          ref={c.id === firstFailedId ? firstFailure : undefined}
        >
          <summary>
            {c.passed ? "Pass" : "Fail"} · {c.title} · Step {c.step}
            {c.actionLabel && ` · ${c.actionLabel}`}
            {!c.passed && c.diff
              ? ` · ${c.diff} (actual: ${formatAtPath(c.actual, c.diff)}, expected: ${formatAtPath(c.expected, c.diff)})`
              : ""}
          </summary>
          <Snapshots
            label={"Actual and expected state · " + c.title}
            text={
              "Actual\n" +
              JSON.stringify(c.actual, null, 2) +
              "\nExpected\n" +
              JSON.stringify(c.expected, null, 2)
            }
          />
          {onPreview && (
            <button
              type="button"
              disabled={previewBusy}
              aria-label={`Preview ${c.title} through step ${c.step}`}
              onClick={() => onPreview(c)}
            >
              Preview in simulation through step {c.step}
            </button>
          )}
        </details>
      ))}
      {cases.length > 0 && (
        <p>
          <button type="button" onClick={jumpToTask}>
            Return to task
          </button>
        </p>
      )}
    </>
  );
}
