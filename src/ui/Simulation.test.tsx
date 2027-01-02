// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { catalog, observe, validateLab, type Lab } from "../content";
import { Evidence, Simulation, SnapshotControls } from "./Simulation";

afterEach(cleanup);

function multiResultLab(): Lab {
  const lab = structuredClone(catalog.find((l) => l.view.kind === "search")!);
  lab.view.fields.push({
    path: "results.length",
    label: "Number of results",
    format: "count",
  });
  return validateLab(lab);
}

test("keeps empty message and single result inline while exposing multi-result list", () => {
  const lab = multiResultLab();
  const emptyState = { query: "ca", latest: 1, pending: [], results: [] };
  const { rerender } = render(
    <Simulation lab={lab} actions={[]} state={emptyState} play={() => {}} busy={false} />,
  );
  expect(screen.getByText("No results")).toBeTruthy();
  expect(screen.queryByRole("list")).toBeNull();
  expect(observe(lab, emptyState)).toEqual({ results: "", "results.length": 0 });

  const oneState = { query: "ca", latest: 1, pending: [], results: ["alpha, beta"] };
  rerender(
    <Simulation lab={lab} actions={[]} state={oneState} play={() => {}} busy={false} />,
  );
  expect(screen.getByText("alpha, beta")).toBeTruthy();
  expect(screen.queryByRole("list")).toBeNull();
  expect(observe(lab, oneState)).toEqual({
    results: "alpha, beta",
    "results.length": 1,
  });

  const manyState = {
    query: "ca",
    latest: 1,
    pending: [],
    results: ["alpha, beta", "gamma, delta", "epsilon"],
  };
  rerender(
    <Simulation lab={lab} actions={[]} state={manyState} play={() => {}} busy={false} />,
  );
  const summary = screen.getByText("3 results");
  fireEvent.click(summary);
  const list = screen.getByRole("list");
  const items = within(list).getAllByRole("listitem");
  expect(items.map((el) => el.textContent)).toEqual([
    "alpha, beta",
    "gamma, delta",
    "epsilon",
  ]);
  expect(observe(lab, manyState)).toEqual({
    results: "alpha, beta",
    "results.length": 3,
  });
});

test("snapshot controls step through recorded search states read-only and return to live", () => {
  const search = catalog.find((l) => l.id === "stale-search")!;
  const fixture = search.fixtures.find((f) => f.id === "normal")!;
  const play = vi.fn();

  function Harness() {
    const [viewingStep, setViewingStep] = useState<number | null>(null);
    const isHistory =
      viewingStep !== null && viewingStep < fixture.expected.length;
    const state = isHistory
      ? viewingStep === 0
        ? search.view.initial
        : fixture.expected[viewingStep - 1]
      : fixture.expected.at(-1)!;
    return (
      <>
        <Simulation
          lab={search}
          actions={fixture.actions}
          busy={isHistory}
          state={state}
          play={play}
        />
        <SnapshotControls
          lab={search}
          actions={fixture.actions}
          total={fixture.expected.length}
          viewingStep={viewingStep}
          busy={false}
          onSelect={setViewingStep}
        />
      </>
    );
  }

  render(<Harness />);
  const prev = screen.getByRole<HTMLButtonElement>("button", {
    name: "Previous snapshot",
  });
  const next = screen.getByRole<HTMLButtonElement>("button", {
    name: "Next snapshot",
  });
  expect(screen.getByText("Live (step 4 of 4): Deliver cat #2")).toBeTruthy();
  expect(next.disabled).toBe(true);
  expect(screen.getByText("cat #2")).toBeTruthy();

  // Step backward to step 3 (historical view disables action buttons).
  fireEvent.click(prev);
  expect(screen.getByText("Viewing step 3 of 4: Search cat")).toBeTruthy();
  const clearBtn = screen.getByRole<HTMLButtonElement>("button", {
    name: "Clear",
  });
  expect(clearBtn.disabled).toBe(true);
  fireEvent.click(clearBtn);
  expect(play).not.toHaveBeenCalled();

  // Return to live re-enables actions and restores the latest state.
  fireEvent.click(screen.getByRole("button", { name: "Return to live" }));
  expect(screen.getByText("Live (step 4 of 4): Deliver cat #2")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Clear" }).disabled).toBe(false);

  // Stepping all the way back to initial state disables Previous snapshot.
  for (let i = 0; i < 4; i++) fireEvent.click(prev);
  expect(screen.getByText("Viewing initial state")).toBeTruthy();
  expect(prev.disabled).toBe(true);
});

test("indicates the selected historical snapshot in the evidence list", () => {
  const search = catalog.find((l) => l.id === "stale-search")!;
  const fixture = search.fixtures.find((f) => f.id === "normal")!;

  function Harness() {
    const [viewingStep, setViewingStep] = useState<number | null>(null);
    return (
      <>
        <SnapshotControls
          total={fixture.expected.length}
          viewingStep={viewingStep}
          busy={false}
          onSelect={setViewingStep}
        />
        <Evidence
          lab={search}
          actions={fixture.actions}
          rows={fixture.expected}
          viewingStep={viewingStep}
        />
      </>
    );
  }

  render(<Harness />);
  const prev = screen.getByRole("button", { name: "Previous snapshot" });
  const next = screen.getByRole("button", { name: "Next snapshot" });
  const list = screen.getByRole("list");
  const rows = () => within(list).getAllByRole("listitem");
  const currentIndices = () =>
    rows()
      .map((el, i) => (el.getAttribute("aria-current") === "step" ? i : -1))
      .filter((i) => i !== -1);

  // Live mode has no selected evidence row.
  expect(currentIndices()).toEqual([]);

  // Previous snapshot selects the corresponding historical step (step 3 -> index 2).
  fireEvent.click(prev);
  expect(currentIndices()).toEqual([2]);

  // Previous again updates to step 2 -> index 1.
  fireEvent.click(prev);
  expect(currentIndices()).toEqual([1]);

  // Next snapshot advances to step 3 -> index 2.
  fireEvent.click(next);
  expect(currentIndices()).toEqual([2]);

  // Return to live clears the selection.
  fireEvent.click(screen.getByRole("button", { name: "Return to live" }));
  expect(currentIndices()).toEqual([]);

  // Initial state (viewingStep === 0) selects no evidence row.
  for (let i = 0; i < 4; i++) fireEvent.click(prev);
  expect(screen.getByText("Viewing initial state")).toBeTruthy();
  expect(currentIndices()).toEqual([]);
});
