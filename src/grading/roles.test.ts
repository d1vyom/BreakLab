
import { expect, test } from "vitest";
import { cart, catalog } from "../content";
import { EngineError, execute } from "../runner/engine";
import {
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
