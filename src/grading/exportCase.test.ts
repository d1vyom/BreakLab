import { expect, test } from "vitest";
import { catalog } from "../content";
import { execute } from "../runner/engine";
import { exportCase } from "./exportCase";

const signal = new AbortController().signal;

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
      expect(await exportCase(lab, accepted, signal, execute)).toEqual({
        id: "exported-case",
        actions: fixture.actions,
        expected: fixture.expected,
      });
    }
  },
);

test("a reference that cannot replay gives no export", async () => {
  const lab = { ...catalog[0], reference: "function step() { throw 1; }" };
  const accepted = {
    actions: lab.fixtures[0].actions,
    field: lab.view.fields[0].path,
    value: "",
  };

  await expect(exportCase(lab, accepted, signal, execute)).rejects.toThrow();
});
