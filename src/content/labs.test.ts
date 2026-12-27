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
test("invalid coupons earn no discount and SAVE10 keeps the boundary", () => {
  const lab = catalog.find((l) => l.id === "invalid-coupon")!;
  expect(lab).toBeDefined();
  for (const [id, amount] of [
    ["invalid", 0],
    ["valid", 50.1],
    ["empty", 0],
    ["below", 0],
    ["boundary", 50],
  ]) {
    const f = lab.fixtures.find((f) => f.id === id)!;
    expect(observe(lab, f.expected.at(-1)!)).toEqual({ discount: amount });
  }
  const invalid = lab.fixtures.find((f) => f.id === "invalid")!;
  expect(invalid.outcomes.original).toEqual({
    step: 3,
    path: "discount",
    value: 5010,
  });
  const boundary = lab.fixtures.find((f) => f.id === "boundary")!;
  expect(boundary.outcomes.strict).toEqual({
    step: 3,
    path: "discount",
    value: 0,
  });
});
