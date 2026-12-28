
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

test("replay reports a missing shop field instead of the interpreter message", async () => {
  const signal = new AbortController().signal;
  const runner = async () => [{ cart: { notebook: 1, pencil: 0 } }];
  await expect(
    replay(cart, "ignored", [{ type: "add", sku: "notebook" }], signal, runner),
  ).rejects.toMatchObject({
    kind: "invalid-state",
    step: 1,
    message: "saved: missing",
  });
});

test("suite reports the wrong receipt field type at the failing step", async () => {
  const signal = new AbortController().signal;
  const receipt = catalog.find((l) => l.id === "coupon-boundary")!;
  const runner = async () => [
    { subtotal: 49900, code: "SAVE10", discount: 0 },
    { subtotal: 49900, code: "SAVE10", discount: "0" },
  ];
  await expect(
    suite(receipt, "ignored", null, signal, "below", runner),
  ).rejects.toMatchObject({
    kind: "invalid-state",
    step: 2,
    message: "discount: expected number, received string",
  });
});

test("interpreter invalid-state errors keep the plain JSON message", async () => {
  const signal = new AbortController().signal;
  await expect(
    replay(
      cart,
      "function step(){return {x:NaN}}",
      [{ type: "add", sku: "notebook" }],
      signal,
      execute,
    ),
  ).rejects.toMatchObject({
    kind: "invalid-state",
    step: 1,
    message: "Return a plain JSON object with finite values.",
  });
});

test("state-shape diagnostics stay bounded and omit the returned state", async () => {
  const signal = new AbortController().signal;
  const huge = "x".repeat(5000);
  const runner = async () => [{ ...cart.view.initial, [huge]: 1 }];
  const error = await replay(
    cart,
    "ignored",
    [{ type: "add", sku: "notebook" }],
    signal,
    runner,
  ).then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(EngineError);
  const message = (error as Error).message;
  expect(message.length).toBeLessThanOrEqual(160);
  expect(message).not.toContain(huge);
});
