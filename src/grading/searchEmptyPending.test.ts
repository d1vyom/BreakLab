import { expect, test } from "vitest";
import { catalog } from "../content";
import { execute } from "../runner/engine";
import { checkTest, type Assertion } from "./roles";

const lab = catalog.find((l) => l.id === "search-empty-pending")!;
const signal = new AbortController().signal;

test("the empty-search lab ships the pending count observation", () => {
  expect(lab.view.fields).toContainEqual({
    path: "pending.length",
    label: "Pending requests",
    format: "count",
  });
});

test("only the pending count catches an empty response that stays pending", async () => {
  const actions: Assertion["actions"] = [
    { type: "search", query: "moss", id: 1 },
    { type: "deliver", id: 1 },
  ];
  const check = (field: string, value: string) =>
    checkTest(lab, { actions, field, value }, signal, execute);

  // The empty result is correct in both versions.
  expect((await check("results", "")).passed).toBe(false);
  expect((await check("results.length", "0")).passed).toBe(false);
  expect(await check("pending.length", "0")).toMatchObject({
    passed: true,
    original: 1,
    reference: 0,
  });
});

test("a response with a match retires its request in the original too", async () => {
  const actions: Assertion["actions"] = [
    { type: "search", query: "fern", id: 1 },
    { type: "deliver", id: 1 },
  ];
  expect(
    await checkTest(lab, { actions, field: "pending.length", value: "0" }, signal, execute),
  ).toMatchObject({ passed: false, original: 0, reference: 0 });
});
