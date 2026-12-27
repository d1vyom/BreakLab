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
test("duplicate pending requests retire only the delivered ID", () => {
  const lab = catalog.find((l) => l.id === "duplicate-pending")!;
  expect(lab).toBeDefined();
  const duplicate = lab.fixtures.find((f) => f.id === "duplicate")!;
  expect(duplicate.outcomes.original).toEqual({
    step: 3,
    path: "pending",
    value: [],
  });
  expect(observe(lab, duplicate.expected[2])).toEqual({ results: "" });
  expect(observe(lab, duplicate.expected[3])).toEqual({ results: "ca #2" });
  const older = lab.fixtures.find((f) => f.id === "retire-older")!;
  expect(older.outcomes.original).toBe("pass");
  expect(older.outcomes.retire).toEqual({
    step: 3,
    path: "pending",
    value: [],
  });
});
