// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import {
  catalog,
  validateActions,
  validateLab,
  validateState,
  type Lab,
} from "../content";
import { execute } from "../runner/engine";
import { decode, fresh, load, save } from "../session";
import { Simulation } from "../ui/Simulation";
import { audit } from ".";
import { parseImportedCase } from "./exportCase";
import { checkTest, replay, type Assertion } from "./roles";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const coupon = catalog.find((l) => l.id === "coupon-boundary")!;
const shop = catalog.find((l) => l.id === "vanishing-cart")!;
const search = catalog.find((l) => l.id === "stale-search")!;
const signal = new AbortController().signal;

const customStep = (eligibleCheck: string) => `function step(state, action) {
  if (action.type === "subtotal") {
    return { ...state, subtotal: action.value, discount: 0 };
  }
  if (action.type === "code") {
    return { ...state, code: action.value, discount: 0 };
  }
  if (action.type === "apply") {
    const eligible = ${eligibleCheck};
    return { ...state, discount: eligible ? Math.round(state.subtotal * 0.2) : 0 };
  }
  return state;
}`;

function customCouponLab(): Lab {
  const lab = structuredClone(coupon);
  return validateLab({
    ...lab,
    id: "spring-coupon",
    title: "Spring coupon",
    example: "eligible",
    original: customStep(`state.code === "SPRING20" && state.subtotal > 50000`),
    reference: customStep(
      `state.code === "SPRING20" && state.subtotal >= 50000`,
    ),
    target: { action: "apply", fields: ["discount"] },
    view: {
      ...lab.view,
      codes: ["SPRING20", "EXPIRED-26", "VIP_15"],
      controls: [
        { label: "₹499", action: { type: "subtotal", value: 49900 } },
        { label: "₹500", action: { type: "subtotal", value: 50000 } },
        { label: "₹501", action: { type: "subtotal", value: 50100 } },
        { label: "SPRING20", action: { type: "code", value: "SPRING20" } },
        { label: "EXPIRED-26", action: { type: "code", value: "EXPIRED-26" } },
        { label: "VIP_15", action: { type: "code", value: "VIP_15" } },
        { label: "Apply", action: { type: "apply" } },
      ],
    },
    candidates: [
      {
        ...lab.candidates[0],
        id: "any-code",
        title: "Ignore coupon code check",
        approve: false,
        source: customStep(`state.subtotal >= 50000`),
      },
    ],
    fixtures: [
      {
        id: "eligible",
        title: "SPRING20 qualifies at ₹500",
        actions: [
          { type: "subtotal", value: 50000 },
          { type: "code", value: "SPRING20" },
          { type: "apply" },
        ],
        expected: [
          { subtotal: 50000, code: "", discount: 0 },
          { subtotal: 50000, code: "SPRING20", discount: 0 },
          { subtotal: 50000, code: "SPRING20", discount: 10000 },
        ],
        outcomes: {
          original: { step: 3, path: "discount", value: 0 },
          "any-code": "pass",
        },
      },
      {
        id: "ineligible",
        title: "EXPIRED-26 grants no discount at ₹500",
        actions: [
          { type: "subtotal", value: 50000 },
          { type: "code", value: "EXPIRED-26" },
          { type: "apply" },
        ],
        expected: [
          { subtotal: 50000, code: "", discount: 0 },
          { subtotal: 50000, code: "EXPIRED-26", discount: 0 },
          { subtotal: 50000, code: "EXPIRED-26", discount: 0 },
        ],
        outcomes: {
          original: "pass",
          "any-code": { step: 3, path: "discount", value: 10000 },
        },
      },
    ],
  });
}

test("default receipt labs keep SAVE10 and INVALID and pass audit unchanged", async () => {
  const receiptLabs = catalog.filter((l) => l.view.kind === "receipt");
  expect(receiptLabs.length).toBeGreaterThanOrEqual(3);
  for (const lab of receiptLabs) {
    expect(lab.view.codes).toBeUndefined();
    expect(() =>
      validateState(lab, { subtotal: 50000, code: "SAVE10", discount: 0 }),
    ).not.toThrow();
    expect(() =>
      validateState(lab, { subtotal: 50000, code: "INVALID", discount: 0 }),
    ).not.toThrow();
    await expect(audit(lab)).resolves.toBeUndefined();
  }
});

test("complete synthetic custom-code receipt lab passes audit across original, reference, control, and patch", async () => {
  const lab = customCouponLab();
  await expect(audit(lab)).resolves.toBeUndefined();
});

test("enforces count (1..6), length (1..20), character set, uniqueness, and receipt-only rules", () => {
  const withCodes = (codes: unknown) => {
    const lab = structuredClone(coupon);
    (lab.view as Record<string, unknown>).codes = codes;
    return lab;
  };

  // Max 6 codes, 1-char code, and 20-char code are accepted.
  const sixValid = withCodes([
    "A",
    "B".repeat(20),
    "SAVE10",
    "INVALID",
    "VIP_15",
    "EXPIRED-26",
  ]);
  expect(() => validateLab(sixValid)).not.toThrow();

  // Rejected allowlists.
  expect(() => validateLab(withCodes([]))).toThrow();
  expect(() =>
    validateLab(withCodes(["C1", "C2", "C3", "C4", "C5", "C6", "C7"])),
  ).toThrow();
  expect(() => validateLab(withCodes(["SAVE10", "SAVE10"]))).toThrow(
    /Duplicate coupon code/,
  );
  expect(() => validateLab(withCodes(["A".repeat(21)]))).toThrow();
  expect(() => validateLab(withCodes(["save10"]))).toThrow();
  expect(() => validateLab(withCodes(["SAVE 10"]))).toThrow();
  expect(() => validateLab(withCodes(["-SAVE10"]))).toThrow();
  expect(() => validateLab(withCodes([""]))).toThrow();

  // Non-receipt labs cannot declare codes.
  const shopWithCodes = structuredClone(shop);
  shopWithCodes.view.codes = ["SAVE10"];
  expect(() => validateLab(shopWithCodes)).toThrow(
    /Only receipt labs take coupon codes/,
  );
  const searchWithCodes = structuredClone(search);
  searchWithCodes.view.codes = ["SAVE10"];
  expect(() => validateLab(searchWithCodes)).toThrow(
    /Only receipt labs take coupon codes/,
  );
});

test("rejects undeclared codes in initial state, controls, fixtures, and empty code actions", () => {
  const base = customCouponLab();

  const badInitial = structuredClone(base);
  badInitial.view.initial = { subtotal: 50000, code: "SAVE10", discount: 0 };
  expect(() => validateLab(badInitial)).toThrow(/Unknown coupon code/);

  const badControl = structuredClone(base);
  badControl.view.controls.push({
    label: "SAVE10",
    action: { type: "code", value: "SAVE10" },
  });
  expect(() => validateLab(badControl)).toThrow(/Unknown coupon code/);

  const emptyAction = structuredClone(base);
  emptyAction.view.controls.push({
    label: "Clear",
    action: { type: "code", value: "" },
  });
  expect(() => validateLab(emptyAction)).toThrow();

  const badFixtureAction = structuredClone(base);
  badFixtureAction.fixtures[0].actions[1] = { type: "code", value: "SAVE10" };
  expect(() => validateLab(badFixtureAction)).toThrow(/Invalid event 2/);

  const badSnapshot = structuredClone(base);
  badSnapshot.fixtures[0].expected[1].code = "SAVE10";
  expect(() => validateLab(badSnapshot)).toThrow(/Unknown coupon code/);

  expect(() =>
    validateActions(base, [{ type: "code", value: "spring20" }]),
  ).toThrow(/Invalid event 1/);
});

test("runtime-produced undeclared coupon state is rejected by replay()", async () => {
  const lab = customCouponLab();
  const badSource = `function step(state, action) {
    if (action.type === "code") return { ...state, code: "SAVE10", discount: 0 };
    return state;
  }`;
  await expect(
    replay(
      lab,
      badSource,
      [{ type: "code", value: "SPRING20" }],
      signal,
      execute,
    ),
  ).rejects.toMatchObject({ kind: "invalid-state", step: 1 });
});

test("Simulation renders custom coupon controls in declared order with accessible pressed state", () => {
  const lab = customCouponLab();
  const played: unknown[] = [];

  const { rerender } = render(
    <Simulation
      lab={lab}
      actions={[]}
      state={{ subtotal: 50000, code: "", discount: 0 }}
      play={(a) => played.push(a)}
      busy={false}
    />,
  );
  expect(screen.getByText("Coupon").closest("div")?.textContent).toBe(
    "Coupon None",
  );

  const buttons = screen
    .getAllByRole("button")
    .map((btn) => btn.textContent?.trim());
  expect(buttons).toEqual([
    "₹499",
    "₹500",
    "₹501",
    "SPRING20",
    "EXPIRED-26",
    "VIP_15",
    "Apply",
  ]);

  const spring = screen.getByRole("button", { name: "SPRING20" });
  expect(spring.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(spring);
  expect(played).toEqual([[{ type: "code", value: "SPRING20" }]]);

  rerender(
    <Simulation
      lab={lab}
      actions={[{ type: "code", value: "SPRING20" }]}
      state={{ subtotal: 50000, code: "SPRING20", discount: 0 }}
      play={() => {}}
      busy={false}
    />,
  );
  expect(
    screen
      .getByRole("button", { name: "SPRING20" })
      .getAttribute("aria-pressed"),
  ).toBe("true");
  expect(
    screen
      .getByRole("button", { name: "EXPIRED-26" })
      .getAttribute("aria-pressed"),
  ).toBe("false");
  expect(screen.getByText("Coupon").closest("div")?.textContent).toBe(
    "Coupon SPRING20",
  );
});

test("Tester grading, replay, import validation, and session persistence enforce declared codes", async () => {
  const lab = customCouponLab();
  const eligible: Assertion = {
    actions: [
      { type: "subtotal", value: 50000 },
      { type: "code", value: "SPRING20" },
      { type: "apply" },
    ],
    field: "discount",
    value: "100.00",
  };
  const verdict = await checkTest(lab, eligible, signal, execute);
  expect(verdict).toMatchObject({
    passed: true,
    original: 0,
    reference: 100,
    expected: 100,
  });

  // Imported JSON accepts declared custom codes and rejects undeclared SAVE10.
  expect(
    parseImportedCase(lab, JSON.stringify({ actions: eligible.actions })),
  ).toEqual(eligible.actions);
  expect(() =>
    parseImportedCase(
      lab,
      JSON.stringify({ actions: [{ type: "code", value: "SAVE10" }] }),
    ),
  ).toThrow(/Invalid event 1/);

  // Session persists valid custom-code progress and rejects undeclared saved actions.
  const validProgress = {
    ...fresh(lab),
    traces: {
      detective: eligible.actions,
      tester: [],
      developer: [],
      reviewer: [],
    },
    accepted: eligible,
    earned: {
      detective: false,
      tester: true,
      developer: false,
      reviewer: false,
    },
  };
  save(validProgress);
  expect(load(lab).accepted).toEqual(eligible);
  expect(load(lab).traces.detective).toEqual(eligible.actions);

  const badProgress = {
    ...fresh(lab),
    traces: {
      detective: [{ type: "code", value: "SAVE10" }],
      tester: [],
      developer: [],
      reviewer: [],
    },
  };
  expect(() => decode(lab, badProgress)).toThrow(/Invalid event 1/);
});
