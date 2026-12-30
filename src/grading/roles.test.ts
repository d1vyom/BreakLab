
import { expect, test } from "vitest";
import { cart } from "../content";
import { execute } from "../runner/engine";
import { firstDiff, formatAtPath, formatDiffValue, suite } from "./roles";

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
