import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { catalog, validateLab, type Lab } from "../content";
import { audit } from "../grading";
import { compareFolders, compareLabs, flippedOutcomes } from "./compare-labs";

const cart = catalog.find((lab) => lab.id === "vanishing-cart")!;
const search = catalog.find((lab) => lab.id === "stale-search")!;

let root: string;
let before: string;
let after: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "breaklab-compare-"));
  before = join(root, "before");
  after = join(root, "after");
  for (const folder of [before, after])
    cpSync(join("labs", cart.id), folder, { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const json = (folder: string, file: string) =>
  JSON.parse(readFileSync(join(folder, file), "utf8"));
const write = (folder: string, file: string, value: unknown) =>
  writeFileSync(join(folder, file), JSON.stringify(value, null, 2));
const contents = () =>
  [before, after].map((folder) =>
    readdirSync(folder)
      .sort()
      .map((file) => [file, readFileSync(join(folder, file), "base64")]),
  );

function changedCart(edit: (lab: Lab) => void) {
  const lab = structuredClone(cart);
  edit(lab);
  return compareLabs(cart, lab);
}

test("two equal folders have no changes", () => {
  expect(compareFolders([before, after])).toBe(`Lab: vanishing-cart
Revision: 1 -> 1

Changes that can affect saved evidence
- none

Wording, labels, credits and order
- none

This report does not decide the revision. That is up to the author.`);
});

test("a text-only change leaves the evidence part empty and writes nothing", () => {
  write(after, "manifest.json", {
    ...json(after, "manifest.json"),
    title: "The cart that forgets",
    debrief: "Copy the saved quantities back into the cart.",
  });
  const files = contents();

  const result = spawnSync(
    process.execPath,
    ["src/tooling/compare-labs-cli.ts", before, after],
    { encoding: "utf8" },
  );

  expect(result).toMatchObject({ status: 0, stderr: "" });
  expect(result.stdout).toContain(`Changes that can affect saved evidence
- none

Wording, labels, credits and order
- changed: title
- changed: debrief
`);
  expect(contents()).toEqual(files);
});

test("a changed difficulty is not evidence", () => {
  const manifest = json(before, "manifest.json");
  expect(manifest.difficulty).toBe("Easy");
  write(after, "manifest.json", { ...manifest, difficulty: "Intermediate" });

  const only = `Wording, labels, credits and order
- changed: difficulty

This report does not decide the revision. That is up to the author.`;
  expect(compareFolders([before, after])).toBe(`Lab: vanishing-cart
Revision: 1 -> 1

Changes that can affect saved evidence
- none

${only}`);

  // Control: next to a real change, each one stays in its own part.
  const fixtures = json(after, "fixtures.json") as Lab["fixtures"];
  write(
    after,
    "fixtures.json",
    fixtures.filter(({ id }) => id !== "single"),
  );
  expect(compareFolders([before, after])).toBe(`Lab: vanishing-cart
Revision: 1 -> 1

Changes that can affect saved evidence
Fixtures:
- removed: single

${only}`);
});

test("a change to a graded fixture names the case, the events and the outcomes", async () => {
  // The single case now adds a pencil, so the seed patch fails it too.
  const fixtures = json(after, "fixtures.json") as Lab["fixtures"];
  const single = fixtures.find(({ id }) => id === "single")!;
  const pencil = { notebook: 0, pencil: 1 };
  single.actions[0] = { type: "add", sku: "pencil" };
  single.expected = [
    { cart: pencil, saved: pencil },
    { cart: pencil, saved: pencil },
  ];
  single.outcomes = {
    original: { step: 2, path: "cart.pencil", value: 0 },
    seed: { step: 2, path: "cart.pencil", value: 0 },
  };
  write(after, "fixtures.json", fixtures);
  // The changed lesson is a real one, not only one that parses.
  await audit({ ...structuredClone(cart), fixtures });

  expect(compareFolders([before, after])).toContain(`Revision: 1 -> 1

Changes that can affect saved evidence
Fixtures:
- changed: single (actions from event 1, expected state from event 1, outcome for original, outcome for seed)

Wording, labels, credits and order
- none`);
});

test("a later event is named when the start of a case stays the same", () => {
  const { evidence } = changedCart((lab) => {
    const twice = lab.fixtures.find(({ id }) => id === "twice")!;
    twice.actions.push({ type: "clear" });
    twice.expected.push(structuredClone(lab.view.initial));
  });
  expect(evidence).toEqual([
    {
      area: "fixtures",
      change: "changed",
      item: "twice",
      parts: ["actions from event 4", "expected state from event 4"],
    },
  ]);
});

test("lists every kind of change that saved evidence can depend on", () => {
  const { evidence, presentation } = changedCart((lab) => {
    lab.view.initial = { ...lab.view.initial, saved: { notebook: 1, pencil: 0 } };
    lab.view.controls.pop();
    lab.view.controls.push({
      label: "Remove pencil",
      action: { type: "remove", sku: "pencil" },
    });
    lab.view.fields.pop();
    lab.view.fields[0].format = "count";
    lab.fixtures = lab.fixtures.filter(({ id }) => id !== "single");
    lab.fixtures.push({ ...lab.fixtures[0], id: "extra" });
    lab.example = "mixed";
    lab.original += "\n";
    lab.reference += "\n";
    lab.candidates[0].source += "\n";
    lab.candidates[0].approve = true;
    lab.candidates[0].reason = "copies";
    lab.candidates.push({ ...lab.candidates[0], id: "extra" });
    lab.cause = "add";
    lab.causes[2].id = "other";
    lab.reasons.pop();
    lab.target.action = "clear";
    lab.target.fields.pop();
  });
  expect(
    evidence.map(
      ({ area, change, item, parts }) =>
        `${area} ${change} ${item}${parts ? ": " + parts.join(", ") : ""}`,
    ),
  ).toEqual([
    "view changed initial state",
    'actions removed Clear cart {"type":"clear"}',
    'actions added Remove pencil {"sku":"pencil","type":"remove"}',
    "fields removed cart.pencil",
    "fields changed cart.notebook: format",
    "fixtures removed single",
    "fixtures added extra",
    "fixtures changed example",
    "patches added extra",
    "patches changed seed: verdict, reason",
    "source changed original.js",
    "source changed reference.js",
    "source changed seed.js",
    "diagnosis changed correct cause",
    "diagnosis removed cause limit",
    "diagnosis added cause other",
    "diagnosis removed reason clear",
    "diagnosis changed target action",
    "diagnosis removed target field cart.pencil",
  ]);
  expect(presentation).toEqual([]);
});

test("labels, titles, credits and order are not evidence", () => {
  const { evidence, presentation } = changedCart((lab) => {
    lab.credits = [
      { name: "Riya Sen", url: "https://github.com/riya-sen", role: "Reviewer" },
    ];
    lab.view.controls[0].label = "Add one notebook";
    // The same action with its keys the other way round.
    lab.view.controls[1].action = { sku: "pencil", type: "add" };
    lab.view.fields[0].label = "Notebooks";
    lab.fixtures[0].title = "A pair of notebooks";
    lab.candidates[0].title = "Start with a notebook";
    lab.candidates[0].pitfall = "Look at the empty cart.";
    lab.causes[0].label = "Add does not save.";
    for (const list of [
      lab.view.controls,
      lab.view.fields,
      lab.fixtures,
      lab.causes,
      lab.reasons,
      lab.target.fields,
    ])
      list.reverse();
  });
  expect(evidence).toEqual([]);
  expect(presentation).toEqual([
    "credits",
    'label of action {"sku":"notebook","type":"add"}',
    "order of actions",
    "label of field cart.notebook",
    "order of fields",
    "title of fixture twice",
    "order of fixtures",
    "title of patch seed",
    "pitfall of patch seed",
    "label of cause add",
    "order of causes",
    "order of reasons",
    "order of target fields",
  ]);
});

test("a search lab compares its queries with the default ones", () => {
  const same = structuredClone(search);
  same.view.queries = ["ca", "cat"];
  expect(compareLabs(search, validateLab(same)).evidence).toEqual([]);

  const more = structuredClone(search);
  more.view.queries = ["ca", "cat", "dog"];
  expect(compareLabs(search, validateLab(more)).evidence).toEqual([
    { area: "actions", change: "added", item: 'query "dog"' },
  ]);
});

test("other line endings are not a change", () => {
  for (const file of ["original.js", "reference.js"]) {
    const source = readFileSync(join(before, file), "utf8").replace(/\r\n/g, "\n");
    writeFileSync(join(before, file), source);
    writeFileSync(join(after, file), source.replace(/\n/g, "\r\n"));
  }
  expect(JSON.parse(compareFolders([before, after, "--json"]))).toEqual({
    labId: cart.id,
    revision: { before: 1, after: 1 },
    evidence: [],
    presentation: [],
  });
});

test("shows a changed revision without judging it", () => {
  write(after, "manifest.json", { ...json(after, "manifest.json"), revision: 2 });
  expect(compareFolders([before, after])).toContain("Revision: 1 -> 2\n");
});

test("--sections names every section of a copy-only edit as unchanged", () => {
  write(after, "manifest.json", {
    ...json(after, "manifest.json"),
    title: "The cart that forgets",
  });
  const files = contents();

  expect(compareFolders([before, after, "--sections"])).toBe(`Lab: vanishing-cart
Revision: 1 -> 1

Changes that can affect saved evidence
- none

Evidence sections compared
- View: unchanged
- Actions: unchanged
- Fields: unchanged
- Fixtures: unchanged
- Patches: unchanged
- Source files: unchanged
- Causes, reasons and target: unchanged

Wording, labels, credits and order
- changed: title

This report does not decide the revision. That is up to the author.`);
  expect(contents()).toEqual(files);
});

test("--sections tells changed sections from unchanged ones", () => {
  const fixtures = json(after, "fixtures.json") as Lab["fixtures"];
  const without = (...ids: string[]) =>
    fixtures.filter(({ id }) => !ids.includes(id));
  write(after, "fixtures.json", without("single"));
  const plain = compareFolders([before, after]);
  const output = compareFolders([before, after, "--sections"]);
  expect(output).toContain(`
- Fields: unchanged
- Fixtures: 1 change
- Patches: unchanged
`);
  // The rest of the report stays as it is.
  expect(output.replace(/Evidence sections compared\n(- .*\n)+\n/, "")).toBe(
    plain,
  );

  const data = JSON.parse(compareFolders([before, after, "--json"]));
  expect(data).not.toHaveProperty("sections");
  expect(
    JSON.parse(compareFolders([before, after, "--json", "--sections"])),
  ).toEqual({
    ...data,
    sections: {
      view: 0,
      actions: 0,
      fields: 0,
      fixtures: 1,
      patches: 0,
      source: 0,
      diagnosis: 0,
    },
  });

  write(after, "fixtures.json", without("single", "mixed"));
  expect(compareFolders([before, after, "--sections"])).toContain(
    "- Fixtures: 2 changes\n",
  );
});

test("--outcomes names the patch and the original whose outcome flipped", async () => {
  // The single case now adds a pencil, so the seed patch fails it too. The
  // mixed case becomes a fresh start, where the original works.
  const fixtures = json(after, "fixtures.json") as Lab["fixtures"];
  const single = fixtures.find(({ id }) => id === "single")!;
  const pencil = { notebook: 0, pencil: 1 };
  single.actions[0] = { type: "add", sku: "pencil" };
  single.expected = [
    { cart: pencil, saved: pencil },
    { cart: pencil, saved: pencil },
  ];
  single.outcomes = {
    original: { step: 2, path: "cart.pencil", value: 0 },
    seed: { step: 2, path: "cart.pencil", value: 0 },
  };
  const mixed = fixtures.find(({ id }) => id === "mixed")!;
  const fresh = fixtures.find(({ id }) => id === "fresh")!;
  mixed.actions = fresh.actions;
  mixed.expected = fresh.expected;
  mixed.outcomes = fresh.outcomes;
  // The changed lesson is a real one, not only one that parses.
  await audit({ ...structuredClone(cart), fixtures: structuredClone(fixtures) });
  write(after, "fixtures.json", fixtures);
  const files = contents();

  const plain = compareFolders([before, after]);
  const summary = `Declared outcomes that changed between pass and fail
This is metadata from fixtures.json. No code was run, so use npm run report for the audit.
- single, rejected patch seed: pass -> fail at event 2
- mixed, original: fail at event 4 -> pass

`;
  const output = compareFolders([before, after, "--outcomes"]);
  expect(output).toContain(`\n\n${summary}Wording, labels`);
  // The rest of the report stays as it is.
  expect(output.replace(summary, "")).toBe(plain);
  expect(contents()).toEqual(files);

  const data = JSON.parse(compareFolders([before, after, "--json"]));
  expect(data).not.toHaveProperty("declaredOutcomeFlips");
  expect(
    JSON.parse(compareFolders([before, after, "--json", "--outcomes"])),
  ).toEqual({
    ...data,
    declaredOutcomeFlips: [
      {
        fixture: "single",
        variant: "seed",
        role: "rejected",
        before: "pass",
        after: { failStep: 2 },
      },
      {
        fixture: "mixed",
        variant: "original",
        role: "original",
        before: { failStep: 4 },
        after: "pass",
      },
    ],
  });
});

test("--sections and --outcomes can be used together", () => {
  expect(compareFolders([before, after, "--sections", "--outcomes"])).toContain(
    `- Causes, reasons and target: unchanged

Declared outcomes that changed between pass and fail
`,
  );
});

test("only a change between pass and fail is a flip", () => {
  const lab = structuredClone(cart);
  const [twice, single] = lab.fixtures;
  // The same verdict, seen at another event.
  twice.outcomes.original = { step: 2, path: "cart.pencil", value: 1 };
  // A patch and a case that only one revision has.
  lab.candidates.push({ ...lab.candidates[0], id: "extra", approve: true });
  for (const fixture of lab.fixtures) fixture.outcomes.extra = "pass";
  lab.fixtures.push({ ...structuredClone(single), id: "extra-case" });
  expect(flippedOutcomes(cart, lab)).toEqual([]);
  expect(flippedOutcomes(lab, cart)).toEqual([]);

  // Two revisions that both have the approved patch.
  const next = structuredClone(lab);
  next.fixtures[1].outcomes.extra = { step: 1, path: "cart.pencil", value: 1 };
  expect(flippedOutcomes(lab, next)).toMatchObject([
    { fixture: "single", variant: "extra", role: "approved" },
  ]);
  next.candidates.find(({ id }) => id === "extra")!.approve = false;
  expect(flippedOutcomes(lab, next)).toMatchObject([{ role: "rejected" }]);

  expect(compareFolders([before, after, "--outcomes"])).toContain(
    "for the audit.\n- none\n\nWording",
  );
});

test("refuses folders that it cannot compare, and says which one", () => {
  const missing = join(root, "missing");
  expect(() => compareFolders([before, missing])).toThrow(
    `Cannot read the "after" folder ${missing}\nFolder not found.`,
  );
  expect(() => compareFolders([join(before, "view.json"), after])).toThrow(
    "This is not a folder.",
  );
  const empty = join(root, "empty");
  mkdirSync(empty);
  expect(() => compareFolders([empty, after])).toThrow(
    "There are no lab files here.",
  );
  expect(() => compareFolders([before, join("labs", search.id)])).toThrow(
    'These are different labs: "vanishing-cart" and "stale-search".',
  );

  writeFileSync(join(before, "manifest.json"), "{ broken");
  expect(() => compareFolders([before, after])).toThrow(
    /"before" folder .*\nlabs\/before\/manifest\.json: invalid JSON/,
  );
  rmSync(join(before, "manifest.json"));
  expect(() => compareFolders([before, after])).toThrow(
    "manifest.json: file is missing",
  );
});

test.each([[[]], [["one"]], [["one", "two", "three"]], [["one", "two", "--fix"]]])(
  "the command prints its usage for %j",
  (args) => {
    const result = spawnSync(
      process.execPath,
      ["src/tooling/compare-labs-cli.ts", ...args],
      { encoding: "utf8" },
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("Usage: npm run compare-labs --");
  },
);
