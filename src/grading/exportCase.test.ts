import { expect, test } from "vitest";
import { catalog } from "../content";
import { execute } from "../runner/engine";
import { exportCase, MAX_IMPORT_BYTES, parseImportedCase } from "./exportCase";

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
test("parseImportedCase measures the import limit in UTF-8 bytes, not characters", () => {
  const actions = search.fixtures[0].actions;
  const payload = (padding: string) => JSON.stringify({ actions, padding });
  const emptyBytes = new TextEncoder().encode(payload("")).length;
  const remaining = MAX_IMPORT_BYTES - emptyBytes;
  // "é" is one character but two UTF-8 bytes, so this payload stays under
  // the limit by character count while landing exactly on it by bytes.
  const padding =
    "é".repeat(Math.floor(remaining / 2)) + (remaining % 2 ? "a" : "");
  const raw = payload(padding);

  expect(new TextEncoder().encode(raw).length).toBe(MAX_IMPORT_BYTES);
  expect(raw.length).toBeLessThan(MAX_IMPORT_BYTES);
  expect(parseImportedCase(search, raw)).toEqual(actions);
  expect(() => parseImportedCase(search, payload(`${padding}a`))).toThrow(
    "import limit",
  );
});
