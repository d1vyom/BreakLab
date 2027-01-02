// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { cart } from "../content";
import { createBackup, readBackup, restoreBackup } from "./backup";
import { fresh, load, useSession } from ".";

afterEach(() => localStorage.clear());

test("pending scratch work survives export and restore without credit", () => {
  const scratch = {
    actions: cart.fixtures.find((f) => f.id === "twice")!.actions,
    field: "cart.notebook",
    value: "scratch-restore-7319",
    event: 2,
  };
  const session = renderHook(() => useSession(cart, "tester"));
  act(() => session.result.current.update({ scratch }));
  session.unmount();
  const file = createBackup([cart]);
  localStorage.clear();
  expect(load(cart).scratch).toBeUndefined();

  const entries = readBackup(file, [cart]) as Extract<
    ReturnType<typeof readBackup>[number],
    { stored: unknown }
  >[];
  expect(entries.map((e) => e.state)).toEqual(["new"]);
  expect(restoreBackup(entries)).toBe("saved");

  const restored = renderHook(() => useSession(cart, "tester"));
  const { progress } = restored.result.current;
  expect(progress.scratch).toEqual(scratch);
  expect(progress.test).toEqual(fresh(cart).test);
  expect(progress.accepted).toBeNull();
  expect(progress.earned).toEqual(fresh(cart).earned);
  restored.unmount();
});
