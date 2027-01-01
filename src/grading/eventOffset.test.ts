import { describe, expect, it } from "vitest";
import { eventOffset } from "./roles";
import type { Action } from "../runner/engine";

const actions = [{ type: "a" }, { type: "b" }, { type: "c" }] as Action[];

describe("eventOffset", () => {
  it("defaults to the final event", () => {
    expect(eventOffset(actions)).toBe(2);
    expect(eventOffset(actions, undefined)).toBe(2);
  });

  it("selects a one-based intermediate event", () => {
    expect(eventOffset(actions, 1)).toBe(0);
    expect(eventOffset(actions, 2)).toBe(1);
    expect(eventOffset(actions, 3)).toBe(2);
  });

  it("clamps out-of-range selections to the trace", () => {
    expect(eventOffset(actions, 0)).toBe(0);
    expect(eventOffset(actions, -4)).toBe(0);
    expect(eventOffset(actions, 99)).toBe(2);
  });

  it("handles an empty trace", () => {
    expect(eventOffset([] as Action[])).toBe(0);
    expect(eventOffset([] as Action[], 2)).toBe(0);
  });
});