import { useMemo, useSyncExternalStore } from "react";
import { z } from "zod";
import { same, validateActions, type Lab } from "../content";
import { expectation } from "../grading/roles";
import type { Action } from "../runner/engine";

export const roles = ["detective", "tester", "developer", "reviewer"] as const;
export type Role = (typeof roles)[number];
const byRole = <T>(value: T) => ({
  detective: value,
  tester: value,
  developer: value,
  reviewer: value,
});
const trace = z.array(z.record(z.string(), z.json())).max(20) as z.ZodType<
  Action[]
>;
const assertion = z.strictObject({
  actions: trace,
  field: z.string(),
  value: z.string().max(120),
  // One-based event to assert on; absent means the final event.
  event: z.int().min(1).max(20).optional().catch(undefined),
});
const decision = z.strictObject({
  approve: z.boolean().nullable(),
  reason: z.string(),
  passed: z.boolean(),
});
const schema = z.strictObject({
  id: z.string(),
  revision: z.int().positive(),
  lastRole: z.enum(roles),
  visited: z.int().nonnegative(),
  source: z.string().refine(fitsSource),
  traces: z.strictObject(byRole(trace)),
  // Set only while the Developer trace previews the current source.
  draftPreview: z.literal(true).optional().catch(undefined),
  hints: z.strictObject(byRole(z.int().min(0).max(3))),
  earned: z.strictObject(byRole(z.boolean())),
  event: z.int().min(0).max(20),
  cause: z.string(),
  test: assertion.catch(() => ({ actions: [], field: "", value: "" })),
  accepted: assertion.nullable(),
  scratch: assertion.optional().catch(undefined),
  candidate: z.string(),
  reviews: z.record(z.string(), decision),
});
export type Progress = z.infer<typeof schema>;
type Status = "saved" | "saving" | "session-only" | "conflict";

export function fresh(lab: Lab): Progress {
  return {
    id: lab.id,
    revision: lab.revision,
    lastRole: "detective",
    visited: 0,
    source: lab.original,
    traces: { detective: [], tester: [], developer: [], reviewer: [] },
    hints: byRole(0),
    earned: byRole(false),
    event: 0,
    cause: "",
    test: { actions: [], field: lab.view.fields[0].path, value: "" },
    accepted: null,
    candidate: lab.candidates[0].id,
    reviews: Object.fromEntries(
      lab.candidates.map((c) => [
        c.id,
        { approve: null, reason: "", passed: false },
      ]),
    ),
  };
}

export const key = (p: Pick<Progress, "id" | "revision">) =>
  "breaklab:v1:" + p.id + ":" + p.revision;
const checkpointKey = (p: Pick<Progress, "id" | "revision">) =>
  "breaklab:checkpoint:v1:" + p.id + ":" + p.revision;
const fallback = new Map<string, string>();
export function read(k: string) {
  if (fallback.has(k)) return fallback.get(k)!;
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function removeKey(k: string) {
  fallback.delete(k);
  try {
    localStorage.removeItem(k);
  } catch {
    /* Storage can be disabled. */
  }
}
export function loadCheckpoint(lab: Pick<Lab, "id" | "revision">): string | null {
  const raw = read(checkpointKey(lab));
  return raw !== null && fitsSource(raw) ? raw : null;
}

export function sameEvidence(before: string | null, after: string | null) {
  if (before === after) return true;
  if (before === null || after === null) return false;
  try {
    const evidence = (raw: string) => {
      const record = JSON.parse(raw);
      if (!record || typeof record !== "object" || Array.isArray(record))
        throw new Error("Invalid progress record");
      delete record.lastRole;
      delete record.visited;
      return record;
    };
    return same(evidence(before), evidence(after));
  } catch {
    return false;
  }
}
// A tab gets no storage event for its own writes.
const writeListeners = new Set<() => void>();
const wrote = () => writeListeners.forEach((listener) => listener());
export function onWrite(listener: () => void) {
  writeListeners.add(listener);
  return () => void writeListeners.delete(listener);
}
function write(k: string, raw: string) {
  try {
    localStorage.setItem(k, raw);
    fallback.delete(k);
  } catch {
    fallback.set(k, raw);
  }
}
/** Returns whether the browser stored it, and not only this tab. */
export function save(progress: Progress): boolean {
  const k = key(progress);
  write(k, JSON.stringify(progress));
  wrote();
  return !fallback.has(k);
}
// Outside every lab's prefix, so clearing lab data keeps the preference.
const editorKey = "breaklab:editor";
export const prefersPlainText = () => read(editorKey) === "plain";
export function savePlainText(plain: boolean): void {
  write(editorKey, plain ? "plain" : "code");
}
/** Throws when a record does not belong to this lab and revision. */
export function decode(lab: Lab, record: unknown): Progress {
  const p = schema.parse(record);
  if (
    key(p) !== key(lab) ||
    !lab.candidates.some((c) => c.id === p.candidate) ||
    Object.keys(p.reviews).length !== lab.candidates.length ||
    (p.cause && !lab.causes.some((c) => c.id === p.cause))
  )
    throw new Error("Progress does not match the lab");
  if (!lab.view.fields.some((f) => f.path === p.test.field))
    p.test = fresh(lab).test;
  for (const actions of Object.values(p.traces)) validateActions(lab, actions);
  try {
    validateActions(lab, p.test.actions);
  } catch {
    p.test.actions = [];
  }
  if (p.scratch) {
    try {
      if (!lab.view.fields.some((f) => f.path === p.scratch!.field))
        throw new Error("Invalid scratch field");
      validateActions(lab, p.scratch.actions);
    } catch {
      p.scratch = undefined;
    }
  }
  if (p.accepted) {
    validateActions(lab, p.accepted.actions);
    if (expectation(lab, p.accepted) === undefined)
      throw new Error("Invalid accepted test");
  }
  for (const c of lab.candidates) {
    const d = p.reviews[c.id];
    if (!d || (d.reason && !lab.reasons.some((r) => r.id === d.reason)))
      throw new Error("Invalid review");
  }
  p.earned.reviewer = lab.candidates.every((c) => p.reviews[c.id].passed);
  p.earned.tester = !!p.accepted;
  return p;
}
export function load(lab: Lab): Progress {
  try {
    const raw = read(key(lab));
    return raw ? decode(lab, JSON.parse(raw)) : fresh(lab);
  } catch {
    return fresh(lab);
  }
}

function onStorage(change: () => void) {
  const stop = onWrite(change);
  window.addEventListener("storage", change);
  return () => {
    stop();
    window.removeEventListener("storage", change);
  };
}
// Comparing the saved text skips renders for unrelated keys.
export function useSavedProgress(labs: Lab[]) {
  useSyncExternalStore(onStorage, () =>
    labs.map((lab) => read(key(lab))).join("\n"),
  );
}

function previousDraft(lab: Lab) {
  try {
    const prefix = "breaklab:v1:" + lab.id + ":";
    const revisions = Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix))
      .map((k) => Number(k.slice(prefix.length)))
      .filter((n) => n < lab.revision)
      .sort((a, b) => b - a);
    for (const revision of revisions) {
      const raw = read(key({ ...lab, revision }));
      if (!raw) continue;
      try {
        const p = schema.parse(JSON.parse(raw));
        if (
          p.id === lab.id &&
          p.revision === revision &&
          p.source !== lab.original
        )
          return p.source;
      } catch {
        continue;
      }
    }
  } catch {
    /* Storage can be disabled. */
  }
  return null;
}

export const SOURCE_LIMIT_BYTES = 16384;

export function sourceByteLength(source: string) {
  return new TextEncoder().encode(source).length;
}

export function fitsSource(source: string) {
  return (
    source.length <= SOURCE_LIMIT_BYTES &&
    sourceByteLength(source) <= SOURCE_LIMIT_BYTES
  );
}

export function editSource(p: Progress, source: string): Progress {
  return source === p.source
    ? p
    : {
        ...p,
        source,
        draftPreview: undefined,
        earned: { ...p.earned, developer: false },
      };
}

/** What is known about the exact code in the Developer draft. */
export function draftCheck(lab: Lab, p: Progress): string {
  // Editing the draft and accepting another test both take this credit back.
  if (p.earned.developer) return "This code has passed every check.";
  if (p.source === lab.original)
    return "This is the original code. You have not changed it yet.";
  return "This draft has no passing result. Run checks to test it.";
}

// Keep unresolved edits local to this tab until the learner chooses a version.
const conflicts = new Map<string, Progress>();
function controller(lab: Lab, role: Role) {
  const k = key(lab);
  const ck = checkpointKey(lab);
  let baseline = read(k);
  let state = {
    progress: load(lab),
    busy: false,
    status: "saved" as Status,
    staleDraft: previousDraft(lab),
    checkpoint: loadCheckpoint(lab),
  };
  let notify = () => {};
  const publish = (patch: Partial<typeof state>) => {
    state = { ...state, ...patch };
    notify();
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: AbortController | undefined;
  function stop() {
    if (!active) return;
    const job = active;
    active = undefined;
    job.abort();
    publish({ busy: false });
  }
  function conflict() {
    stop();
    clearTimeout(timer);
    publish({ status: "conflict" });
  }
  function flush() {
    clearTimeout(timer);
    if (state.status !== "saving") return;
    const stored = read(k);
    if (!sameEvidence(baseline, stored)) return conflict();
    let progress = state.progress;
    if (stored !== baseline) {
      const { lastRole, visited } = load(lab);
      // A delayed draft save can finish after a more recent visit.
      if (visited > progress.visited)
        progress = { ...progress, lastRole, visited };
    }
    save(progress);
    baseline = JSON.stringify(progress);
    publish({ progress, status: fallback.has(k) ? "session-only" : "saved" });
  }
  function update(patch: Partial<Progress>) {
    stop();
    if (patch.source !== undefined && !fitsSource(patch.source)) return;
    if (patch.test && !assertion.safeParse(patch.test).success) return;
    const before = state.progress;
    let p = { ...before, ...patch, lastRole: role, visited: Date.now() };
    if (patch.reviews) {
      for (const { id } of lab.candidates) {
        const previous = before.reviews[id];
        const next = patch.reviews[id];
        if (
          previous.passed &&
          (next.approve !== previous.approve || next.reason !== previous.reason)
        ) {
          p.reviews = { ...p.reviews, [id]: { ...next, passed: false } };
        }
      }
    }
    if (p.source !== before.source)
      p = editSource({ ...p, source: before.source }, p.source);
    if (
      p.event !== before.event ||
      p.cause !== before.cause ||
      !same(p.traces.detective, before.traces.detective)
    )
      p.earned = { ...p.earned, detective: false };
    if (!same(p.accepted, before.accepted))
      p.earned = { ...p.earned, developer: false };
    p.earned = {
      ...p.earned,
      tester: !!p.accepted,
      reviewer: lab.candidates.every((c) => p.reviews[c.id].passed),
    };
    clearTimeout(timer);
    if (state.status === "conflict") return publish({ progress: p });
    publish({ progress: p, status: "saving" });
    if (patch.source !== undefined && Object.keys(patch).length === 1)
      timer = setTimeout(flush, 300);
    else flush();
  }
  function revealHint() {
    if (state.busy) return;
    const hints = state.progress.hints;
    if (hints[role] >= 3) return;
    update({ hints: { ...hints, [role]: hints[role] + 1 } });
  }
  function external(event: StorageEvent) {
    if (
      (event.key === k || event.key === null) &&
      !sameEvidence(baseline, read(k))
    )
      conflict();
  }
  function saveCheckpoint(source: string) {
    if (!fitsSource(source)) return;
    write(ck, source);
    publish({ checkpoint: source });
  }
  function restoreCheckpoint(): string | null {
    const saved = loadCheckpoint(lab);
    if (saved === null) {
      publish({ checkpoint: null });
      return null;
    }
    removeKey(ck);
    publish({ checkpoint: null });
    update({ source: saved });
    return saved;
  }
  function resolve(choice: "reload" | "keep") {
    stop();
    conflicts.delete(k);
    const nextProgress = load(lab);
    if (choice === "reload" && state.progress.source !== nextProgress.source) {
      saveCheckpoint(state.progress.source);
    }
    baseline = read(k);
    if (choice === "reload")
      publish({ progress: nextProgress, status: "saved" });
    else {
      publish({ status: "saving" });
      flush();
    }
  }
  function reset() {
    stop();
    const prefix = "breaklab:v1:" + lab.id + ":";
    const cpPrefix = "breaklab:checkpoint:v1:" + lab.id + ":";
    let storageModified = true;
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith(prefix) || k.startsWith(cpPrefix)))
          keysToRemove.push(k);
      }
      for (const k of keysToRemove) localStorage.removeItem(k);
    } catch {
      storageModified = false;
    }
    for (const k of [...fallback.keys()]) {
      if (k.startsWith(prefix) || k.startsWith(cpPrefix)) fallback.delete(k);
    }
    wrote();
    conflicts.delete(key(lab));
    baseline = null;
    const freshProgress = fresh(lab);
    publish({
      progress: freshProgress,
      staleDraft: null,
      checkpoint: null,
      status: storageModified ? "saved" : "session-only",
    });
  }
  async function operate<T>(
    work: (p: Progress, signal: AbortSignal) => Promise<T>,
    commit?: (value: T, p: Progress) => Partial<Progress>,
  ) {
    if (active) return;
    const job = (active = new AbortController());
    publish({ busy: true });
    try {
      const result = await work(state.progress, job.signal);
      if (active !== job) return;
      active = undefined;
      publish({ busy: false });
      if (commit) update(commit(result, state.progress));
      return result;
    } catch (error) {
      if (job.signal.aborted) return;
      active = undefined;
      publish({ busy: false });
      throw error;
    }
  }
  function subscribe(listener: () => void) {
    notify = listener;
    window.addEventListener("pagehide", flush);
    window.addEventListener("storage", external);
    // The outgoing route may have flushed a pending draft after render.
    const pending = conflicts.get(k);
    if (pending) publish({ status: "conflict", progress: pending });
    else if (read(k) !== baseline) resolve("reload");
    update({});
    return () => {
      notify = () => {};
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("storage", external);
      stop();
      flush();
      if (state.status === "conflict") conflicts.set(k, state.progress);
    };
  }
  return {
    subscribe,
    snapshot: () => state,
    update,
    revealHint,
    stop,
    reset,
    resolve,
    saveCheckpoint,
    restoreCheckpoint,
    operate,
  };
}

export function useSession(lab: Lab, role: Role) {
  const session = useMemo(
    () => controller(lab, role),
    [lab.id, lab.revision, role],
  );
  const state = useSyncExternalStore(session.subscribe, session.snapshot);
  return { ...state, ...session };
}
