import { expect, test } from "vitest";
import { cart, catalog, controls, same } from "../content";
import { replay } from "../grading/roles";
import { execute } from "../runner/engine";
import { undoLastEvent } from "./undoTrace";

test("undoing a shop event replays the remaining sequence and preserves earlier selections", async () => {
  const signal = new AbortController().signal;
  const actions = cart.fixtures[0].actions.slice(0, 2);
  const undone = undoLastEvent(actions, 1);
  expect(undone.trace).toEqual(actions.slice(0, 1));
  expect(undone.event).toBe(1);
  expect(undone.clearedEvent).toBe(false);

  const replayed = await replay(cart, cart.original, undone.trace, signal, execute);
  expect(replayed).toHaveLength(1);
});

test("undoing a search delivery reconstructs delivery controls so the request can be delivered again", async () => {
  const signal = new AbortController().signal;
  const search = catalog.find((l) => l.id === "stale-search")!;
  const deliver = search.fixtures.find((f) => f.id === "waiting")!.actions.slice(0, 3);
  const deliverAction = deliver[2];

  expect(
    controls(search, deliver).some((c) => same(c.action, deliverAction)),
  ).toBe(false);

  const undone = undoLastEvent(deliver, 3);
  expect(undone.trace).toEqual(deliver.slice(0, 2));
  expect(undone.event).toBe(0);
  expect(undone.clearedEvent).toBe(true);

  const restoredControls = controls(search, undone.trace);
  expect(restoredControls.some((c) => same(c.action, deliverAction))).toBe(true);

  const replayed = await replay(
    search,
    search.original,
    [...undone.trace, deliverAction],
    signal,
    execute,
  );
  expect(replayed).toHaveLength(3);
});

test("undoing the only event clears the trace and selected event", () => {
  const only = cart.fixtures[0].actions.slice(0, 1);
  expect(undoLastEvent(only, 1)).toEqual({
    trace: [],
    event: 0,
    clearedEvent: true,
  });
  expect(undoLastEvent([], 0)).toEqual({
    trace: [],
    event: 0,
    clearedEvent: false,
  });
});
