// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import {
  catalog,
  observe,
  receiptDiscountPercent,
  validateLab,
  type Lab,
} from "../content";
import { execute } from "../runner/engine";
import { formatPercent, Simulation } from "../ui/Simulation";
import { Debrief } from "../ui/App";
import { Steps } from "../ui/Steps";
import { load, save } from "../session";
import {
  checkTest,
  expectation,
  formatTesterValue,
  hasInvalidExpected,
  type Assertion,
} from "./roles";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const coupon = catalog.find((l) => l.view.kind === "receipt")!;
const shop = catalog.find((l) => l.view.kind === "shop")!;

function discountPercentLab(): Lab {
  const lab = structuredClone(coupon);
  lab.view.fields.push({
    path: "discountPercent",
    label: "Discount rate",
    format: "percent",
  });
  return validateLab(lab);
}

const signal = new AbortController().signal;

test.each([
  { subtotal: 49900, discount: 0, percent: 0, display: "0%" },
  { subtotal: 50000, discount: 0, percent: 0, display: "0%" },
  { subtotal: 50000, discount: 5000, percent: 10, display: "10%" },
  { subtotal: 50100, discount: 5010, percent: 10, display: "10%" },
  { subtotal: 49900, discount: 5000, percent: 10.02, display: "10.02%" },
  { subtotal: 50000, discount: 1, percent: 0, display: "0%" },
  { subtotal: 50000, discount: 3, percent: 0.01, display: "0.01%" },
  { subtotal: 49900, discount: 50100, percent: 100.4, display: "100.4%" },
])(
  "observes discountPercent for subtotal $subtotal and discount $discount as $display",
  ({ subtotal, discount, percent, display }) => {
    const lab = discountPercentLab();
    const state = { subtotal, code: "SAVE10", discount };
    expect(receiptDiscountPercent(state)).toBe(percent);
    const observed = observe(lab, state).discountPercent;
    expect(observed).toBe(percent);
    expect(formatPercent(Number(observed))).toBe(display);
    expect(formatTesterValue(lab, "discountPercent", observed)).toBe(display);

    render(
      <Simulation
        lab={lab}
        actions={[]}
        state={state}
        play={() => {}}
        busy={false}
      />,
    );
    const row = screen.getByText("Discount rate").closest("div");
    expect(row?.textContent).toBe(`Discount rate ${display}`);
  },
);

test.each([
  { subtotal: 0, discount: 0, percent: 0 },
  { subtotal: 0, discount: 500, percent: 0 },
  { subtotal: -50000, discount: 5000, percent: 0 },
  { subtotal: 50000, discount: -100, percent: 0 },
  { subtotal: 32000, discount: 1000, percent: 3.13 },
  { subtotal: 20000, discount: 1, percent: 0.01 },
  { subtotal: 30000, discount: 10000, percent: 33.33 },
  { subtotal: Number.NaN, discount: 500, percent: 0 },
  { subtotal: 50000, discount: Number.POSITIVE_INFINITY, percent: 0 },
])(
  "receiptDiscountPercent handles zero, rounding boundaries, and non-finite inputs ($subtotal, $discount -> $percent)",
  ({ subtotal, discount, percent }) => {
    expect(receiptDiscountPercent({ subtotal, code: "SAVE10", discount })).toBe(
      percent,
    );
  },
);

test("observe rejects malformed receipt states before evaluating discountPercent", () => {
  const lab = discountPercentLab();
  expect(() =>
    observe(lab, { subtotal: 0, code: "SAVE10", discount: 0 }),
  ).toThrow();
  expect(() =>
    observe(lab, { subtotal: 50000, code: "SAVE10", discount: -1 }),
  ).toThrow();
  expect(() =>
    observe(lab, { subtotal: "50000", code: "SAVE10", discount: 5000 }),
  ).toThrow();
});

test("Tester accepts bare decimals with or without trailing zeros and rejects % or invalid inputs", async () => {
  const lab = discountPercentLab();
  const actions: Assertion["actions"] = [
    { type: "subtotal", value: 50000 },
    { type: "code", value: "SAVE10" },
    { type: "apply" },
  ];

  for (const [raw, expected] of [
    ["10", 10],
    ["10.0", 10],
    ["10.00", 10],
    ["0", 0],
    ["0.00", 0],
    ["3.13", 3.13],
    ["10.02", 10.02],
  ] as const) {
    const assertion: Assertion = {
      actions,
      field: "discountPercent",
      value: raw,
    };
    expect(expectation(lab, assertion)).toBe(expected);
    expect(hasInvalidExpected(lab, assertion)).toBe(false);
  }

  for (const invalid of ["10%", "-5", "10px", "abc"]) {
    const assertion: Assertion = {
      actions,
      field: "discountPercent",
      value: invalid,
    };
    expect(expectation(lab, assertion)).toBeUndefined();
    expect(hasInvalidExpected(lab, assertion)).toBe(true);
  }
  expect(
    expectation(lab, { actions, field: "discountPercent", value: "" }),
  ).toBeUndefined();

  const boundary = await checkTest(
    lab,
    { actions, field: "discountPercent", value: "10.00" },
    signal,
    execute,
  );
  expect(boundary).toMatchObject({
    passed: true,
    original: 0,
    reference: 10,
    expected: 10,
    comparison: {
      expected: "10%",
      original: "0%",
      reference: "10%",
    },
  });

  const biggerBasket = await checkTest(
    lab,
    {
      actions: [
        { type: "subtotal", value: 50100 },
        { type: "code", value: "SAVE10" },
        { type: "apply" },
      ],
      field: "discountPercent",
      value: "10",
    },
    signal,
    execute,
  );
  expect(biggerBasket).toMatchObject({
    passed: false,
    original: 10,
    reference: 10,
    comparison: {
      expected: "10%",
      original: "10%",
      reference: "10%",
    },
  });

  const percentInput = await checkTest(
    lab,
    { actions, field: "discountPercent", value: "10%" },
    signal,
    execute,
  );
  expect(percentInput.passed).toBe(false);
});

test("Steps displays the (%) unit label, guidance hint, and requires a non-blank value", () => {
  const lab = discountPercentLab();
  function Tester() {
    const [value, setValue] = useState<Assertion>({
      actions: [],
      field: "discount",
      value: "",
    });
    return (
      <Steps lab={lab} test={value} edit={setValue} copy={[]} example={[]} />
    );
  }

  render(<Tester />);
  expect(
    screen.getByRole("option", { name: "Discount rate (%)" }),
  ).toBeTruthy();

  fireEvent.change(screen.getByLabelText("Field"), {
    target: { value: "discountPercent" },
  });

  const expected = screen.getByLabelText<HTMLInputElement>("Expected value");
  expect(expected.required).toBe(true);
  expect(
    screen.getByText("Enter a percentage, without the % sign."),
  ).toBeTruthy();
  expect(expected.getAttribute("aria-describedby")).toBeTruthy();
});

test("optional receipt rendering omits discountPercent when unconfigured and preserves shipped labs", () => {
  const receiptLabs = catalog.filter((l) => l.view.kind === "receipt");
  expect(receiptLabs.length).toBeGreaterThanOrEqual(3);
  for (const lab of receiptLabs) {
    expect(lab.view.fields.map((f) => f.path)).not.toContain("discountPercent");
  }

  render(
    <Simulation
      lab={coupon}
      actions={[]}
      state={{ subtotal: 50000, code: "SAVE10", discount: 5000 }}
      play={() => {}}
      busy={false}
    />,
  );
  expect(screen.queryByText("Discount rate")).toBeNull();

  const wrongFormat = discountPercentLab();
  wrongFormat.view.fields[1].format = "rupees";
  expect(() => validateLab(wrongFormat)).toThrow("for discountPercent");

  const wrongKind = structuredClone(shop);
  wrongKind.view.fields.push({
    path: "discountPercent",
    label: "Discount rate",
    format: "percent",
  });
  expect(() => validateLab(wrongKind)).toThrow("Unknown field");
});

test("Debrief formats accepted discountPercent expectations with a trailing %", () => {
  const lab = discountPercentLab();
  const prior = load(lab);
  const actions: Assertion["actions"] = [
    { type: "subtotal", value: 50000 },
    { type: "code", value: "SAVE10" },
    { type: "apply" },
  ];
  save({
    ...prior,
    visited: 1,
    earned: {
      detective: true,
      tester: true,
      developer: true,
      reviewer: true,
    },
    reviews: Object.fromEntries(
      lab.candidates.map((c) => [
        c.id,
        { approve: c.approve, reason: c.reason, passed: true },
      ]),
    ),
    accepted: {
      actions,
      field: "discountPercent",
      value: "10.00",
    },
  });

  render(<Debrief lab={lab} />);
  expect(screen.getByText("Selected field:").closest("p")?.textContent).toBe(
    "Selected field: Discount rate",
  );
  expect(screen.getByText("Expected value:").closest("p")?.textContent).toBe(
    "Expected value: 10%",
  );
});
