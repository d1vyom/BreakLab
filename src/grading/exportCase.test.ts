import { expect, test } from "vitest";
import { catalog } from "../content";
import { execute } from "../runner/engine";
import { exportCase, MAX_IMPORT_BYTES, parseImportedCase } from "./exportCase";
import { checkTest } from "./roles";

const signal = new AbortController().signal;
const search = catalog.find((l) => l.id === "stale-search")!;
const cart = catalog.find((l) => l.id === "vanishing-cart")!;

test.each(["vanishing-cart", "stale-search"])(
  "%s exports match the audited reference traces",
  async (id) => {
    const lab = catalog.find((l) => l.id === id)!;
    for (const fixture of lab.fixtures) {
      const accepted = {
        actions: fixture.actions,
        field: lab.view.fields[0].path,
        value: "not exported",
      };
      const exported = await exportCase(lab, accepted, signal, execute);
      expect(exported).toEqual({
        id: "exported-case",
        actions: fixture.actions,
        expected: fixture.expected,
      });
      expect(parseImportedCase(lab, JSON.stringify(exported))).toEqual(
        fixture.actions,
      );
    }
  },
);

test("parseImportedCase rejects malformed, oversized, out-of-order, and wrong-lab payloads", () => {
  expect(() => parseImportedCase(search, "{bad")).toThrow("Could not parse JSON");
  expect(() => parseImportedCase(search, "[]")).toThrow("expected object");
  expect(() => parseImportedCase(search, JSON.stringify({ actions: [] }))).toThrow(
    "at least one action",
  );
  expect(() =>
    parseImportedCase(search, " ".repeat(MAX_IMPORT_BYTES + 1)),
  ).toThrow("import limit");

  // Invalid search delivery order (deliver before search).
  expect(() =>
    parseImportedCase(
      search,
      JSON.stringify({
        id: "bad-order",
        actions: [{ type: "deliver", id: 1 }],
      }),
    ),
  ).toThrow(`belong to "${search.id}"`);

  // Wrong-lab actions (cart action imported into search lab).
  expect(() =>
    parseImportedCase(
      search,
      JSON.stringify({
        id: "wrong-lab",
        actions: cart.fixtures[0].actions,
      }),
    ),
  ).toThrow(`belong to "${search.id}"`);
});

test("a reference that cannot replay gives no export", async () => {
  const lab = { ...catalog[0], reference: "function step() { throw 1; }" };
  const accepted = {
    actions: lab.fixtures[0].actions,
    field: lab.view.fields[0].path,
    value: "",
  };

  await expect(exportCase(lab, accepted, signal, execute)).rejects.toThrow();
});

test("supplied states and answers cannot control a later grade", async () => {
  const lab = catalog.find((l) => l.id === "vanishing-cart")!;
  const { actions } = lab.fixtures.find((f) => f.id === "twice")!;
  // The reference keeps 2 notebooks and the original keeps 0. The file claims 9.
  const forged = { cart: { notebook: 9, pencil: 9 }, saved: { notebook: 9, pencil: 9 } };
  const imported = parseImportedCase(
    lab,
    JSON.stringify({
      id: "forged",
      actions,
      expected: actions.map(() => forged),
      field: "cart.pencil",
      value: "9",
      event: 1,
      passed: true,
      reference: lab.original,
    }),
  );
  expect(imported).toEqual(actions);

  const grade = (value: string) =>
    checkTest(
      lab,
      { actions: imported, field: "cart.notebook", value },
      signal,
      execute,
    );
  expect(await grade("9")).toMatchObject({ passed: false, reference: 2 });
  expect(await grade("2")).toMatchObject({
    passed: true,
    original: 0,
    reference: 2,
  });
});

test("parseImportedCase rejects expectations smuggled into a step", () => {
  const [first, ...rest] = cart.fixtures[0].actions;
  expect(() =>
    parseImportedCase(
      cart,
      JSON.stringify({ actions: [{ ...first, expected: {} }, ...rest] }),
    ),
  ).toThrow("Invalid event 1");
});
