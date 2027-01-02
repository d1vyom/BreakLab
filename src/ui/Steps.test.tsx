// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

function Tester({
  lab,
  initial,
}: {
  lab: Lab;
  initial?: Assertion;
}) {
  const [value, setValue] = useState<Assertion>(
    initial ?? {
      actions: [],
      field: "results",
      value: "",
    },
  );
  return <Steps lab={lab} test={value} edit={setValue} copy={[]} example={[]} accepted={null} />;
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

test("imports valid search actions, clears expectation, and rejects invalid files without losing pending steps", async () => {
  const search = catalog.find((l) => l.id === "stale-search")!;
  const cart = catalog.find((l) => l.id === "vanishing-cart")!;
  const initial: Assertion = {
    actions: [{ type: "search", query: "ca", id: 1 }],
    field: "results",
    value: "old expectation",
  };
  render(<Tester lab={search} initial={initial} />);

  const input = screen.getByLabelText<HTMLInputElement>("Import test case JSON");
  const expected = screen.getByLabelText<HTMLInputElement>("Expected value");
  expect(expected.value).toBe("old expectation");

  // Reject malformed JSON without replacing pending steps or expectation.
  fireEvent.change(input, {
    target: {
      files: [new File(["{not json"], "bad.json", { type: "application/json" })],
    },
  });
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain("Could not parse JSON"),
  );
  expect(expected.value).toBe("old expectation");

  // Reject wrong-lab actions without replacing pending steps.
  fireEvent.change(input, {
    target: {
      files: [
        new File(
          [JSON.stringify({ id: "exported-case", actions: cart.fixtures[0].actions })],
          "cart.json",
          { type: "application/json" },
        ),
      ],
    },
  });
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain(
      `belong to "${search.id}"`,
    ),
  );
  expect(expected.value).toBe("old expectation");

  // Valid search export updates pending actions and clears expectation.
  const validFixture = search.fixtures.find((f) => f.actions.length >= 2)!;
  fireEvent.change(input, {
    target: {
      files: [
        new File(
          [
            JSON.stringify({
              id: "exported-case",
              actions: validFixture.actions,
              expected: validFixture.expected,
            }),
          ],
          "search.json",
          { type: "application/json" },
        ),
      ],
    },
  });
  await waitFor(() =>
    expect(screen.getByRole("status").textContent).toContain(
      `Imported ${validFixture.actions.length} steps`,
    ),
  );
  expect(expected.value).toBe("");
});
