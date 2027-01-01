// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { catalog, validateLab, type Lab } from "../content";
import type { Assertion } from "../grading/roles";
import { Steps } from "./Steps";

afterEach(cleanup);

function countingLab(): Lab {
  const lab = structuredClone(catalog.find((l) => l.view.kind === "search")!);
  lab.view.fields.push({
    path: "results.length",
    label: "Number of results",
    format: "count",
  });
  return validateLab(lab);
}

function Tester({ lab }: { lab: Lab }) {
  const [value, setValue] = useState<Assertion>({
    actions: [],
    field: "results",
    value: "",
  });
  return <Steps lab={lab} test={value} edit={setValue} copy={[]} example={[]} />;
}

test("only the first result may be left blank", () => {
  render(<Tester lab={countingLab()} />);
  const expected = screen.getByLabelText<HTMLInputElement>("Expected value");
  expect(expected.required).toBe(false);
  expect(screen.getByText("Leave blank for no result.")).toBeTruthy();

  fireEvent.change(screen.getByLabelText("Field"), {
    target: { value: "results.length" },
  });

  expect(expected.required).toBe(true);
  expect(screen.queryByText("Leave blank for no result.")).toBeNull();
  expect(expected.getAttribute("aria-describedby")).toBeNull();
});
