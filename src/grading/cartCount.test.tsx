// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { catalog, observe, validateLab, type Lab } from "../content";
import { execute, type State } from "../runner/engine";
import { Evidence, Simulation } from "../ui/Simulation";
import { audit } from ".";
import {
  checkTest,
  diagnose,
  expectation,
  hasInvalidExpected,
  type Assertion,
} from "./roles";

afterEach(cleanup);

const shop = catalog.find((lab) => lab.id === "vanishing-cart")!;
const countField = {
  path: "cart.count",
  label: "Items in cart",
  format: "count" as const,
};

const limited = (full: string) => `function step(state, action) {
  if (action.type === "add" && !(${full})) {
    state.cart[action.sku]++;
    state.saved = { ...state.cart };
  }
  if (action.type === "clear") {
    state.cart = { notebook: 0, pencil: 0 };
    state.saved = { ...state.cart };
  }
  if (action.type === "reload") state.cart = { ...state.saved };
  return state;
}`;
const add = (sku: string) => ({ type: "add", sku });
const holds = (notebook: number, pencil: number) => ({
  cart: { notebook, pencil },
  saved: { notebook, pencil },
});
const mixed = {
  actions: [add("notebook"), add("pencil"), add("notebook"), add("pencil")],
  expected: [holds(1, 0), holds(1, 1), holds(2, 1), holds(2, 1)],
};

// A synthetic lab: the cart holds three items in total, but the original allows
// three of each product.
function limitLab(): Lab {
  const fails = { step: 4, path: "cart.pencil", value: 2 };
  const lab = structuredClone(shop);
  return validateLab({
    ...lab,
    original: limited("state.cart[action.sku] >= 3"),
    reference: limited("state.cart.notebook + state.cart.pencil >= 3"),
    target: { action: "add", fields: [countField.path] },
    example: "mixed",
    view: { ...lab.view, fields: [...lab.view.fields, countField] },
    candidates: [
      {
        ...lab.candidates[0],
        id: "notebooks",
        approve: false,
        source: limited("state.cart.notebook >= 3"),
      },
    ],
    fixtures: [
      {
        ...mixed,
        id: "mixed",
        title: "Fill the cart with both products",
        outcomes: { original: fails, notebooks: fails },
      },
      {
        id: "below",
        title: "Stay below the limit",
        actions: mixed.actions.slice(0, 2),
        expected: mixed.expected.slice(0, 2),
        outcomes: { original: "pass", notebooks: "pass" },
      },
    ],
  });
}

const { actions } = mixed;
const signal = new AbortController().signal;

test("the audit accepts a lab whose symptom is the combined count", async () => {
  await audit(limitLab());
});

test("the count is the sum of both quantities at every event", async () => {
  const lab = limitLab();
  expect(observe(lab, lab.view.initial)).toMatchObject({ "cart.count": 0 });
  const counts = async (source: string) => {
    const rows = await execute(source, lab.view.initial, actions);
    return rows.map((row) => {
      const seen = observe(lab, row);
      expect(seen["cart.count"]).toBe(
        Number(seen["cart.notebook"]) + Number(seen["cart.pencil"]),
      );
      return seen["cart.count"];
    });
  };
  expect(await counts(lab.reference)).toEqual([1, 2, 3, 3]);
  expect(await counts(lab.original)).toEqual([1, 2, 3, 4]);
});

test("the count reads the cart and not the saved copy", () => {
  const state = { ...holds(2, 1), saved: { notebook: 5, pencil: 5 } };
  expect(observe(limitLab(), state)["cart.count"]).toBe(3);
});

test("Detective and Tester can work with the count", async () => {
  const lab = limitLab();
  expect(
    await diagnose(lab, actions, 4, lab.cause, signal, execute),
  ).toMatchObject({ passed: true });

  const check = (value: string, event?: number) =>
    checkTest(lab, { actions, field: "cart.count", value, event }, signal, execute);
  expect(await check("3")).toMatchObject({
    passed: true,
    original: 4,
    reference: 3,
  });
  expect(await check("3", 3)).toMatchObject({ passed: false, original: 3 });
});

test("the count takes the same whole numbers as other counts", () => {
  const lab = limitLab();
  const typed = (value: string): Assertion => ({
    actions,
    field: "cart.count",
    value,
  });
  expect(expectation(lab, typed("0"))).toBe(0);
  // Each product can reach 20, so the sum can be higher than one quantity.
  expect(expectation(lab, typed("40"))).toBe(40);
  expect(observe(lab, holds(20, 20))["cart.count"]).toBe(40);
  for (const value of ["", "2.5", "-1", "three"])
    expect(expectation(lab, typed(value))).toBeUndefined();
  expect(hasInvalidExpected(lab, typed("2.5"))).toBe(true);
});

test("the cart and the evidence list show the count", async () => {
  const lab = limitLab();
  const rows = await execute(lab.reference, lab.view.initial, actions);
  const { container } = render(
    <Simulation
      lab={lab}
      actions={actions}
      state={rows[3]}
      play={() => {}}
      busy={false}
    />,
  );
  expect(container.textContent).toContain("Items in cart 3");
  cleanup();

  render(<Evidence lab={lab} actions={actions} rows={rows} />);
  expect(screen.getAllByRole("listitem")[2].textContent).toContain(
    "Items in cart 2 → 3",
  );
});

test("the cart state keeps its shape", () => {
  const lab = limitLab();
  const stored = holds(1, 1);
  expect(() => observe(lab, { ...stored, count: 2 })).toThrow();
  expect(() =>
    observe(lab, { ...stored, cart: { ...stored.cart, count: 2 } } as State),
  ).toThrow();
});

test("only shop views can use the count, and only with its own format", () => {
  const wrong = structuredClone(limitLab()) as Lab;
  wrong.view.fields.at(-1)!.format = "quantity";
  expect(() => validateLab(wrong)).toThrow('Expected \\"count\\" for cart.count');

  for (const kind of ["receipt", "search"]) {
    const lab = structuredClone(catalog.find((l) => l.view.kind === kind)!);
    lab.view.fields.push(countField);
    expect(() => validateLab(lab)).toThrow("Unknown field");
  }
});

test("shipped shop labs do not show the count", () => {
  for (const lab of catalog.filter((l) => l.view.kind === "shop"))
    expect(Object.keys(observe(lab, lab.view.initial))).toEqual([
      "cart.notebook",
      "cart.pencil",
    ]);
});
