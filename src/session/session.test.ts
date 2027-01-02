// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, test, expect, vi } from "vitest";
import { cart } from "../content";
import { execute } from "../runner/engine";
import { diagnose, checkTest, suite, review, replay } from "../grading/roles";
import {
  key,
  load,
  loadCheckpoint,
  save,
  editSource,
  useSavedProgress,
  useSession,
  fitsSource,
  sourceByteLength,
  SOURCE_LIMIT_BYTES,
  prefersPlainText,
  savePlainText,
} from ".";

const actions = cart.fixtures.find((f) => f.id === "twice")!.actions;
const valid = { actions, field: "cart.notebook", value: "2" };
const signal = new AbortController().signal;
afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("diagnosis requires first divergent event and matching cause even after later clear", async () => {
  const a = [...actions, { type: "clear" }];
  expect((await diagnose(cart, a, 3, "add", signal, execute)).passed).toBe(
    false,
  );
  expect((await diagnose(cart, a, 4, "restore", signal, execute)).passed).toBe(
    false,
  );
  expect((await diagnose(cart, a, 3, "restore", signal, execute)).passed).toBe(
    true,
  );
});
test("assertion discriminates final values and rejects blank and impossible quantities", async () => {
  for (const value of ["", "0", "3", "2px"])
    expect(
      (await checkTest(cart, { ...valid, value }, signal, execute)).passed,
    ).toBe(false);
  expect((await checkTest(cart, valid, signal, execute)).passed).toBe(true);
  await expect(
    checkTest(
      cart,
      { ...valid, actions: [{ type: "invalid" }] },
      signal,
      execute,
    ),
  ).rejects.toThrow("Invalid event 1");
});
test("invalid states are errors, never evidence", async () => {
  await expect(
    replay(cart, "function step(){return {}}", actions, signal, execute),
  ).rejects.toMatchObject({ kind: "invalid-state", step: 1 });
});
test("suite checks intermediate state and adds the accepted test", async () => {
  const rows = await suite(
    cart,
    cart.original,
    valid,
    signal,
    undefined,
    execute,
  );
  expect(rows).toHaveLength(cart.fixtures.length + 1);
  expect(rows.at(-1)).toMatchObject({ passed: false, step: 3 });
  expect(rows.find((r) => r.id === "clear")?.passed).toBe(
    cart.fixtures.find((f) => f.id === "clear")!.outcomes.original === "pass",
  );
});
test("review requires evidence for this patch, correct reason and full suite to approve", async () => {
  const lab = {
    ...cart,
    candidates: [
      ...cart.candidates,
      {
        ...cart.candidates[0],
        id: "fixed",
        approve: true,
        source: cart.reference,
        reason: "copies",
      },
    ],
  };
  const rows = await suite(
    lab,
    lab.reference,
    null,
    signal,
    undefined,
    execute,
  );
  expect(review(lab, "fixed", true, "copies", rows.slice(1)).passed).toBe(
    false,
  );
  expect(review(lab, "fixed", true, "copies", rows).passed).toBe(true);
  const failed = await suite(
    lab,
    lab.candidates[0].source,
    null,
    signal,
    "twice",
    execute,
  );
  expect(review(lab, "seed", false, "copies", failed).passed).toBe(false);
  expect(review(lab, "seed", false, "seed", failed).passed).toBe(true);
  expect(review(lab, "seed", false, "seed", rows).passed).toBe(false);
});
test.each(["cause", "event", "trace", "restart"] as const)(
  "changing Detective evidence (%s) clears only Detective credit",
  (change) => {
    const progress = load(cart);
    progress.traces.detective = actions;
    progress.traces.tester = actions;
    progress.event = 3;
    progress.cause = cart.cause;
    progress.accepted = valid;
    progress.source = cart.reference;
    progress.reviews.seed = { approve: false, reason: "seed", passed: true };
    progress.earned = {
      detective: true,
      tester: true,
      developer: true,
      reviewer: true,
    };
    save(progress);
    const session = renderHook(() => useSession(cart, "detective"));
    const patches = {
      cause: { cause: "add" },
      event: { event: 1 },
      trace: {
        traces: {
          ...progress.traces,
          detective: [...actions, { type: "clear" }],
        },
      },
      restart: { traces: { ...progress.traces, detective: [] }, event: 0 },
    };
    act(() => session.result.current.update(patches[change]));
    expect(session.result.current.progress.earned.detective).toBe(false);
    expect(load(cart)).toMatchObject({
      earned: { ...progress.earned, detective: false },
      accepted: valid,
      source: cart.reference,
      reviews: progress.reviews,
      traces: { tester: actions },
    });
    session.unmount();
  },
);

test("equal diagnosis evidence and unrelated edits preserve Detective credit", () => {
  const session = renderHook(() => useSession(cart, "detective"));
  const { update, progress } = session.result.current;
  act(() =>
    update({
      traces: { ...progress.traces, detective: actions },
      cause: cart.cause,
      event: 3,
    }),
  );
  act(() => update({ earned: { ...progress.earned, detective: true } }));
  act(() =>
    update({
      traces: {
        ...progress.traces,
        detective: structuredClone(actions),
        tester: actions,
      },
      cause: cart.cause,
      event: 3,
      test: valid,
    }),
  );
  expect(load(cart).earned.detective).toBe(true);
  session.unmount();
});

test("developer credit follows the source and accepted case, pending test edits preserve both", () => {
  const session = renderHook(() => useSession(cart, "developer"));
  act(() =>
    session.result.current.update({ source: cart.reference, accepted: valid }),
  );
  act(() =>
    session.result.current.update({
      earned: { ...session.result.current.progress.earned, developer: true },
    }),
  );
  act(() => session.result.current.update({ test: { ...valid, value: "0" } }));
  const completed = load(cart);
  expect(completed.earned.developer).toBe(true);
  expect(editSource(completed, "changed").earned.developer).toBe(false);
  act(() =>
    session.result.current.update({
      accepted: { ...valid, actions: actions.slice(1), value: "1" },
    }),
  );
  expect(load(cart).earned.developer).toBe(false);
  session.unmount();
});
test("saves independent traces, rejects corrupted records and offers older source without credit", () => {
  const p = load(cart);
  save({
    ...p,
    source: "draft",
    traces: { ...p.traces, detective: actions },
    earned: { ...p.earned, developer: true },
  });
  expect(load(cart).traces.tester).toEqual([]);
  expect(load(cart).traces.detective).toEqual(actions);
  const next = renderHook(() => useSession({ ...cart, revision: 2 }, "tester"));
  expect(next.result.current.staleDraft).toBe("draft");
  expect(next.result.current.progress.earned.developer).toBe(false);
  next.unmount();
  localStorage.setItem(localStorage.key(0)!, "{");
  expect(load(cart).source).toBe(cart.original);
});
test("records without a draft preview marker load as Original and keep progress", () => {
  const p = load(cart);
  const older = {
    ...p,
    source: "draft",
    traces: { ...p.traces, developer: actions },
    earned: { ...p.earned, developer: true },
  };
  save(older);
  const k = localStorage.key(0)!;
  expect(JSON.parse(localStorage.getItem(k)!)).not.toHaveProperty(
    "draftPreview",
  );
  expect(load(cart)).toEqual(older);
  expect(load(cart).draftPreview).toBeUndefined();
  // An unreadable marker falls back to Original without losing the draft.
  localStorage.setItem(k, JSON.stringify({ ...older, draftPreview: "yes" }));
  expect(load(cart)).toEqual(older);
});
test("a draft preview lasts until its source changes, whatever the developer credit", () => {
  const s = renderHook(() => useSession(cart, "developer"));
  act(() => s.result.current.update({ source: "first" }));
  act(() =>
    s.result.current.update({
      traces: { ...s.result.current.progress.traces, developer: actions },
      draftPreview: true,
    }),
  );
  expect(load(cart)).toMatchObject({ source: "first", draftPreview: true });
  expect(load(cart).earned.developer).toBe(false);
  act(() =>
    s.result.current.update({
      earned: { ...s.result.current.progress.earned, developer: true },
    }),
  );
  expect(load(cart).draftPreview).toBe(true);
  act(() => s.result.current.update({ accepted: valid }));
  expect(load(cart).earned.developer).toBe(false);
  expect(load(cart).draftPreview).toBe(true);
  act(() =>
    s.result.current.update({
      earned: { ...s.result.current.progress.earned, developer: true },
    }),
  );
  act(() =>
    s.result.current.update({
      traces: { ...s.result.current.progress.traces, developer: actions },
      draftPreview: undefined,
    }),
  );
  expect(s.result.current.progress.draftPreview).toBeUndefined();
  expect(load(cart)).toMatchObject({
    source: "first",
    accepted: valid,
    earned: { developer: true },
  });
  expect(
    JSON.parse(localStorage.getItem(localStorage.key(0)!)!),
  ).not.toHaveProperty("draftPreview");
  act(() => s.result.current.update({ draftPreview: true }));
  act(() => s.result.current.update({ source: "second" }));
  expect(s.result.current.progress.draftPreview).toBeUndefined();
  s.unmount();
  expect(load(cart).source).toBe("second");
  expect(load(cart).draftPreview).toBeUndefined();
  expect(load(cart).traces.developer).toEqual(actions);
});
test("debounces draft for 300 ms and flushes on page hide", () => {
  vi.useFakeTimers();
  const s = renderHook(() => useSession(cart, "developer"));
  act(() => s.result.current.update({ source: "first" }));
  act(() => vi.advanceTimersByTime(299));
  expect(load(cart).source).toBe(cart.original);
  act(() => vi.advanceTimersByTime(1));
  expect(load(cart).source).toBe("first");
  act(() => s.result.current.update({ source: "second" }));
  act(() => {
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(load(cart).source).toBe("second");
  s.unmount();
});
test("another role visit keeps a run active until the other session saves a draft", async () => {
  vi.useFakeTimers();
  const first = renderHook(() => useSession(cart, "developer"));
  let run!: Promise<boolean | undefined>;
  let runSignal!: AbortSignal;
  let finish!: (value: boolean) => void;
  act(() => {
    run = first.result.current.operate((_, signal) => {
      runSignal = signal;
      return new Promise<boolean>((resolve) => {
        finish = resolve;
      });
    });
  });
  vi.advanceTimersByTime(1);
  const second = renderHook(() => useSession(cart, "tester"));
  const storageChanged = () =>
    window.dispatchEvent(
      new StorageEvent("storage", { key: localStorage.key(0) }),
    );

  act(storageChanged);
  expect(first.result.current).toMatchObject({ status: "saved", busy: true });
  expect(runSignal.aborted).toBe(false);
  expect(load(cart).lastRole).toBe("tester");

  act(() => {
    second.result.current.update({ source: "other tab draft" });
    vi.advanceTimersByTime(300);
    storageChanged();
  });
  expect(first.result.current).toMatchObject({
    status: "conflict",
    busy: false,
  });
  expect(runSignal.aborted).toBe(true);
  finish(true);
  await expect(run).resolves.toBeUndefined();
});

test("a pending draft save preserves a newer visit and still saves the draft", () => {
  vi.useFakeTimers();
  const first = renderHook(() => useSession(cart, "developer"));
  act(() => first.result.current.update({ source: "pending draft" }));
  act(() => vi.advanceTimersByTime(1));
  const second = renderHook(() => useSession(cart, "reviewer"));
  const { visited } = load(cart);
  act(() => {
    window.dispatchEvent(
      new StorageEvent("storage", { key: localStorage.key(0) }),
    );
    vi.advanceTimersByTime(299);
  });
  expect(first.result.current.status).toBe("saved");
  expect(load(cart)).toMatchObject({
    lastRole: "reviewer",
    visited,
    source: "pending draft",
  });
  second.unmount();
});

test("another tab cannot overwrite a draft without resolution", () => {
  const s = renderHook(() => useSession(cart, "developer"));
  act(() => s.result.current.update({ source: "mine" }));
  save({ ...load(cart), source: "theirs" });
  act(() => {
    window.dispatchEvent(
      new StorageEvent("storage", { key: localStorage.key(0) }),
    );
  });
  expect(s.result.current.status).toBe("conflict");
  expect(s.result.current.progress.source).toBe("mine");
  act(() => s.result.current.resolve("reload"));
  expect(s.result.current.progress.source).toBe("theirs");
  s.unmount();
});
test("hints cannot cancel a delayed run and work once it settles", async () => {
  const s = renderHook(() => useSession(cart, "developer"));
  let finish!: (value: boolean) => void;
  let run!: Promise<boolean | undefined>;
  let signal!: AbortSignal;
  act(() => {
    run = s.result.current.operate(
      (_, jobSignal) => {
        signal = jobSignal;
        return new Promise<boolean>((resolve) => {
          finish = resolve;
        });
      },
      (passed, p) => ({ earned: { ...p.earned, developer: passed } }),
    );
  });
  expect(s.result.current.busy).toBe(true);
  act(() => s.result.current.revealHint());
  expect(s.result.current.busy).toBe(true);
  expect(signal.aborted).toBe(false);
  expect(s.result.current.progress.hints.developer).toBe(0);
  expect(load(cart).hints.developer).toBe(0);

  await act(async () => {
    finish(true);
    expect(await run).toBe(true);
  });
  expect(s.result.current.busy).toBe(false);
  expect(s.result.current.progress.earned.developer).toBe(true);
  act(() => s.result.current.revealHint());
  expect(s.result.current.progress.hints.developer).toBe(1);
  expect(load(cart).hints.developer).toBe(1);
  expect(s.result.current.progress.earned.developer).toBe(true);
  act(() => {
    for (let i = 0; i < 3; i++) s.result.current.revealHint();
  });
  expect(load(cart).hints.developer).toBe(3);
  s.unmount();
});

test.each(["stop", "reset"] as const)(
  "%s still cancels a delayed run and ignores late success",
  async (cancel) => {
    const s = renderHook(() => useSession(cart, "developer"));
    let finish!: (value: boolean) => void;
    let run!: Promise<boolean | undefined>;
    let signal!: AbortSignal;
    act(() => {
      run = s.result.current.operate(
        (_, jobSignal) => {
          signal = jobSignal;
          return new Promise<boolean>((resolve) => {
            finish = resolve;
          });
        },
        (passed, p) => ({ earned: { ...p.earned, developer: passed } }),
      );
    });
    act(() => s.result.current[cancel]());
    expect(signal.aborted).toBe(true);
    expect(s.result.current.busy).toBe(false);
    await act(async () => {
      finish(true);
      expect(await run).toBeUndefined();
    });
    expect(load(cart).earned.developer).toBe(false);
    s.unmount();
  },
);

test("editing aborts outstanding work and ignores late success", async () => {
  const s = renderHook(() => useSession(cart, "developer"));
  let aborted = false;
  await act(async () => {
    const late = s.result.current.operate(
      async (_, signal) => {
        signal.addEventListener("abort", () => {
          aborted = true;
        });
        return true;
      },
      (_, p) => ({ earned: { ...p.earned, developer: true } }),
    );
    s.result.current.update({ source: "changed" });
    expect(await late).toBeUndefined();
  });
  expect(aborted).toBe(true);
  expect(s.result.current.progress.earned.developer).toBe(false);
  s.unmount();
});
test("blocked storage warns and retains in-session edits", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  const s = renderHook(() => useSession(cart, "developer"));
  act(() => s.result.current.update({ cause: "restore" }));
  expect(s.result.current.status).toBe("session-only");
  expect(load(cart).cause).toBe("restore");
  s.unmount();
});
test("saved progress re-renders only when its own keys change", () => {
  let renders = 0;
  const h = renderHook(() => {
    renders++;
    useSavedProgress([cart]);
  });
  const fire = (key: string | null) =>
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key })));
  localStorage.setItem("theme", "dark");
  fire("theme");
  expect(renders).toBe(1);
  save({ ...load(cart), visited: 1 });
  fire(localStorage.key(1));
  expect(renders).toBe(2);
  localStorage.clear();
  fire(null);
  expect(renders).toBe(3);
  h.unmount();
});
test("saved progress tolerates blocked storage", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  const h = renderHook(() => useSavedProgress([cart]));
  act(() => void window.dispatchEvent(new StorageEvent("storage")));
  h.unmount();
});
test("navigation flushes pending source before loading the new role", () => {
  const s = renderHook(
    (role: "developer" | "tester") => useSession(cart, role),
    { initialProps: "developer" as "developer" | "tester" },
  );
  act(() => s.result.current.update({ source: "mine" }));
  s.rerender("tester");
  expect(s.result.current.progress.source).toBe("mine");
  expect(s.result.current.status).toBe("saved");
  s.unmount();
});

test("draft checkpoint isolates per revision, restores, respects size limit, and clears on reset", () => {
  const nextRev = { ...cart, revision: cart.revision + 1 };
  const s = renderHook(() => useSession(cart, "developer"));

  // Save a bounded checkpoint before replacing draft.
  act(() => s.result.current.saveCheckpoint("function step(s) { return s; }"));
  expect(s.result.current.checkpoint).toBe("function step(s) { return s; }");
  expect(loadCheckpoint(cart)).toBe("function step(s) { return s; }");
  expect(loadCheckpoint(nextRev)).toBeNull();

  // Oversized checkpoint is ignored without overwriting the valid snapshot.
  act(() => s.result.current.saveCheckpoint("x".repeat(20000)));
  expect(s.result.current.checkpoint).toBe("function step(s) { return s; }");

  // Restore applies the checkpoint back to progress and removes the snapshot.
  act(() => {
    expect(s.result.current.restoreCheckpoint()).toBe(
      "function step(s) { return s; }",
    );
  });
  expect(s.result.current.progress.source).toBe(
    "function step(s) { return s; }",
  );
  expect(s.result.current.checkpoint).toBeNull();

  // Conflict reload captures the overwritten local draft into the checkpoint.
  act(() => s.result.current.update({ source: "local draft" }));
  save({ ...load(cart), source: "other tab draft", visited: Date.now() + 50 });
  act(() =>
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: `breaklab:v1:${cart.id}:${cart.revision}`,
      }),
    ),
  );
  act(() => s.result.current.resolve("reload"));
  expect(s.result.current.progress.source).toBe("other tab draft");
  expect(s.result.current.checkpoint).toBe("local draft");

  // Reset clears the checkpoint along with lab data.
  act(() => s.result.current.reset());
  expect(s.result.current.checkpoint).toBeNull();
  expect(loadCheckpoint(cart)).toBeNull();
  s.unmount();
});

test.each([
  { label: "keeps fresh unearned credit false", previouslyEarned: false },
  {
    label: "clears previously earned credit from a different source",
    previouslyEarned: true,
  },
])(
  "exact UTF-8 byte-limit draft checkpoint survives reload, restores, and $label",
  ({ previouslyEarned }) => {
    const prefix = "function step(state, action) { /* ";
    const suffix = " */ return state; }";
    const fillerBytes =
      SOURCE_LIMIT_BYTES -
      Buffer.byteLength(prefix, "utf8") -
      Buffer.byteLength(suffix, "utf8");
    const draft =
      prefix +
      "é".repeat(Math.floor(fillerBytes / 2)) +
      "a".repeat(fillerBytes % 2) +
      suffix;

    // Independent UTF-8 byte-length check and multibyte verification.
    expect(Buffer.byteLength(draft, "utf8")).toBe(SOURCE_LIMIT_BYTES);
    expect(sourceByteLength(draft)).toBe(SOURCE_LIMIT_BYTES);
    expect(draft.length).toBeLessThan(SOURCE_LIMIT_BYTES);
    expect(fitsSource(draft)).toBe(true);
    expect(draft).not.toBe(cart.original);
    expect(draft).not.toBe(cart.reference);

    if (previouslyEarned) {
      const prior = load(cart);
      save({
        ...prior,
        source: cart.reference,
        accepted: valid,
        earned: { ...prior.earned, developer: true },
      });
    }

    const expectedBefore = previouslyEarned ? cart.reference : cart.original;
    const initial = renderHook(() => useSession(cart, "developer"));
    expect(initial.result.current.progress.source).toBe(expectedBefore);
    expect(initial.result.current.progress.earned.developer).toBe(
      previouslyEarned,
    );

    act(() => initial.result.current.saveCheckpoint(draft));
    expect(initial.result.current.checkpoint).toBe(draft);
    expect(loadCheckpoint(cart)).toBe(draft);
    initial.unmount();

    // Verify the checkpoint persisted before remounting.
    expect(loadCheckpoint(cart)).toBe(draft);
    expect(load(cart).source).toBe(expectedBefore);
    expect(load(cart).earned.developer).toBe(previouslyEarned);

    const reloaded = renderHook(() => useSession(cart, "developer"));
    expect(reloaded.result.current.checkpoint).toBe(draft);

    act(() => {
      expect(reloaded.result.current.restoreCheckpoint()).toBe(draft);
    });
    expect(reloaded.result.current.progress.source).toBe(draft);
    expect(
      Buffer.byteLength(reloaded.result.current.progress.source, "utf8"),
    ).toBe(SOURCE_LIMIT_BYTES);
    expect(reloaded.result.current.checkpoint).toBeNull();
    expect(loadCheckpoint(cart)).toBeNull();
    expect(reloaded.result.current.progress.earned.developer).toBe(false);
    if (previouslyEarned) {
      expect(reloaded.result.current.progress.accepted).toEqual(valid);
    }

    // Unmount flushes the debounced source write through JSON serialization.
    reloaded.unmount();

    const persisted = load(cart);
    expect(persisted.source).toBe(draft);
    expect(Buffer.byteLength(persisted.source, "utf8")).toBe(
      SOURCE_LIMIT_BYTES,
    );
    expect(sourceByteLength(persisted.source)).toBe(SOURCE_LIMIT_BYTES);
    expect(persisted.earned.developer).toBe(false);
    expect(loadCheckpoint(cart)).toBeNull();
  },
);
test("partial review persists but only all candidates earn credit", () => {
  const lab = {
    ...cart,
    candidates: [
      ...cart.candidates,
      {
        ...cart.candidates[0],
        id: "fixed",
        approve: true,
        source: cart.reference,
        reason: "copies",
      },
    ],
  };
  const s = renderHook(() => useSession(lab, "reviewer"));
  const partial = {
    ...s.result.current.progress.reviews,
    seed: { approve: false, reason: "seed", passed: true },
  };
  act(() => s.result.current.update({ reviews: partial }));
  expect(load(lab).reviews.seed.passed).toBe(true);
  expect(load(lab).earned.reviewer).toBe(false);
  act(() =>
    s.result.current.update({
      reviews: {
        ...partial,
        fixed: { approve: true, reason: "copies", passed: true },
      },
    }),
  );
  expect(load(lab).earned.reviewer).toBe(true);
  const complete = s.result.current.progress.reviews;
  for (const change of [{ approve: true }, { reason: "copies" }]) {
    act(() =>
      s.result.current.update({
        reviews: { ...complete, seed: { ...complete.seed, ...change } },
      }),
    );
    expect(load(lab).reviews.seed.passed).toBe(false);
    expect(load(lab).reviews.fixed.passed).toBe(true);
    expect(load(lab).earned.reviewer).toBe(false);
    act(() => s.result.current.update({ reviews: complete }));
    expect(load(lab).earned.reviewer).toBe(true);
  }
  s.unmount();
});

test("oversized edits cannot corrupt existing saved progress", () => {
  expect(fitsSource("é".repeat(8192))).toBe(true);
  expect(fitsSource("é".repeat(8193))).toBe(false);
  const lab = { ...cart, revision: 9 };
  const s = renderHook(() => useSession(lab, "developer"));
  act(() => s.result.current.update({ cause: "restore" }));
  act(() => s.result.current.update({ source: "é".repeat(8193) }));
  s.unmount();
  expect(load(lab).source).toBe(cart.original);
  expect(load(lab).cause).toBe("restore");
});
test("an invalid pending action never discards the accepted test or developer draft", () => {
  save({
    ...load(cart),
    source: "my draft",
    accepted: valid,
    test: { ...valid, actions: [{ type: "invalid" }] },
  });
  expect(load(cart).source).toBe("my draft");
  expect(load(cart).accepted).toEqual(valid);
  expect(load(cart).test.actions).toEqual([]);
});
test("unresolved edits survive role changes and remount without overwriting another tab", () => {
  const s = renderHook(
    (role: "developer" | "tester") => useSession(cart, role),
    { initialProps: "developer" as "developer" | "tester" },
  );
  act(() => s.result.current.update({ source: "mine" }));
  save({ ...load(cart), source: "theirs" });
  act(() => {
    window.dispatchEvent(
      new StorageEvent("storage", { key: localStorage.key(0) }),
    );
  });
  act(() => s.result.current.update({ source: "latest" }));
  s.rerender("tester");
  expect(s.result.current.status).toBe("conflict");
  expect(s.result.current.progress.source).toBe("latest");
  expect(load(cart).source).toBe("theirs");
  s.unmount();
  const next = renderHook(() => useSession(cart, "developer"));
  expect(next.result.current.status).toBe("conflict");
  act(() => next.result.current.resolve("keep"));
  expect(load(cart).source).toBe("latest");
  next.unmount();
  const last = renderHook(() => useSession(cart, "developer"));
  expect(last.result.current.status).toBe("saved");
  last.unmount();
});
test("rejects oversized test edits without replacing the previous pending assertion", () => {
  const s = renderHook(() => useSession(cart, "tester"));
  act(() => s.result.current.update({ test: valid }));
  act(() =>
    s.result.current.update({ test: { ...valid, value: "a".repeat(121) } }),
  );
  expect(s.result.current.progress.test).toEqual(valid);
  expect(load(cart).test).toEqual(valid);
  s.unmount();
});
test("recovers from an oversized stored pending assertion independently", () => {
  save({
    ...load(cart),
    accepted: valid,
    source: "draft",
    test: { ...valid, value: "a".repeat(121) },
  });
  expect(load(cart).accepted).toEqual(valid);
  expect(load(cart).source).toBe("draft");
  expect(load(cart).test.value).toBe("");
});

test("reset clears all revisions and stale draft for one lab", () => {
  const p = load(cart);
  save({ ...p, source: "draft1" });
  const s = renderHook(() => useSession({ ...cart, revision: 2 }, "developer"));
  expect(s.result.current.staleDraft).toBe("draft1");
  act(() => s.result.current.reset());
  expect(s.result.current.staleDraft).toBeNull();
  expect(s.result.current.progress.source).toBe(cart.original);
  const keys = Object.keys(localStorage).filter((k) =>
    k.startsWith("breaklab:v1:" + cart.id + ":"),
  );
  expect(keys).toHaveLength(0);
  s.unmount();
  const s2 = renderHook(() => useSession(cart, "developer"));
  expect(s2.result.current.staleDraft).toBeNull();
  s2.unmount();
});

test("reset leaves a lab with a shared ID prefix untouched", () => {
  const p = load(cart);
  save({ ...p, source: "draft-cart" });
  const otherId = cart.id + "-extra";
  const otherLab = { ...cart, id: otherId, revision: 1 };
  const p2 = load(otherLab);
  save({ ...p2, source: "draft-other" });
  const s = renderHook(() => useSession(cart, "developer"));
  act(() => s.result.current.reset());
  const cartKeys = Object.keys(localStorage).filter((k) =>
    k.startsWith("breaklab:v1:" + cart.id + ":"),
  );
  expect(cartKeys).toHaveLength(0);
  const otherKeys = Object.keys(localStorage).filter((k) =>
    k.startsWith("breaklab:v1:" + otherId + ":"),
  );
  expect(otherKeys).toHaveLength(1);
  s.unmount();
});

test("reset removes a retained conflict copy", () => {
  const s = renderHook(() => useSession(cart, "developer"));
  act(() => s.result.current.update({ source: "mine" }));
  save({ ...load(cart), source: "theirs" });
  act(() => {
    window.dispatchEvent(
      new StorageEvent("storage", { key: localStorage.key(0) }),
    );
  });
  expect(s.result.current.status).toBe("conflict");
  s.unmount();
  const retained = renderHook(() => useSession(cart, "developer"));
  expect(retained.result.current.status).toBe("conflict");
  expect(retained.result.current.progress.source).toBe("mine");
  act(() => retained.result.current.reset());
  expect(retained.result.current.status).not.toBe("conflict");
  expect(retained.result.current.progress.source).toBe(cart.original);
  expect(retained.result.current.staleDraft).toBeNull();
  retained.unmount();
  const s2 = renderHook(() => useSession(cart, "developer"));
  expect(s2.result.current.status).not.toBe("conflict");
  expect(s2.result.current.progress.source).toBe(cart.original);
  s2.unmount();
});

test("reset cancels active work so late success cannot restore cleared progress", async () => {
  const s = renderHook(() => useSession(cart, "developer"));
  let finish!: (value: string) => void;
  let run!: Promise<string | undefined>;
  let signal!: AbortSignal;
  act(() => {
    run = s.result.current.operate(
      (_, jobSignal) => {
        signal = jobSignal;
        return new Promise<string>((resolve) => {
          finish = resolve;
        });
      },
      (source, p) => ({ source: p.source + source }),
    );
  });
  act(() => s.result.current.reset());
  expect(signal.aborted).toBe(true);
  expect(s.result.current.busy).toBe(false);
  await act(async () => {
    finish("-late");
    expect(await run).toBeUndefined();
  });
  expect(s.result.current.progress.source).toBe(cart.original);
  expect(load(cart).source).toBe(cart.original);
  const keys = Object.keys(localStorage).filter((k) =>
    k.startsWith("breaklab:v1:" + cart.id + ":"),
  );
  expect(keys).toHaveLength(0);
  s.unmount();
});

test("editor preference defaults to code and ignores unknown values", () => {
  expect(prefersPlainText()).toBe(false);
  savePlainText(true);
  expect(prefersPlainText()).toBe(true);
  savePlainText(false);
  expect(prefersPlainText()).toBe(false);
  localStorage.setItem("breaklab:editor", "vim");
  expect(prefersPlainText()).toBe(false);
});
test("blocked storage keeps the newest editor preference over the stored one", () => {
  savePlainText(true);
  const blocked = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(() => {
      throw new Error("quota");
    });
  savePlainText(false);
  expect(prefersPlainText()).toBe(false);
  // A successful write drops the in-memory copy, so it cannot leak onward.
  blocked.mockRestore();
  savePlainText(false);
  expect(localStorage.getItem("breaklab:editor")).toBe("code");
});
test("editor preference survives reset and never raises a tab conflict", () => {
  savePlainText(true);
  const s = renderHook(() => useSession(cart, "developer"));
  act(() => s.result.current.update({ source: "mine" }));
  act(() => {
    window.dispatchEvent(
      new StorageEvent("storage", { key: "breaklab:editor" }),
    );
  });
  expect(s.result.current.status).not.toBe("conflict");
  act(() => s.result.current.reset());
  expect(prefersPlainText()).toBe(true);
  s.unmount();
});

test("swapping the scratch slot survives reload and keeps accepted evidence", () => {
  const other = { ...valid, value: "7" };
  const s = renderHook(() => useSession(cart, "tester"));
  act(() =>
    s.result.current.update({ test: valid, accepted: valid, scratch: other }),
  );
  act(() =>
    s.result.current.update({
      earned: { ...s.result.current.progress.earned, developer: true },
    }),
  );
  act(() => s.result.current.update({ test: other, scratch: valid }));
  s.unmount();
  const saved = load(cart);
  expect(saved.test).toEqual(other);
  expect(saved.scratch).toEqual(valid);
  expect(saved.accepted).toEqual(valid);
  expect(saved.earned.developer).toBe(true);
  expect(saved.earned.tester).toBe(true);
});

test("restoring a checkpoint leaves another lab's draft and credit unchanged", () => {
  const other = { ...cart, id: cart.id + "-other" };
  const untouched = {
    ...load(other),
    source: "other draft",
    earned: { detective: true, tester: false, developer: true, reviewer: false },
  };
  save(untouched);
  const stored = localStorage.getItem(key(other));
  const s = renderHook(() => useSession(cart, "developer"));
  const o = renderHook(() => useSession(other, "developer"));
  act(() => s.result.current.saveCheckpoint("cart checkpoint"));
  act(() => o.result.current.saveCheckpoint("other checkpoint"));
  o.unmount();
  const before = localStorage.getItem(key(other));
  act(() => s.result.current.update({ source: "cart newer draft" }));
  act(() => void s.result.current.restoreCheckpoint());
  s.unmount();

  expect(load(cart).source).toBe("cart checkpoint");
  expect(localStorage.getItem(key(other))).toBe(before);
  expect(load(other).source).toBe("other draft");
  expect(load(other).earned).toEqual(JSON.parse(stored!).earned);
  expect(loadCheckpoint(other)).toBe("other checkpoint");
});
