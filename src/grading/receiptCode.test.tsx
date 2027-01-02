// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { catalog, observe, validateLab, type Lab } from "../content";
import { execute, type Action } from "../runner/engine";
import { Evidence } from "../ui/Simulation";
import { Steps } from "../ui/Steps";
import { audit } from ".";
import {
  checkTest,
  expectation,
  hasInvalidExpected,
  formatTesterValue,
} from "./roles";

afterEach(cleanup);

const coupon = catalog.find((l) => l.id === "coupon-boundary")!;
const signal = new AbortController().signal;
const select: Action[] = [{ type: "code", value: "SAVE10" }];
const invalid: Action[] = [{ type: "code", value: "INVALID" }];

function codeLab(): Lab {
  const lab = structuredClone(coupon);
  lab.view.fields.push({
    path: "code",
    label: "Selected coupon",
    format: "text",
  });
  // Synthetic bug: selecting SAVE10 discards the code, but the amount stays the same.
  lab.original = lab.reference.replace(
    "code: action.value",
    'code: action.value === "SAVE10" ? "" : action.value',
  );
  return validateLab(lab);
}

test("observes exact selected coupon text and empty selection without changing numeric values", async () => {
  const lab = codeLab();
  const rows = await execute(lab.reference, lab.view.initial, [
    ...select,
    ...invalid,
  ]);
  expect(observe(lab, lab.view.initial)).toEqual({ discount: 0, code: "" });
  expect(rows.map((state) => observe(lab, state))).toEqual([
    { discount: 0, code: "SAVE10" },
    { discount: 0, code: "INVALID" },
  ]);
});

test("Tester catches code-only regression before Apply, while discount and wrong expectations do not", async () => {
  const lab = codeLab();
  const check = (field: string, value: string) =>
    checkTest(lab, { actions: select, field, value }, signal, execute);
  expect(await check("code", "SAVE10")).toMatchObject({
    passed: true,
    original: "",
    reference: "SAVE10",
    comparison: {
      expected: '"SAVE10"',
      original: "Empty",
      reference: '"SAVE10"',
    },
  });
  expect((await check("discount", "0")).passed).toBe(false);
  expect((await check("code", "save10")).passed).toBe(false);
  expect(
    await checkTest(
      lab,
      { actions: invalid, field: "code", value: "INVALID" },
      signal,
      execute,
    ),
  ).toMatchObject({ passed: false, original: "INVALID", reference: "INVALID" });
});

test("blank expected text is valid and catches a wrongly preselected coupon", async () => {
  const lab = codeLab();
  lab.original = lab.reference.replace(
    "subtotal: action.value",
    'subtotal: action.value, code: "SAVE10"',
  );
  const assertion = {
    actions: [{ type: "subtotal", value: 50000 }],
    field: "code",
    value: "",
  };
  expect(expectation(lab, assertion)).toBe("");
  expect(hasInvalidExpected(lab, assertion)).toBe(false);
  expect(formatTesterValue(lab, "code", "")).toBe("Empty");
  expect(await checkTest(lab, assertion, signal, execute)).toMatchObject({
    passed: true,
    original: "SAVE10",
    reference: "",
    comparison: { expected: "Empty", original: '"SAVE10"', reference: "Empty" },
  });
});

test("only receipt code text is accepted; shipped receipt fields stay unchanged", () => {
  const lab = codeLab();
  lab.view.fields.at(-1)!.format = "rupees";
  expect(() => validateLab(lab)).toThrow("for code");
  const shop = structuredClone(catalog.find((l) => l.view.kind === "shop")!);
  shop.view.fields.push({
    path: "code",
    label: "Selected coupon",
    format: "text",
  });
  expect(() => validateLab(shop)).toThrow("Unknown field");
  for (const receipt of catalog.filter((l) => l.view.kind === "receipt"))
    expect(receipt.view.fields.map((f) => f.path)).not.toContain("code");
});

test("Tester exposes the coupon observation with the established optional text input", () => {
  const lab = codeLab();
  render(
    <Steps
      lab={lab}
      test={{ actions: select, field: "code", value: "" }}
      edit={() => {}}
      copy={[]}
      example={select}
    />,
  );
  expect(
    screen.getByLabelText<HTMLInputElement>("Expected value").required,
  ).toBe(false);
  expect(screen.getByText("Leave blank for empty text.")).toBeTruthy();
  expect(screen.getByRole("option", { name: "Selected coupon" })).toBeTruthy();
});

test("evidence shows selected coupon changes even before Apply", async () => {
  const lab = codeLab();
  const rows = await execute(lab.reference, lab.view.initial, select);
  render(<Evidence lab={lab} actions={select} rows={rows} />);
  expect(screen.getByRole("listitem").textContent).toContain(
    'Selected coupon "" → "SAVE10"',
  );
});

test("audit accepts a synthetic case whose only divergence is the selected code", async () => {
  const lab = codeLab();
  lab.candidates = lab.candidates.map((c) => ({
    ...c,
    source: c.approve ? lab.reference : lab.original,
  }));
  const failure = { step: 1, path: "code", value: "" };
  lab.fixtures = [
    {
      id: "select-save",
      title: "Select a coupon before applying",
      actions: select,
      expected: [{ subtotal: 49900, code: "SAVE10", discount: 0 }],
      outcomes: { original: failure, lower: failure, strict: "pass" },
    },
    {
      id: "select-invalid",
      title: "Select invalid coupon",
      actions: invalid,
      expected: [{ subtotal: 49900, code: "INVALID", discount: 0 }],
      outcomes: { original: "pass", lower: "pass", strict: "pass" },
    },
  ];
  lab.example = "select-save";
  lab.target = { action: "code", fields: ["code"] };
  await expect(audit(lab)).resolves.toBeUndefined();
  // The same synthetic lab without the observation must fail the visible symptom check.
  lab.view.fields = lab.view.fields.filter((f) => f.path !== "code");
  lab.target.fields = ["discount"];
  await expect(audit(lab)).rejects.toThrow("misses the target symptom");
});
