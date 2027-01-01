import { expect, test } from "vitest";
import { catalog, observe, validateLab, type Lab } from "../content";
import { execute } from "../runner/engine";
import {
  checkTest,
  expectation,
  hasInvalidExpected,
  type Assertion,
} from "./roles";

const search = catalog.find((l) => l.view.kind === "search")!;

// A synthetic lab: the bug repeats the result, so the first one still looks right.
function countingLab(): Lab {
  const lab = structuredClone(search);
  lab.view.fields.push({
    path: "results.length",
    label: "Number of results",
    format: "count",
  });
  lab.original = lab.reference.replace(
    "results: [result]",
    "results: [result, result]",
  );
  return validateLab(lab);
}

const actions: Assertion["actions"] = [
  { type: "search", query: "ca", id: 1 },
  { type: "deliver", id: 1 },
];
const signal = new AbortController().signal;

test.each([0, 1, 3])("counts %i results", (n) => {
  const state = {
    query: "ca",
    latest: null,
    pending: [],
    results: Array.from({ length: n }, (_, i) => "item " + i),
  };
  expect(observe(countingLab(), state)["results.length"]).toBe(n);
});

test("a count catches a duplicate that the first result cannot", async () => {
  const lab = countingLab();
  expect(lab.original).not.toBe(lab.reference);

  const first = await checkTest(
    lab,
    { actions, field: "results", value: "ca #1" },
    signal,
    execute,
  );
  expect(first.passed).toBe(false);

  const count = await checkTest(
    lab,
    { actions, field: "results.length", value: "1" },
    signal,
    execute,
  );
  expect(count).toMatchObject({ passed: true, original: 2, reference: 1 });
});

test("a count needs a whole number, and zero is one", () => {
  const lab = countingLab();
  const test = (value: string) => ({ actions, field: "results.length", value });

  expect(expectation(lab, test("0"))).toBe(0);
  for (const value of ["", "1.5", "-1", "one"])
    expect(expectation(lab, test(value))).toBeUndefined();
  expect(hasInvalidExpected(lab, test("1.5"))).toBe(true);
});

test("existing search lessons do not show a count", () => {
  expect(search.view.fields.map((f) => f.path)).toEqual(["results"]);
});

test("a count field must use the count format", () => {
  const lab = countingLab();
  lab.view.fields[1].format = "quantity";
  expect(() => validateLab(lab)).toThrow("for results.length");
});
