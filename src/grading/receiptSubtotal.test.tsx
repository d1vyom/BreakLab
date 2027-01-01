import { expect, test } from "vitest";
import { catalog, observe, validateLab } from "../content";
import { execute } from "../runner/engine";
import { checkTest, formatTesterValue, type Assertion } from "./roles";

const coupon = catalog.find((l) => l.view.kind === "receipt")!;

function subtotalLab(format: "rupees" | "quantity" = "rupees") {
  const lab = structuredClone(coupon);
  lab.view.fields.push(
    { path: "subtotal", label: "Subtotal", format },
    { path: "total", label: "Total", format: "rupees" },
  );
  // Corrupts subtotal, then hides it with an equal discount.
  lab.original = `function step(state, action) {
    if (action.type === "subtotal") return { ...state, subtotal: action.value };
    return { ...state, subtotal: 50100, discount: 100 };
  }`;
  lab.reference = `function step(state, action) {
    if (action.type === "subtotal") return { ...state, subtotal: action.value };
    return state;
  }`;
  return validateLab(lab);
}

test("subtotal assertion catches corruption that total misses", async () => {
  const lab = subtotalLab();
  const actions: Assertion["actions"] = [
    { type: "subtotal", value: 50000 },
    { type: "apply" },
  ];
  const signal = new AbortController().signal;
  const check = (field: string) =>
    checkTest(lab, { actions, field, value: "500" }, signal, execute);

  expect(await check("total")).toMatchObject({ passed: false });
  expect(await check("subtotal")).toMatchObject({
    passed: true,
    original: 501,
    reference: 500,
  });
});

test("subtotal is observed in rupees and shown with the rupee sign", () => {
  const lab = subtotalLab();
  const state = { subtotal: 50100, code: "", discount: 0 };
  expect(observe(lab, state).subtotal).toBe(501);
  expect(formatTesterValue(lab, "subtotal", 501)).toBe("\u20B9501");
});

test("subtotal requires the rupees format", () => {
  expect(() => subtotalLab("quantity")).toThrow("for subtotal");
});
