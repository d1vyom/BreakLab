
import { expect, test } from "vitest";
import { catalog, cart } from "../content";
import { EngineError, execute } from "../runner/engine";
import {
  checkTest,
  firstDiff,
  formatAtPath,
  formatDiffValue,
  replay,
  suite,
} from "./roles";

test("replay identifies a missing shop field at the first invalid event", async () => {
  const actions = cart.fixtures[0].actions.slice(0, 2);
  const initial = cart.view.initial;
  await expect(
    replay(cart, "", actions, new AbortController().signal, async () => [
      initial,
      { ...initial, cart: { notebook: 1 } },
    ]),
  ).rejects.toMatchObject({ step: 2, message: "Missing field cart.pencil." });
});

test("suite explains a wrong receipt type without printing the value", async () => {
  const receipt = catalog.find((lab) => lab.id === "coupon-boundary")!;
  await expect(
    suite(
      receipt,
      "",
      null,
      new AbortController().signal,
      undefined,
      async (_, initial, actions) =>
        actions.map(() => ({ ...initial, discount: "private".repeat(500) })),
    ),
  ).rejects.toMatchObject({ step: 1, message: "discount must be a number." });
});

test("replay limits unexpected field names and omits their values", async () => {
  const extra = { ...cart.view.initial, ["x".repeat(500)]: "private" };
  await expect(
    replay(
      cart,
      "",
      cart.fixtures[0].actions.slice(0, 1),
      new AbortController().signal,
      async () => [extra],
    ),
  ).rejects.toMatchObject({ message: `Unexpected field ${"x".repeat(39)}….` });
});

test("replay reports the step without exposing a disallowed search query", async () => {
  const search = catalog.find((lab) => lab.id === "stale-search")!;
  const actions = search.fixtures[0].actions.slice(0, 2);
  const initial = search.view.initial;
  await expect(
    replay(search, "", actions, new AbortController().signal, async () => [
      initial,
      { ...initial, query: "privatedraft" },
    ]),
  ).rejects.toMatchObject({
    kind: "invalid-state",
    step: 2,
    message: "Return a state that matches this lab's rules.",
  });
});

test("replay preserves interpreter errors", async () => {
  const error = new EngineError("invalid-state", 1);
  await expect(
    replay(
      cart,
      "",
      cart.fixtures[0].actions,
      new AbortController().signal,
      async () => {
        throw error;
      },
    ),
  ).rejects.toBe(error);
});

test("suite stops immediately when execution is aborted", async () => {
  const controller = new AbortController();
  let calls = 0;

  const runner = async (...args: Parameters<typeof execute>) => {
    calls++;
    const rows = await execute(...args);
    controller.abort();
    return rows;
  };

  await expect(
    suite(
      cart,
      cart.original,
      null,
      controller.signal,
      undefined,
      runner,
    ),
  ).rejects.toMatchObject({ name: "AbortError" });

  expect(calls).toBe(1);
});

test("suite uses the learner's own steps to label the first mismatch", async () => {
  const actions = [...cart.fixtures[0].actions];
  actions.unshift(actions[0]);
  const rows = await suite(
    cart,
    cart.original,
    { actions, field: "cart.notebook", value: "3" },
    new AbortController().signal,
    undefined,
    execute,
  );

  expect(rows.find((row) => row.id === "twice")).toMatchObject({
    step: 3,
    actionLabel: "Reload shop",
  });
  expect(rows.find((row) => row.id === "@learner")).toMatchObject({
    step: 4,
    actionLabel: "Reload shop",
    diff: "cart.notebook",
  });
});

test("firstDiff returns null for equal objects and values", () => {
  expect(firstDiff({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 })).toBeNull();
  expect(firstDiff(null, null)).toBeNull();
});

test("firstDiff finds primitive, nested, null, and array mismatches", () => {
  expect(firstDiff({ discount: 0 }, { discount: 50 })).toBe("discount");
  expect(
    firstDiff(
      { cart: { notebook: 1, pencil: 0 } },
      { cart: { notebook: 2, pencil: 0 } },
    ),
  ).toBe("cart.notebook");
  expect(firstDiff({ latest: null }, { latest: 1 })).toBe("latest");
  expect(
    firstDiff({ results: ["ca #1"] }, { results: ["cat #2"] }),
  ).toBe("results.0");
  expect(
    firstDiff({ pending: [{ id: 1, query: "ca" }] }, { pending: [{ id: 1, query: "cat" }] }),
  ).toBe("pending.0.query");
  expect(firstDiff({ results: ["a"] }, { results: ["a", "b"] })).toBe("results.1");
});

test("firstDiff handles missing and extra object keys deterministically", () => {
  expect(firstDiff({ a: 1 }, { a: 1, b: 2 })).toBe("b");
  expect(firstDiff({ a: 1, b: 2 }, { a: 1 })).toBe("b");
  expect(
    firstDiff({ z: 9, a: 1 }, { a: 2, z: 0 }),
  ).toBe("a");
  expect(
    firstDiff({ a: 1, z: 9 }, { z: 0, a: 2 }),
  ).toBe("a");
});

test("suite omits diff for passing cases and reports the first failing step diff", async () => {
  const signal = new AbortController().signal;
  const passing = await suite(cart, cart.reference, null, signal, undefined, execute);
  expect(passing.length).toBeGreaterThan(0);
  for (const row of passing) {
    expect(row.passed).toBe(true);
    expect(row.diff).toBeUndefined();
  }

  const failing = await suite(cart, cart.original, null, signal, undefined, execute);
  const failed = failing.find((r) => !r.passed);
  expect(failed).toBeDefined();
  expect(failed!.diff).toBeTruthy();

  const fixture = cart.fixtures[0];
  const multiStepRunner = async () =>
    fixture.expected.map((row) => {
      const current = row.cart as { notebook: number; pencil: number };
      return {
        ...row,
        cart: {
          notebook: current.notebook === 20 ? 19 : 20,
          pencil: current.pencil === 20 ? 19 : 20,
        },
      };
    });
  const multi = await suite(cart, cart.original, null, signal, fixture.id, multiStepRunner);
  expect(multi[0].passed).toBe(false);
  expect(multi[0].step).toBe(1);
  expect(multi[0].diff).toBe("cart.notebook");
});

test("formatDiffValue and formatAtPath distinguish zero, empty string, null, missing, and nested values", () => {
  expect(formatDiffValue(0)).toBe("0");
  expect(formatDiffValue("")).toBe('""');
  expect(formatDiffValue(null)).toBe("null");
  expect(formatDiffValue(undefined, true)).toBe("missing");
  expect(formatAtPath({ count: 0 }, "count")).toBe("0");
  expect(formatAtPath({ code: "" }, "code")).toBe('""');
  expect(formatAtPath({ latest: null }, "latest")).toBe("null");
  expect(formatAtPath({ a: 1 }, "b")).toBe("missing");
  expect(formatAtPath({ results: ["ca #1"] }, "results.0")).toBe('"ca #1"');
  expect(formatAtPath({ results: [] }, "results.0")).toBe("missing");
  expect(formatAtPath({ nested: { x: 1, y: [2, 3] } }, "nested")).toBe(
    '{"x":1,"y":[2,3]}',
  );
});

test("checkTest returns labeled comparison values for receipt and search labs and omits it for invalid input", async () => {
  const signal = new AbortController().signal;
  const coupon = catalog.find((l) => l.id === "coupon-boundary")!;
  const boundary = coupon.fixtures.find((f) => f.id === "boundary")!;

  const invalid = await checkTest(
    coupon,
    { actions: boundary.actions, field: "discount", value: "abc" },
    signal,
    execute,
  );
  expect(invalid.passed).toBe(false);
  expect(invalid.comparison).toBeUndefined();

  const wrongReceipt = await checkTest(
    coupon,
    { actions: boundary.actions, field: "discount", value: "0" },
    signal,
    execute,
  );
  expect(wrongReceipt.passed).toBe(false);
  expect(wrongReceipt.comparison).toEqual({
    expected: "₹0",
    original: "₹0",
    reference: "₹50",
  });

  const caughtReceipt = await checkTest(
    coupon,
    { actions: boundary.actions, field: "discount", value: "50" },
    signal,
    execute,
  );
  expect(caughtReceipt.passed).toBe(true);
  expect(caughtReceipt.comparison).toEqual({
    expected: "₹50",
    original: "₹0",
    reference: "₹50",
  });

  const search = catalog.find((l) => l.id === "stale-search")!;
  const waiting = search.fixtures.find((f) => f.id === "waiting")!;
  const staleAtDelivery = waiting.actions.slice(0, 3);
  const wrongSearch = await checkTest(
    search,
    { actions: staleAtDelivery, field: "results", value: "ca #1" },
    signal,
    execute,
  );
  expect(wrongSearch.passed).toBe(false);
  expect(wrongSearch.comparison).toEqual({
    expected: '"ca #1"',
    original: '"ca #1"',
    reference: "No results",
  });

  const caughtSearch = await checkTest(
    search,
    { actions: staleAtDelivery, field: "results", value: "" },
    signal,
    execute,
  );
  expect(caughtSearch.passed).toBe(true);
  expect(caughtSearch.comparison).toEqual({
    expected: "No results",
    original: '"ca #1"',
    reference: "No results",
  });
});

test("the accepted event changes the Tester verdict but not the Developer run", async () => {
  const signal = new AbortController().signal;
  const actions = cart.fixtures.find((f) => f.id === "twice")!.actions.slice(0, 2);
  const snapshots = (...counts: number[]) =>
    counts.map((notebook) => ({
      ...cart.view.initial,
      cart: { notebook, pencil: 0 },
    }));
  // Only the learner's trace is scripted. The lab's fixtures run as usual.
  const runner = async (...args: Parameters<typeof execute>) =>
    args[2] !== actions
      ? execute(...args)
      : args[0] === cart.reference
        ? snapshots(1, 2)
        : snapshots(0, 2);
  const early = { actions, field: "cart.notebook", value: "1", event: 1 };
  const late = { ...early, event: 2 };

  expect(
    await checkTest(cart, early, signal, runner),
  ).toMatchObject({ passed: true, original: 0, reference: 1 });
  expect(
    await checkTest(cart, late, signal, runner),
  ).toMatchObject({ passed: false, original: 2, reference: 2 });

  const developer = async (accepted: typeof early) =>
    (await suite(cart, cart.original, accepted, signal, undefined, runner)).at(-1);
  const result = await developer(early);
  expect(result).toMatchObject({ id: "@learner", passed: false, step: 1 });
  expect(await developer(late)).toEqual(result);
});
