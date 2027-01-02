import { expect, test } from "vitest";
import { catalog, observe, validateLab, type Lab } from "../content";
import { execute } from "../runner/engine";
import { audit } from ".";

const shop = catalog.find((lab) => lab.id === "vanishing-cart")!;
const reload = { type: "reload" };
const clear = { type: "clear" };
const addNotebook = { type: "add", sku: "notebook" };

const initial = {
  cart: { notebook: 0, pencil: 0 },
  saved: { notebook: 2, pencil: 1 },
};
const reconciled = {
  cart: { notebook: 2, pencil: 1 },
  saved: { notebook: 2, pencil: 1 },
};
const empty = {
  cart: { notebook: 0, pencil: 0 },
  saved: { notebook: 0, pencil: 0 },
};

// A synthetic lab whose visible cart starts empty while saved holds items from
// before a crash, so the first Reload reconciles the two copies.
function mismatchLab(): Lab {
  const lab = structuredClone(shop);
  return validateLab({
    ...lab,
    example: "recover",
    view: { ...lab.view, initial },
    candidates: [
      {
        ...lab.candidates[0],
        id: "copies",
        title: "Restore saved cart",
        approve: true,
        reason: "copies",
        source: lab.reference,
      },
      {
        ...lab.candidates[0],
        id: "seed",
        title: "Restore a default cart",
        approve: false,
        reason: "seed",
        source: `function step(state, action) {
  if (action.type === "add") {
    state.cart[action.sku]++;
    state.saved = { ...state.cart };
  } else if (action.type === "clear") {
    state.cart = { notebook: 0, pencil: 0 };
    state.saved = { ...state.cart };
  } else if (action.type === "reload") {
    state.cart = { notebook: 1, pencil: 0 };
  }
  return state;
}`,
      },
    ],
    fixtures: [
      {
        id: "recover",
        title: "Reload reconciles nonempty saved state",
        actions: [reload],
        expected: [reconciled],
        outcomes: {
          original: { step: 1, path: "cart.notebook", value: 0 },
          copies: "pass",
          seed: { step: 1, path: "cart.notebook", value: 1 },
        },
      },
      {
        id: "cleared",
        title: "Clear empties both copies before reload",
        actions: [clear, reload],
        expected: [empty, empty],
        outcomes: {
          original: "pass",
          copies: "pass",
          seed: { step: 2, path: "cart.notebook", value: 1 },
        },
      },
      {
        id: "overwrite",
        title: "Adding replaces the stale saved snapshot before reload",
        actions: [addNotebook, reload],
        expected: [
          { cart: { notebook: 1, pencil: 0 }, saved: { notebook: 1, pencil: 0 } },
          { cart: { notebook: 1, pencil: 0 }, saved: { notebook: 1, pencil: 0 } },
        ],
        outcomes: {
          original: { step: 2, path: "cart.notebook", value: 0 },
          copies: "pass",
          seed: "pass",
        },
      },
    ],
  });
}

test("the audit accepts a shop lab with mismatched initial cart and saved counts", async () => {
  await audit(mismatchLab());
});

test("observe keeps saved hidden while reload reconciles visible cart with saved", async () => {
  const lab = mismatchLab();
  expect(observe(lab, lab.view.initial)).toEqual({
    "cart.notebook": 0,
    "cart.pencil": 0,
  });

  const referenceRows = await execute(lab.reference, initial, [reload]);
  expect(referenceRows).toEqual([reconciled]);
  expect(observe(lab, referenceRows[0])).toEqual({
    "cart.notebook": 2,
    "cart.pencil": 1,
  });

  const originalRows = await execute(lab.original, initial, [reload]);
  expect(originalRows[0].cart).toEqual({ notebook: 0, pencil: 0 });
  expect(originalRows[0].saved).toEqual({ notebook: 2, pencil: 1 });
});

const existingShopLabIds = [
  "cart-capacity",
  "cart-spill",
  "mixed-cart",
  "pencil-removal",
  "remove-cart",
  "remove-underflow",
  "replace-cart-item",
  "vanishing-cart",
];

test("existing shipped shop labs retain matching initial cart and saved counts", () => {
  for (const id of existingShopLabIds) {
    const lab = catalog.find((entry) => entry.id === id);
    expect(lab, `Expected shipped shop lab "${id}"`).toBeDefined();
    expect(lab!.view.initial.cart).toEqual(lab!.view.initial.saved);
  }
});
