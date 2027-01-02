// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { catalog, observe, validateLab, type Lab } from "../content";
import { execute } from "../runner/engine";
import { Evidence } from "../ui/Simulation";
import { checkTest, expectation, hasInvalidExpected, type Assertion } from "./roles";

afterEach(cleanup);

const search = catalog.find((l) => l.id === "stale-search")!;

// A synthetic lab: the bug forgets every pending request on a delivery, so the
// results still look right.
function pendingLab(): Lab {
  const lab = structuredClone(search);
  lab.view.fields.push(
    { path: "results.length", label: "Number of results", format: "count" },
    { path: "pending.length", label: "Pending requests", format: "count" },
  );
  lab.original = lab.reference.replace(
    "return { ...state, pending, results: [result] };",
    "return { ...state, pending: [], results: [result] };",
  );
  return validateLab(lab);
}

const actions: Assertion["actions"] = [
  { type: "search", query: "ca", id: 1 },
  { type: "search", query: "cat", id: 2 },
  { type: "deliver", id: 2 },
];
const signal = new AbortController().signal;

test("delivering one of two requests lowers the count by one", async () => {
  const lab = pendingLab();
  const rows = await execute(lab.reference, lab.view.initial, actions);
  expect(observe(lab, lab.view.initial)["pending.length"]).toBe(0);
  expect(rows.map((row) => observe(lab, row)["pending.length"])).toEqual([1, 2, 1]);
});

test("a Tester can assert the count, and it catches what the results miss", async () => {
  const lab = pendingLab();
  expect(lab.original).not.toBe(lab.reference);
  const check = (field: string, value: string, event?: number) =>
    checkTest(lab, { actions, field, value, event }, signal, execute);

  expect((await check("results", "cat #2")).passed).toBe(false);
  expect((await check("results.length", "1")).passed).toBe(false);
  expect(await check("pending.length", "1")).toMatchObject({
    passed: true,
    original: 0,
    reference: 1,
  });
  // Before the delivery both versions still hold two requests.
  expect(await check("pending.length", "2", 2)).toMatchObject({
    passed: false,
    original: 2,
    reference: 2,
  });
});

test("the count is a whole number, and zero is one", () => {
  const lab = pendingLab();
  const test = (value: string) => ({ actions, field: "pending.length", value });
  expect(expectation(lab, test("0"))).toBe(0);
  for (const value of ["", "1.5", "-1", "one"])
    expect(expectation(lab, test(value))).toBeUndefined();
  expect(hasInvalidExpected(lab, test("1.5"))).toBe(true);
});

test("the count has the same limit as the pending list", () => {
  const lab = pendingLab();
  const state = (length: number) => ({
    query: "ca",
    latest: null,
    pending: Array.from({ length }, (_, i) => ({ id: i + 1, query: "ca" })),
    results: [],
  });
  expect(observe(lab, state(20))["pending.length"]).toBe(20);
  expect(() => observe(lab, state(21))).toThrow();
});

test("the evidence list shows the count before and after each event", async () => {
  const lab = pendingLab();
  const rows = await execute(lab.reference, lab.view.initial, actions);
  render(<Evidence lab={lab} actions={actions} rows={rows} />);
  const delivery = screen.getAllByRole("listitem")[2];
  expect(delivery.textContent).toContain("Pending requests 2 → 1");
});

test("only search views can use the count, and only with its own format", () => {
  const wrong = pendingLab();
  wrong.view.fields[2].format = "quantity";
  expect(() => validateLab(wrong)).toThrow("for pending.length");

  const shop = structuredClone(catalog.find((l) => l.view.kind === "shop")!);
  shop.view.fields.push({
    path: "pending.length",
    label: "Pending requests",
    format: "count",
  });
  expect(() => validateLab(shop)).toThrow("Unknown field");
});

test("existing search lessons do not show the count", () => {
  // search-empty-pending opts in to the count to show a delivered request
  // that an empty response left pending.
  for (const lab of catalog.filter(
    (l) => l.view.kind === "search" && l.id !== "search-empty-pending",
  ))
    expect(lab.view.fields.map((f) => f.path)).not.toContain("pending.length");
});
