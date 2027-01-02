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

const savedCountField = {
  path: "saved.count",
  label: "Saved items",
  format: "count" as const,
};
const savedNotebookField = {
  path: "saved.notebook",
  label: "Saved notebooks",
  format: "quantity" as const,
};
const savedPencilField = {
  path: "saved.pencil",
  label: "Saved pencils",
  format: "quantity" as const,
};

// In this synthetic clone, pencils stay unsaved until the next notebook add.
// The original saves every add; live quantities match the reference at the
// first mismatch, so only the saved observation can reveal the timing bug.
const saveTimingSource = (
  saveCondition: string,
) => `function step(state, action) {
  if (action.type === "add") {
    state.cart[action.sku]++;
    if (${saveCondition}) state.saved = { ...state.cart };
  } else if (action.type === "reload") {
    state.cart = { ...state.saved };
  } else if (action.type === "clear") {
    state.cart = { notebook: 0, pencil: 0 };
    state.saved = { ...state.cart };
  }
  return state;
}`;

function savedCountLab(): Lab {
  const lab = structuredClone(shop);
  const reference = saveTimingSource('action.sku === "notebook"');
  lab.original = saveTimingSource("true");
  lab.reference = reference;
  lab.cause = "early-save";
  lab.causes[0] = { id: lab.cause, label: "Pencils are saved too early." };
  lab.target = { action: "add", fields: [savedPencilField.path] };
  lab.example = "mixed-timing";
  lab.view.fields.push(
    savedNotebookField,
    savedPencilField,
    countField,
    savedCountField,
  );
  lab.candidates = [
    {
      ...lab.candidates[0],
      id: "defer",
      title: "Save on notebook add",
      approve: true,
      reason: "copies",
      pitfall: "Keeps pencil changes live until the next notebook save.",
      source: reference,
    },
  ];
  lab.fixtures = [
    {
      id: lab.example,
      title: "Compare live and saved totals",
      actions: [
        add("notebook"),
        add("pencil"),
        add("notebook"),
        { type: "clear" },
      ],
      expected: [
        holds(1, 0),
        { cart: { notebook: 1, pencil: 1 }, saved: { notebook: 1, pencil: 0 } },
        holds(2, 1),
        holds(0, 0),
      ],
      outcomes: {
        original: { step: 2, path: "saved.pencil", value: 1 },
        defer: "pass",
      },
    },
    {
      id: "control",
      title: "Notebooks save and reload",
      actions: [add("notebook"), { type: "reload" }],
      expected: [holds(1, 0), holds(1, 0)],
      outcomes: { original: "pass", defer: "pass" },
    },
  ];
  return validateLab(lab);
}

test("the saved count is an independent observation in a cloned shop lab", async () => {
  const lab = savedCountLab();
  await audit(lab);
  const { actions, expected } = lab.fixtures[0];
  const reference = await execute(lab.reference, lab.view.initial, actions);
  const original = await execute(lab.original, lab.view.initial, actions);
  expect(reference).toEqual(expected);
  expect(lab.fixtures[0].actions[1].type).toBe("add");
  expect(observe(lab, original[0])).toEqual(observe(lab, reference[0]));
  expect(observe(lab, original[1])).not.toEqual(observe(lab, reference[1]));
  expect(original[1].cart).toEqual(reference[1].cart);
  expect(observe(lab, original[1])["saved.pencil"]).not.toBe(
    observe(lab, reference[1])["saved.pencil"],
  );
  expect(observe(lab, lab.view.initial)).toMatchObject({
    "saved.notebook": 0,
    "saved.pencil": 0,
    "cart.count": 0,
    "saved.count": 0,
  });
  expect(observe(lab, original[1])).toMatchObject({
    "saved.notebook": 1,
    "saved.pencil": 1,
  });
  expect(observe(lab, reference[1])).toMatchObject({
    "saved.notebook": 1,
    "saved.pencil": 0,
  });
  const totals = (rows: State[]) =>
    rows.map((row) => {
      const seen = observe(lab, row);
      return [seen["cart.count"], seen["saved.count"]];
    });
  expect(totals(reference)).toEqual([
    [1, 1],
    [2, 1],
    [3, 3],
    [0, 0],
  ]);
  expect(totals(original)).toEqual([
    [1, 1],
    [2, 2],
    [3, 3],
    [0, 0],
  ]);
});

test("Detective and Tester distinguish the saved count at the right event", async () => {
  const lab = savedCountLab();
  const { actions } = lab.fixtures[0];
  expect(
    await diagnose(lab, actions, 2, lab.cause, signal, execute),
  ).toMatchObject({
    passed: true,
  });
  const check = (field: string, value: string, event?: number) =>
    checkTest(lab, { actions, field, value, event }, signal, execute);
  expect(await check("saved.count", "1", 2)).toMatchObject({
    passed: true,
    original: 2,
    reference: 1,
  });
  expect(await check("cart.count", "2", 2)).toMatchObject({ passed: false });
  expect(await check("saved.count", "0")).toMatchObject({ passed: false });
});

test("Simulation and Evidence show both totals without adding state keys", async () => {
  const lab = savedCountLab();
  const { actions } = lab.fixtures[0];
  const original = await execute(lab.original, lab.view.initial, actions);
  const { container } = render(
    <Simulation
      lab={lab}
      actions={actions.slice(0, 2)}
      state={original[1]}
      play={() => {}}
      busy={false}
    />,
  );
  expect(container.textContent).toContain("Items in cart 2");
  expect(container.textContent).toContain("Saved notebooks 1");
  expect(container.textContent).toContain("Saved pencils 1");
  expect(container.textContent).toContain("Saved items 2");
  cleanup();

  const base = render(
    <Simulation
      lab={shop}
      actions={[]}
      state={shop.view.initial}
      play={() => {}}
      busy={false}
    />,
  );
  expect(base.container.textContent).not.toContain("Saved notebooks");
  expect(base.container.textContent).not.toContain("Saved pencils");
  cleanup();

  render(<Evidence lab={lab} actions={actions} rows={original} />);
  const events = screen.getAllByRole("listitem");
  expect(events[1].textContent).toContain("Items in cart 1 → 2");
  expect(events[1].textContent).toContain("Saved pencils 0 → 1");
  expect(events[1].textContent).toContain("Saved items 1 → 2");
  expect(events[2].textContent).toContain("Saved items 2 → 3");
  expect(events[3].textContent).toContain("Saved items 3 → 0");
  expect(() =>
    observe(lab, {
      ...holds(1, 1),
      saved: { notebook: 1, pencil: 1, count: 2 },
    }),
  ).toThrow();
});

test("saved count follows the shop count format and remains opt-in", () => {
  const lab = savedCountLab();
  const typed = (value: string): Assertion => ({
    actions: lab.fixtures[0].actions,
    field: savedCountField.path,
    value,
  });
  expect(expectation(lab, typed("0"))).toBe(0);
  expect(expectation(lab, typed("40"))).toBe(40);
  expect(
    observe(lab, { ...holds(0, 0), saved: { notebook: 20, pencil: 20 } }),
  ).toMatchObject({
    "cart.count": 0,
    "saved.count": 40,
  });
  for (const value of ["", "2.5", "-1", "three"])
    expect(expectation(lab, typed(value))).toBeUndefined();
  expect(hasInvalidExpected(lab, typed("2.5"))).toBe(true);

  const wrongFormat = structuredClone(lab);
  wrongFormat.view.fields.at(-1)!.format = "quantity";
  expect(() => validateLab(wrongFormat)).toThrow(
    'Expected \\"count\\" for saved.count',
  );
  for (const kind of ["receipt", "search"]) {
    const wrongKind = structuredClone(
      catalog.find((l) => l.view.kind === kind)!,
    );
    wrongKind.view.fields.push(savedCountField);
    expect(() => validateLab(wrongKind)).toThrow("Unknown field");
  }
  expect(observe(limitLab(), holds(1, 1))).not.toHaveProperty("saved.count");
  expect(observe(shop, holds(1, 1))).not.toHaveProperty("saved.notebook");
  expect(observe(shop, holds(1, 1))).not.toHaveProperty("saved.pencil");
  const savedOnly = structuredClone(lab);
  savedOnly.view.fields = [savedCountField];
  savedOnly.target.fields = [savedCountField.path];
  expect(observe(validateLab(savedOnly), holds(1, 1))).toEqual({ "saved.count": 2 });
  expect(expectation(shop, typed("2"))).toBeUndefined();
});

test("a derived saved count is not a fixture outcome path", async () => {
  const lab = savedCountLab();
  lab.fixtures[0].outcomes.original = { step: 2, path: "saved.count", value: 2 };
  await expect(audit(lab)).rejects.toThrow('invalid failure path "saved.count"');
});
