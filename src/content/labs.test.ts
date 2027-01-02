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
test("discount precision preserves paise at ₹501 and passes at ₹500", () => {
  const lab = catalog.find((l) => l.id === "discount-precision")!;
  expect(lab).toBeDefined();
  for (const [id, amount] of [
    ["fractional", 50.1],
    ["exact", 50],
    ["below", 0],
    ["empty", 0],
    ["twice", 50.1],
    ["invalid", 0],
    ["change", 50],
  ]) {
    const f = lab.fixtures.find((f) => f.id === id)!;
    expect(observe(lab, f.expected.at(-1)!)).toEqual({ discount: amount });
  }
  expect(lab.candidates.map((c) => c.approve)).toEqual([false]);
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
