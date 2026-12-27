import { expect, test } from "vitest";
import { catalog, observe } from "./index";

test("checkout exposes rupees at the boundary and never stacks a discount", () => {
  const lab = catalog.find((l) => l.id === "coupon-boundary")!;
  expect(lab).toBeDefined();
  for (const [id, amount] of [
    ["below", 0],
    ["boundary", 50],
    ["twice", 50.1],
    ["invalid", 0],
  ]) {
    const f = lab.fixtures.find((f) => f.id === id)!;
    expect(observe(lab, f.expected.at(-1)!)).toEqual({ discount: amount });
  }
  expect(lab.candidates.map((c) => c.approve).sort()).toEqual([false, true]);
});
test("stale responses cannot replace newer matches or undo Clear", () => {
  const lab = catalog.find((l) => l.id === "stale-search")!;
  expect(lab).toBeDefined();
  for (const [id, result] of [
    ["reverse", "cat #2"],
    ["cleared", ""],
    ["repeat", "ca #3"],
    ["normal", "cat #2"],
  ]) {
    const f = lab.fixtures.find((f) => f.id === id)!;
    expect(observe(lab, f.expected.at(-1)!)).toEqual({ results: result });
  }
});
test("discount precision keeps paise at ₹501 and passes at ₹500", () => {
  const lab = catalog.find((l) => l.id === "discount-precision")!;
  expect(lab).toBeDefined();
  for (const [id, amount] of [
    ["precision", 50.1],
    ["boundary", 50],
    ["below", 0],
    ["twice", 50.1],
    ["change", 50.1],
    ["invalid", 0],
    ["empty", 0],
  ]) {
    const f = lab.fixtures.find((f) => f.id === id)!;
    expect(observe(lab, f.expected.at(-1)!)).toEqual({ discount: amount });
  }
  const example = lab.fixtures.find((f) => f.id === lab.example)!;
  expect(example.outcomes.original).toEqual({
    step: 3,
    path: "discount",
    value: 5000,
  });
  expect(example.outcomes.ceil).toEqual({
    step: 3,
    path: "discount",
    value: 5100,
  });
  expect(lab.candidates.map((c) => c.approve).sort()).toEqual([false, true]);
});
