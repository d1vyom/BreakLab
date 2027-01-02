import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";
import { catalog, type Lab } from "../content";
import { report } from "./fixture-report";

const shop = catalog.find((lab) => lab.id === "vanishing-cart")!;
const search = catalog.find((lab) => lab.id === "stale-search")!;

async function coverage(lab: Lab, fixture?: string) {
  const result = await report(lab.id, [lab], { format: "json", pairs: true, fixture });
  expect(result.status).toBe(0);
  return JSON.parse(result.output).uncoveredPairs;
}

test("pairs are ordered, include repeats and never span two shop fixtures", async () => {
  const lab = structuredClone(shop);
  lab.view.controls[2].label = "Reload";
  // Reload ends the first fixture and Add notebook starts the next.
  const expected = [
    ["Reload", "Add notebook"],
    ["Reload", "Clear cart"],
    ["Clear cart", "Add notebook"],
    ["Clear cart", "Add pencil"],
    ["Clear cart", "Clear cart"],
  ];
  expect(await coverage(lab, lab.fixtures[0].id)).toEqual({
    pairs: expected, limit: 20, truncated: false,
  });
  const plain = await report(lab.id, [lab], { format: "json" });
  expect(JSON.parse(plain.output)).not.toHaveProperty("uncoveredPairs");
});

test("search request IDs do not split a control and delivery breaks adjacency", async () => {
  // The repeated 'ca' searches have a delivery between them.
  expect((await coverage(search)).pairs).toEqual([
    ["Search ca", "Search ca"],
    ["Search cat", "Search cat"],
    ["Clear", "Clear"],
  ]);
});

test("the cap keeps the first missing pairs in declaration order", async () => {
  const lab = structuredClone(shop);
  for (const sku of ["pencil", "notebook"]) {
    lab.view.controls.push({ label: "Remove " + sku, action: { type: "remove", sku } });
  }
  const { pairs, limit, truncated } = await coverage(lab);
  expect(truncated).toBe(true);
  expect(limit).toBe(20);
  expect(pairs).toHaveLength(limit);
  expect(pairs[0]).toEqual(["Add notebook", "Remove pencil"]);
  expect(pairs.at(-1)).toEqual(["Remove notebook", "Add notebook"]);
});

test("pair labels are escaped in Markdown and the report is opt-in", async () => {
  const lab = structuredClone(shop);
  lab.view.controls[2].label = "<reload>";
  const plain = await report(lab.id, [lab], { format: "markdown" });
  const full = await report(lab.id, [lab], { format: "markdown", pairs: true });
  expect(full.output.startsWith(plain.output + "\n")).toBe(true);
  expect(full.output).toContain("&#60;reload&#62; → Add notebook");
});

test("the folder CLI accepts --pairs alongside --controls", () => {
  const result = spawnSync(
    process.execPath,
    ["src/tooling/cli.ts", "--folder", "labs/vanishing-cart", "--pairs", "--controls", "--json"],
    { encoding: "utf8" },
  );
  expect(result.status).toBe(0);
  const data = JSON.parse(result.stdout);
  expect(data).toHaveProperty("unusedControls");
  expect(data.uncoveredPairs.pairs).toHaveLength(5);
});
