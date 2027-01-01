// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { catalog, observe, validateLab, type Lab } from "../content";
import { Simulation } from "./Simulation";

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
