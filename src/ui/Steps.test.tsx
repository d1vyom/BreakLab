// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { actionLabel, catalog, validateLab, type Lab } from "../content";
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

function Tester({ lab, initial }: { lab: Lab; initial?: Assertion }) {
  const [value, setValue] = useState<Assertion>(
    initial ?? {
      actions: [],
      field: "results",
      value: "",
    },
  );
  return (
    <Steps lab={lab} test={value} edit={setValue} copy={[]} example={[]} />
  );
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

  const input = screen.getByLabelText<HTMLInputElement>(
    "Import test case JSON",
  );
  const expected = screen.getByLabelText<HTMLInputElement>("Expected value");
  expect(expected.value).toBe("old expectation");

  // Reject malformed JSON without replacing pending steps or expectation.
  fireEvent.change(input, {
    target: {
      files: [
        new File(["{not json"], "bad.json", { type: "application/json" }),
      ],
    },
  });
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not parse JSON",
    ),
  );
  expect(expected.value).toBe("old expectation");

  // Reject wrong-lab actions without replacing pending steps.
  fireEvent.change(input, {
    target: {
      files: [
        new File(
          [
            JSON.stringify({
              id: "exported-case",
              actions: cart.fixtures[0].actions,
            }),
          ],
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

  // A valid export first presents a preview without changing the draft.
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
  const preview = await screen.findByRole("group", {
    name: "Preview imported steps",
  });
  expect(preview.textContent).toContain(
    `${validFixture.actions.length} incoming steps`,
  );
  const incoming = screen.getByRole("list", { name: "Incoming steps" });
  expect(Array.from(incoming.children, (li) => li.textContent)).toEqual(
    validFixture.actions.map((_, i) =>
      actionLabel(search, validFixture.actions, i),
    ),
  );
  expect(expected.value).toBe("old expectation");
  expect(screen.getByText("1. Search ca")).toBeTruthy();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Cancel import" }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Cancel import" }));
  expect(
    screen.queryByRole("group", { name: "Preview imported steps" }),
  ).toBeNull();
  expect(expected.value).toBe("old expectation");
  expect(screen.getByText("1. Search ca")).toBeTruthy();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Import JSON" }),
  );

  fireEvent.change(input, {
    target: { files: [new File([JSON.stringify(validFixture)], "again.json")] },
  });
  await screen.findByRole("group", { name: "Preview imported steps" });
  fireEvent.click(
    screen.getByRole("button", { name: "Replace pending steps" }),
  );
  expect(screen.getByRole("status").textContent).toContain(
    `Imported ${validFixture.actions.length} steps`,
  );
  expect(expected.value).toBe("");
  expect(
    screen.queryByRole("group", { name: "Preview imported steps" }),
  ).toBeNull();
});

test("empty drafts import immediately, while an edited draft invalidates a preview", async () => {
  const lab = catalog.find((l) => l.id === "stale-search")!;
  const fixture = lab.fixtures[0];
  render(<Tester lab={lab} />);
  const picker = screen.getByLabelText<HTMLInputElement>(
    "Import test case JSON",
  );
  const expected = screen.getByLabelText<HTMLInputElement>("Expected value");
  const choose = () =>
    fireEvent.change(picker, {
      target: { files: [new File([JSON.stringify(fixture)], "case.json")] },
    });

  choose();
  await waitFor(() =>
    expect(screen.getByRole("status").textContent).toContain("Imported"),
  );
  expect(
    screen.queryByRole("group", { name: "Preview imported steps" }),
  ).toBeNull();

  fireEvent.change(expected, { target: { value: "original" } });
  choose();
  await screen.findByRole("group", { name: "Preview imported steps" });
  fireEvent.change(expected, { target: { value: "new edit" } });
  expect(
    screen.queryByRole("group", { name: "Preview imported steps" }),
  ).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("draft changed");
  expect(expected.value).toBe("new edit");
});

test("a newer import selection supersedes an earlier file read", async () => {
  const lab = catalog.find((l) => l.id === "stale-search")!;
  const initial: Assertion = {
    actions: [{ type: "search", query: "ca", id: 1 }],
    field: "results",
    value: "keep",
  };
  render(<Tester lab={lab} initial={initial} />);
  const picker = screen.getByLabelText<HTMLInputElement>(
    "Import test case JSON",
  );
  const oldFile = new File([""], "old.json");
  let readOld!: (value: string) => void;
  oldFile.text = () =>
    new Promise<string>((resolve) => {
      readOld = resolve;
    });
  fireEvent.change(picker, { target: { files: [oldFile] } });
  const incoming = [{ type: "search", query: "cat", id: 1 }];
  fireEvent.change(picker, {
    target: {
      files: [new File([JSON.stringify({ actions: incoming })], "new.json")],
    },
  });
  await screen.findByRole("group", { name: "Preview imported steps" });
  await act(async () => readOld(JSON.stringify(lab.fixtures[0])));
  expect(screen.getByRole("list", { name: "Incoming steps" }).textContent).toBe(
    "Search cat",
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Replace pending steps" }),
  );
  expect(screen.getByText("1. Search cat")).toBeTruthy();
});
