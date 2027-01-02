// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import {
  catalog,
  observe,
  receiptTotal,
  validateLab,
  type Lab,
} from "../content";
import { execute } from "../runner/engine";
import { formatRupees, Simulation } from "../ui/Simulation";
import {
  checkTest,
  expectation,
  formatTesterValue,
  type Assertion,
} from "./roles";

afterEach(cleanup);

const coupon = catalog.find((l) => l.view.kind === "receipt")!;

function totalLab(): Lab {
  const lab = structuredClone(coupon);
  lab.view.fields.push({
    path: "total",
    label: "Total",
    format: "rupees",
  });
  return validateLab(lab);
}

const signal = new AbortController().signal;

test.each([
  { subtotal: 49900, discount: 0, paise: 49900, rupees: 499, display: "₹499" },
  { subtotal: 50000, discount: 5000, paise: 45000, rupees: 450, display: "₹450" },
  { subtotal: 50100, discount: 5010, paise: 45090, rupees: 450.9, display: "₹450.9" },
  { subtotal: 50100, discount: 1, paise: 50099, rupees: 500.99, display: "₹500.99" },
])(
  "observes total matching displayed receipt for subtotal $subtotal and discount $discount",
  ({ subtotal, discount, paise, rupees, display }) => {
    const lab = totalLab();
    const state = { subtotal, code: "SAVE10", discount };
    expect(receiptTotal(state)).toBe(paise);
    const observed = observe(lab, state).total;
    expect(observed).toBe(rupees);
    expect(formatRupees(receiptTotal(state))).toBe(display);
    expect(formatTesterValue(lab, "total", observed)).toBe(display);

    render(
      <Simulation
        lab={lab}
        actions={[]}
        state={state}
        play={() => {}}
        busy={false}
      />,
    );
    const totalRow = screen.getByText("Total").closest("div");
    expect(totalRow?.textContent).toBe(`Total ${display}`);
  },
);

test("a receipt lab can assert the computed total including fractional paise", async () => {
  const lab = totalLab();
  const actions: Assertion["actions"] = [
    { type: "subtotal", value: 50000 },
    { type: "code", value: "SAVE10" },
    { type: "apply" },
  ];
  const boundary = await checkTest(
    lab,
    { actions, field: "total", value: "450.00" },
    signal,
    execute,
  );
  expect(boundary).toMatchObject({
    passed: true,
    original: 500,
    reference: 450,
    expected: 450,
  });

  const fractionalActions: Assertion["actions"] = [
    { type: "subtotal", value: 50100 },
    { type: "code", value: "SAVE10" },
    { type: "apply" },
  ];
  expect(
    expectation(lab, {
      actions: fractionalActions,
      field: "total",
      value: "450.90",
    }),
  ).toBe(450.9);
  const fractional = await checkTest(
    lab,
    { actions: fractionalActions, field: "total", value: "450.90" },
    signal,
    execute,
  );
  expect(fractional).toMatchObject({
    passed: false,
    original: 450.9,
    reference: 450.9,
    comparison: {
      expected: "₹450.9",
      original: "₹450.9",
      reference: "₹450.9",
    },
  });
});

test("existing receipt lessons remain unchanged and total requires rupees format", () => {
  expect(coupon.view.fields.map((f) => f.path)).toEqual(["discount"]);
  const invalid = totalLab();
  invalid.view.fields[1].format = "quantity";
  expect(() => validateLab(invalid)).toThrow("for total");
});
