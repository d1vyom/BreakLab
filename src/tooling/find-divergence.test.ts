import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { catalog, controls, observe, same, validateLab, type Lab } from "../content";
import { audit } from "../grading";
import { parseImportedCase } from "../grading/exportCase";
import { execute, type Action } from "../runner/engine";
import { findDivergences, run } from "./find-divergence";

// Keeps the real engine and records which sources it ran.
vi.mock("../runner/engine", { spy: true });

const cart = catalog.find((lab) => lab.id === "vanishing-cart")!;
const search = catalog.find((lab) => lab.id === "stale-search")!;

// Adds one approved patch to a lab. The lab keeps only the fixtures that the
// patch passes, as if the author had never tried the others.
function approved(lab: Lab, source: string, fixtures: string[]): Lab {
  expect(source).not.toBe(lab.reference);
  return validateLab({
    ...structuredClone(lab),
    candidates: [
      {
        ...structuredClone(lab.candidates[0]),
        id: "patch",
        title: "An approved patch",
        approve: true,
        source,
      },
    ],
    fixtures: lab.fixtures
      .filter(({ id }) => fixtures.includes(id))
      .map((fixture) => ({
        ...structuredClone(fixture),
        outcomes: { original: fixture.outcomes.original, patch: "pass" },
      })),
  });
}

// Clear empties the visible cart and forgets to save that.
const staleClear = approved(
  cart,
  cart.reference.replace(
    /state\.cart = \{ notebook: 0, pencil: 0 \};\s+state\.saved = \{ \.\.\.state\.cart \};/,
    "state.cart = { notebook: 0, pencil: 0 };",
  ),
  ["twice", "single", "mixed", "fresh"],
);

test("finds equal quantities on screen with different saved ones", async () => {
  // Today's audit accepts this lab, so no fixture sees the difference.
  await audit(staleClear);

  const report = await findDivergences(staleClear, { steps: 2, traces: 50 });
  expect(report).toEqual({
    labId: cart.id,
    limits: { steps: 2, traces: 50 },
    patches: [
      {
        id: "patch",
        // Four first steps, then four after each of the two new states.
        traces: 12,
        complete: true,
        divergences: [
          {
            kind: "hidden",
            actions: [{ type: "add", sku: "notebook" }, { type: "clear" }],
            steps: ["Add notebook", "Clear cart"],
            path: "saved.notebook",
            reference: "0",
            patch: "1",
          },
          {
            kind: "hidden",
            actions: [{ type: "add", sku: "pencil" }, { type: "clear" }],
            steps: ["Add pencil", "Clear cart"],
            path: "saved.pencil",
            reference: "0",
            patch: "1",
          },
        ],
      },
    ],
  });
});

test("every reported trace is a real one when it runs from the start", async () => {
  const { patches } = await findDivergences(staleClear, { steps: 4, traces: 200 });
  const { divergences } = patches[0];
  expect(divergences.length).toBeGreaterThan(2);
  for (const { actions } of divergences) {
    const [reference, patch] = await Promise.all(
      [staleClear.reference, staleClear.candidates[0].source].map((source) =>
        execute(source, staleClear.view.initial, actions),
      ),
    );
    expect(patch.slice(0, -1)).toEqual(reference.slice(0, -1));
    expect(patch.at(-1)).not.toEqual(reference.at(-1));
    expect(observe(staleClear, patch.at(-1)!)).toEqual(
      observe(staleClear, reference.at(-1)!),
    );
  }
});

test("the order is fixed and the lab is not changed", async () => {
  const copy = structuredClone(staleClear);
  const first = await findDivergences(staleClear);
  expect(await findDivergences(staleClear)).toEqual(first);
  expect(staleClear).toEqual(copy);
  const lengths = first.patches[0].divergences.map((d) => d.actions.length);
  expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
});

test("stops at the trace budget and says so", async () => {
  const { patches } = await findDivergences(staleClear, { steps: 4, traces: 7 });
  expect(patches[0]).toMatchObject({ traces: 7, complete: false });
  expect(patches[0].divergences).toEqual([]);

  const output = await run(["vanishing-cart", "--traces", "7"], [staleClear]);
  expect(output).toBe(`Lab: vanishing-cart

patch: 7 traces of up to 4 steps
- No difference from the reference in these traces.
- Stopped at 7 traces, so longer traces were not all tried.`);

  // A budget that is exactly enough has not stopped anything.
  const exact = await findDivergences(staleClear, { steps: 1, traces: 4 });
  expect(exact.patches[0]).toMatchObject({ traces: 4, complete: true });
});

test("the text report shows the first differences and counts the rest", async () => {
  const output = await run(["vanishing-cart"], [staleClear]);
  const { patches } = JSON.parse(
    await run(["vanishing-cart", "--json"], [staleClear]),
  );
  expect(output).toContain(`- hidden: Add notebook > Clear cart
  saved.notebook: reference 0, patch 1`);
  expect(output.match(/^- hidden: /gm)).toHaveLength(5);
  expect(output).toContain(
    `- ${patches[0].divergences.length - 5} more. Use --json to see all.`,
  );
});

test("reports visible differences and failures apart from hidden ones", async () => {
  // Without the clear case, nothing notices that Clear does nothing.
  const visible = approved(
    cart,
    cart.reference.replace('"clear"', '"never"'),
    ["twice", "single", "mixed", "fresh"],
  );
  await audit(visible);
  const shown = await findDivergences(visible, { steps: 2, traces: 50 });
  expect(shown.patches[0].divergences[0]).toMatchObject({
    kind: "visible",
    steps: ["Add notebook", "Clear cart"],
    path: "cart.notebook",
    reference: "0",
    patch: "1",
  });

  for (const [broken, message] of [
    ['throw new Error("secret")', "runs without throwing"],
    ["state.cart.notebook = -1", "does not match the rules"],
  ]) {
    const lab = approved(
      cart,
      cart.reference.replace(
        'action.type === "clear") {',
        `action.type === "clear") { ${broken}; return state;`,
      ),
      ["twice", "single", "mixed", "fresh"],
    );
    const { patches } = await findDivergences(lab, { steps: 1, traces: 50 });
    expect(patches[0].divergences).toEqual([
      {
        kind: "failure",
        actions: [{ type: "clear" }],
        steps: ["Clear cart"],
        message: expect.stringContaining(message),
      },
    ]);
  }
});

// Clear forgets to save, and it also leaves the pencils in the cart.
const twoKinds = approved(
  cart,
  cart.reference.replace(
    /state\.cart = \{ notebook: 0, pencil: 0 \};\s+state\.saved = \{ \.\.\.state\.cart \};/,
    "state.cart = { notebook: 0, pencil: state.cart.pencil };",
  ),
  ["twice", "single", "mixed", "fresh"],
);

test("--kind shows one kind and counts the others", async () => {
  await audit(twoKinds);
  const args = ["vanishing-cart", "--steps", "2"];
  const all = JSON.parse(await run([...args, "--json"], [twoKinds]));
  expect(all).not.toHaveProperty("kinds");
  expect(all.patches[0]).not.toHaveProperty("leftOut");
  const [hidden, visible] = all.patches[0].divergences;
  expect(all.patches[0].divergences).toHaveLength(2);
  expect([hidden.kind, visible.kind]).toEqual(["hidden", "visible"]);

  // The same search, with one of its two findings.
  vi.mocked(execute).mockClear();
  const json = JSON.parse(
    await run([...args, "--json", "--kind", "visible"], [twoKinds]),
  );
  const calls = vi.mocked(execute).mock.calls.length;
  expect(json).toEqual({
    ...all,
    kinds: ["visible"],
    patches: [
      { ...all.patches[0], divergences: [visible], leftOut: { hidden: 1 } },
    ],
  });
  vi.mocked(execute).mockClear();
  const text = await run(args, [twoKinds]);
  expect(vi.mocked(execute).mock.calls).toHaveLength(calls);

  expect(text).toBe(`Lab: vanishing-cart

patch: 12 traces of up to 2 steps
- hidden: Add notebook > Clear cart
  saved.notebook: reference 0, patch 1
- visible: Add pencil > Clear cart
  cart.pencil: reference 0, patch 1`);
  expect(await run([...args, "--kind", "visible"], [twoKinds]))
    .toBe(`Lab: vanishing-cart
Only findings of kind: visible

patch: 12 traces of up to 2 steps
- visible: Add pencil > Clear cart
  cart.pencil: reference 0, patch 1
- Not shown: 1 hidden.`);
});

test("--kind can be repeated and never hides that something was found", async () => {
  const args = ["vanishing-cart", "--steps", "2"];
  const both = ["--kind", "visible", "--kind", "hidden", "--kind", "visible"];
  const output = await run([...args, ...both], [twoKinds]);
  expect(output).toContain("Only findings of kind: hidden, visible\n");
  expect(output).toContain("- hidden: Add notebook");
  expect(output).toContain("- visible: Add pencil");
  expect(output).not.toContain("Not shown");

  // The budget ends early, whatever is shown.
  expect(
    await run([...args, "--traces", "11", "--kind", "failure"], [twoKinds]),
  ).toBe(`Lab: vanishing-cart
Only findings of kind: failure

patch: 11 traces of up to 2 steps
- No finding of this kind in these traces.
- Not shown: 1 hidden.
- Stopped at 11 traces, so longer traces were not all tried.`);

  expect(await run([...args, "--kind", "failure"], [twoKinds])).toContain(
    "- Not shown: 1 hidden, 1 visible.",
  );

  // Nothing was left out here, so there really is no difference.
  expect(
    await run(["vanishing-cart", "--traces", "7", "--kind", "failure"], [twoKinds]),
  ).toContain("- No difference from the reference in these traces.\n- Stopped");
});

test("--export-trace counts the findings that --kind shows", async () => {
  const args = ["vanishing-cart", "--steps", "2", "--patch", "patch"];
  const all = JSON.parse(await run([...args, "--json"], [twoKinds]));
  const [hidden, visible] = all.patches[0].divergences;
  const exported = async (...more: string[]) =>
    JSON.parse(await run([...args, ...more], [twoKinds])).actions;

  expect(await exported("--export-trace", "1")).toEqual(hidden.actions);
  expect(
    await exported("--kind", "visible", "--export-trace", "1"),
  ).toEqual(visible.actions);
  await expect(
    exported("--kind", "visible", "--export-trace", "2"),
  ).rejects.toThrow("has 1 divergence(s) of kind visible within this budget");
});

test("search traces deliver only requests that are pending", async () => {
  // A late response is ignored on screen, but it stays in the pending list.
  // The shipped fixtures would reject this patch, so it is only set up here.
  const source = search.reference.replace(
    "return { ...state, pending };",
    "return state;",
  );
  expect(source).not.toBe(search.reference);
  const lab = {
    ...search,
    candidates: [{ ...search.candidates[0], approve: true, source }],
  };
  const { patches } = await findDivergences(lab, { steps: 3, traces: 200 });
  expect(patches[0].divergences[0]).toMatchObject({
    kind: "hidden",
    steps: ["Search ca", "Search ca", "Deliver ca #1"],
    path: "pending.0.id",
    reference: "2",
    patch: "1",
  });
});

test("exports a selected search divergence as an ungraded Tester import", async () => {
  const source = search.reference.replace(
    "return { ...state, pending };",
    "return state;",
  );
  const lab = {
    ...search,
    candidates: [{ ...search.candidates[0], approve: true, source }],
  };
  const args = [lab.id, "--patch", lab.candidates[0].id, "--steps", "3"];
  const before = structuredClone(lab);
  const report = JSON.parse(await run([...args, "--json"], [lab]));
  const divergences = report.patches[0].divergences;
  expect(divergences.length).toBeGreaterThan(1);
  const raw = await run([...args, "--export-trace", "1"], [lab]);
  expect(JSON.parse(raw)).toEqual({
    actions: [
      { type: "search", query: "ca", id: 1 },
      { type: "search", query: "ca", id: 2 },
      { type: "deliver", id: 1 },
    ],
  });
  expect(parseImportedCase(lab, raw)).toEqual(divergences[0].actions);

  const second = await run([...args, "--export-trace", "2"], [lab]);
  expect(parseImportedCase(lab, second)).toEqual(divergences[1].actions);
  expect(lab).toEqual(before);
});

test("an export with no matching divergence fails instead of writing a report", async () => {
  await expect(
    run(
      [
        "vanishing-cart",
        "--patch",
        "patch",
        "--steps",
        "1",
        "--export-trace",
        "1",
      ],
      [staleClear],
    ),
  ).rejects.toThrow("has 0 divergence(s)");
  await expect(
    run(
      [
        "vanishing-cart",
        "--patch",
        "patch",
        "--steps",
        "2",
        "--export-trace",
        "3",
      ],
      [staleClear],
    ),
  ).rejects.toThrow("has 2 divergence(s)");
});

test.each([
  [["--export-trace", "1"], "--export-trace requires --patch"],
  [
    ["--patch", "patch", "--export-trace", "1", "--json"],
    "cannot be combined with --json",
  ],
  [["--patch", "patch", "--export-trace", "0"], "positive whole number"],
  [["--patch", "patch", "--export-trace", "1.5"], "positive whole number"],
  [
    ["--patch", "patch", "--export-trace", "9007199254740992"],
    "positive whole number",
  ],
])(
  "rejects invalid export options %j before running the engine",
  async (args, message) => {
    vi.mocked(execute).mockClear();
    await expect(
      run(["vanishing-cart", ...args], [staleClear]),
    ).rejects.toThrow(message);
    expect(execute).not.toHaveBeenCalled();
  },
);

test("a delivered request with no matches is a result, not a failure", async () => {
  // In this template "cat" matches nothing and "ca" has one match.
  const reference = search.reference.replace(
    /const result = [^;]+;\s*return \{ \.\.\.state, pending, results: \[result\] \};/,
    'const results = request.query === "cat" ? [] : [request.query + " #" + request.id];\n  return { ...state, pending, results };',
  );
  expect(reference).not.toBe(search.reference);
  const source = reference + "\n// an approved patch";
  const lab = {
    ...search,
    reference,
    candidates: [{ ...search.candidates[0], approve: true, source }],
  };

  vi.mocked(execute).mockClear();
  const { patches } = await findDivergences(lab, { steps: 3, traces: 200 });
  expect(patches).toEqual([
    { id: lab.candidates[0].id, traces: 45, complete: true, divergences: [] },
  ]);

  // The search goes on from both the empty response and the valid one.
  for (const [query, results] of [
    ["cat", []],
    ["ca", ["ca #1"]],
  ] as const) {
    const delivered = { query, latest: 1, pending: [], results };
    for (const code of [reference, source])
      expect(execute).toHaveBeenCalledWith(code, delivered, [
        { type: "search", id: 2, query: "ca" },
      ]);
  }
});

test("a failing reference stops the command with the trace", async () => {
  const lab = {
    ...staleClear,
    reference: staleClear.reference.replace('"clear") {', '"clear") { throw 1;'),
  };
  await expect(findDivergences(lab)).rejects.toThrow(
    "The reference of vanishing-cart fails after Clear cart: Check that step(state, action) runs without throwing.",
  );
});

test("rejected patches are left out", async () => {
  expect(await run(["vanishing-cart"])).toBe(`Lab: vanishing-cart

This lab has no approved patch to compare.`);
});

// Two approved patches, one of them with a hidden difference, and the
// rejected patch of the shipped lab.
const several = validateLab({
  ...structuredClone(staleClear),
  candidates: [
    staleClear.candidates[0],
    {
      ...staleClear.candidates[0],
      id: "other",
      title: "Another approved patch",
      source: staleClear.reference + "\n// another approved patch",
    },
    structuredClone(cart.candidates[0]),
  ],
  fixtures: staleClear.fixtures.map((fixture) => ({
    ...fixture,
    outcomes: {
      ...cart.fixtures.find(({ id }) => id === fixture.id)!.outcomes,
      ...fixture.outcomes,
      other: "pass",
    },
  })),
});

test.each(["patch", "other"])("searches only the patch %s", async (only) => {
  const budget = { steps: 3, traces: 40 };
  const all = await findDivergences(several, budget);
  expect(all.patches.map(({ id }) => id)).toEqual(["patch", "other"]);
  expect(all).not.toHaveProperty("only");

  vi.mocked(execute).mockClear();
  const report = await findDivergences(several, budget, only);
  expect(report).toEqual({
    labId: several.id,
    limits: budget,
    only,
    patches: all.patches.filter(({ id }) => id === only),
  });
  const selected = several.candidates.find(({ id }) => id === only)!;
  expect(new Set(vi.mocked(execute).mock.calls.map(([source]) => source))).toEqual(
    new Set([several.reference, selected.source]),
  );
});

test("the report names the selected patch and its budget", async () => {
  const args = ["vanishing-cart", "--patch", "other", "--traces", "7"];
  expect(await run(args, [several])).toBe(`Lab: vanishing-cart
Only patch: other
Budget: up to 4 steps and 7 traces

other: 7 traces of up to 4 steps
- No difference from the reference in these traces.
- Stopped at 7 traces, so longer traces were not all tried.`);
  expect(JSON.parse(await run([...args, "--json"], [several]))).toMatchObject({
    limits: { steps: 4, traces: 7 },
    only: "other",
    patches: [{ id: "other", traces: 7, complete: false }],
  });
});

test.each([
  ["missing", 'Unknown patch "missing" in vanishing-cart. Choose from patch, other.'],
  ["", 'Unknown patch "" in vanishing-cart. Choose from patch, other.'],
  [
    "seed",
    'Patch "seed" of vanishing-cart is rejected, and only approved patches are compared. Choose from patch, other.',
  ],
])("refuses the patch %j before running anything", async (only, message) => {
  vi.mocked(execute).mockClear();
  await expect(run(["vanishing-cart", "--patch", only], [several])).rejects.toThrow(
    message,
  );
  expect(execute).not.toHaveBeenCalled();
});

test("says so when the lab has no approved patch to choose", async () => {
  const { id } = cart.candidates[0];
  await expect(run([cart.id, "--patch", id])).rejects.toThrow(
    "only approved patches are compared. This lab has no approved patch.",
  );
});

test("the command reports a shipped lab and exits with 0", () => {
  const result = spawnSync(
    process.execPath,
    ["src/tooling/find-divergence-cli.ts", "coupon-boundary"],
    { encoding: "utf8" },
  );
  expect(result).toMatchObject({ status: 0, stderr: "" });
  expect(result.stdout).toContain("strict: ");
  expect(result.stdout).toContain(
    "- No difference from the reference in these traces.",
  );
});

test.each([
  [[], "Name one lab."],
  [["one", "two"], "Name one lab."],
  [["vanishing-cart", "--fix"], "Unknown option"],
  [["vanishing-cart", "--patch"], "'--patch <value>' argument missing"],
  [["vanishing-cart", "--steps", "0"], "--steps needs a whole number from 1 to 8."],
  [["vanishing-cart", "--steps", "9"], "--steps needs a whole number from 1 to 8."],
  [["vanishing-cart", "--traces", "1.5"], "--traces needs a whole number from 1 to 2000."],
  [["vanishing-cart", "--traces", "2001"], "--traces needs a whole number from 1 to 2000."],
  [["vanishing-cart", "--kind", "Hidden"], "--kind needs hidden, visible, failure."],
  [["vanishing-cart", "--kind"], "'--kind <value>' argument missing"],
  [["missing"], 'Unknown lab "missing". Choose from'],
])("refuses %j", async (args, message) => {
  await expect(run(args)).rejects.toThrow(message);
});

test("an error goes to stderr and exits with 1", () => {
  const result = spawnSync(
    process.execPath,
    ["src/tooling/find-divergence-cli.ts", "missing"],
    { encoding: "utf8" },
  );
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain('Unknown lab "missing"');
});

async function withPrefixFile<T>(
  raw: string,
  test: (path: string) => Promise<T>,
) {
  const directory = mkdtempSync(join(tmpdir(), "breaklab-prefix-"));
  try {
    const path = join(directory, "prefix.json");
    writeFileSync(path, raw, "utf8");
    return await test(path);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("an action prefix limits the search to its continuations even after repeating a state", async () => {
  const prefix: Action[] = [{ type: "clear" }, { type: "add", sku: "notebook" }];
  const before = structuredClone(staleClear);
  const report = await findDivergences(
    staleClear,
    { steps: 3, traces: 6 },
    "patch",
    prefix,
  );
  expect(report).toMatchObject({
    prefix,
    patches: [
      {
        id: "patch",
        traces: 6,
        complete: true,
        divergences: [
          {
            kind: "hidden",
            actions: [...prefix, { type: "clear" }],
            steps: ["Clear cart", "Add notebook", "Clear cart"],
            path: "saved.notebook",
            reference: "0",
            patch: "1",
          },
        ],
      },
    ],
  });
  expect(staleClear).toEqual(before);
  expect(report.patches[0].divergences).toHaveLength(1);

  const stopped = await findDivergences(
    staleClear,
    { steps: 3, traces: 2 },
    "patch",
    prefix,
  );
  expect(stopped.patches[0]).toMatchObject({
    traces: 2,
    complete: false,
    divergences: [],
  });
  const exact = await findDivergences(
    staleClear,
    { steps: 2, traces: 2 },
    "patch",
    prefix,
  );
  expect(exact.patches[0]).toMatchObject({
    traces: 2,
    complete: true,
    divergences: [],
  });
});

test("a difference within the prefix is reported at its first divergent step", async () => {
  const prefix: Action[] = [
    { type: "add", sku: "notebook" },
    { type: "clear" },
    { type: "reload" },
  ];
  const report = await findDivergences(
    staleClear,
    { steps: 4, traces: 50 },
    "patch",
    prefix,
  );
  expect(report.prefix).toEqual(prefix);
  expect(report.patches[0]).toMatchObject({
    traces: 2,
    complete: true,
    divergences: [{ kind: "hidden", actions: prefix.slice(0, 2) }],
  });
});

test("reads a prefix file and exports full ordered continuations for Tester", async () => {
  const prefix: Action[] = [{ type: "add", sku: "pencil" }];
  for (const raw of [
    JSON.stringify(prefix),
    JSON.stringify({ actions: prefix }),
  ]) {
    await withPrefixFile(raw, async (path) => {
      const args = [
        "vanishing-cart",
        "--patch",
        "patch",
        "--steps",
        "2",
        "--prefix",
        path,
      ];
      const result = JSON.parse(await run([...args, "--json"], [staleClear]));
      expect(result.prefix).toEqual(prefix);
      expect(result.patches[0].divergences).toHaveLength(1);
      expect(await run(args, [staleClear])).toContain(
        "Action prefix: " + JSON.stringify(prefix),
      );
      const exported = await run(
        [...args, "--export-trace", "1"],
        [staleClear],
      );
      expect(parseImportedCase(staleClear, exported)).toEqual([
        ...prefix,
        { type: "clear" },
      ]);
    });
  }
});

test.each([
  ["not JSON", "not valid JSON"],
  ["[]", "at least one action"],
  [JSON.stringify([{ type: "deliver", id: 1 }]), "Invalid event 1"],
  [JSON.stringify([{ type: "add", sku: "unknown" }]), "Invalid event 1"],
  [
    JSON.stringify([{ type: "add", sku: "notebook" }, { type: "clear" }]),
    "fit within both",
  ],
  [" ".repeat(65537), "64 KiB"],
])(
  "rejects invalid or out-of-budget prefix files before engine work (%#)",
  async (raw, message) => {
    vi.mocked(execute).mockClear();
    await withPrefixFile(raw, async (path) => {
      await expect(
        run(["vanishing-cart", "--steps", "1", "--prefix", path], [staleClear]),
      ).rejects.toThrow(message);
      expect(vi.mocked(execute)).not.toHaveBeenCalled();
    });
  },
);

test("without a prefix the original report and budget are unchanged", async () => {
  const report = await findDivergences(staleClear, { steps: 2, traces: 50 });
  expect(report).not.toHaveProperty("prefix");
  expect(report.patches[0]).toMatchObject({ traces: 12, complete: true });
  expect(report.patches[0].divergences.map(({ steps }) => steps)).toEqual([
    ["Add notebook", "Clear cart"],
    ["Add pencil", "Clear cart"],
  ]);
});

test("a search prefix preserves pending request IDs and rejects illegal delivery order", async () => {
  const source = search.reference.replace(
    "return { ...state, pending };",
    "return state;",
  );
  const lab = {
    ...search,
    candidates: [{ ...search.candidates[0], approve: true, source }],
  };
  const prefix: Action[] = [
    { type: "search", query: "ca", id: 1 },
    { type: "search", query: "ca", id: 2 },
  ];
  const budget = { steps: 3, traces: 50 };
  const report = await findDivergences(lab, budget, undefined, prefix);
  expect(report.patches[0].divergences[0]).toMatchObject({
    kind: "hidden",
    actions: [...prefix, { type: "deliver", id: 1 }],
  });
  vi.mocked(execute).mockClear();
  await expect(
    findDivergences(lab, budget, undefined, [
      { type: "search", query: "ca", id: 1 },
      { type: "deliver", id: 2 },
    ]),
  ).rejects.toThrow("Invalid event 2");
  expect(vi.mocked(execute)).not.toHaveBeenCalled();
});

const coupon = catalog.find((lab) => lab.id === "coupon-boundary")!;

// Every legal trace of up to `length` steps, without the search under test.
async function shortestDifference(lab: Lab, source: string, length: number) {
  let level: Action[][] = [[]];
  for (let size = 1; size <= length; size++) {
    level = level.flatMap((actions) =>
      controls(lab, actions).map(({ action }) => [...actions, action]),
    );
    for (const actions of level) {
      const [reference, actual] = await Promise.all(
        [lab.reference, source].map((code) =>
          execute(code, lab.view.initial, actions),
        ),
      );
      if (!same(reference, actual)) return size;
    }
  }
}

test.each([
  ["original", cart.original],
  ["seed", cart.candidates.find(({ id }) => id === "seed")!.source],
])("--variant %s finds the shortest case against the reference", async (variant, source) => {
  const before = structuredClone(cart);
  vi.mocked(execute).mockClear();
  const report = await findDivergences(cart, { steps: 3, traces: 200 }, undefined, undefined, variant);
  expect(new Set(vi.mocked(execute).mock.calls.map(([code]) => code))).toEqual(
    new Set([cart.reference, source]),
  );
  expect(report).toMatchObject({
    labId: cart.id,
    variant,
    patches: [{ id: variant, complete: true }],
  });
  expect(report).not.toHaveProperty("only");
  expect(report.patches).toHaveLength(1);

  const [first] = report.patches[0].divergences;
  expect(first.actions).toHaveLength((await shortestDifference(cart, source, 3))!);
  expect(cart).toEqual(before);
});

test("the original and a rejected patch give separate reports", async () => {
  const run1 = await run([coupon.id, "--variant", "original"]);
  const run2 = await run([coupon.id, "--variant", "lower"]);
  expect(run1).toMatch(
    /^Lab: coupon-boundary\nOnly variant: original\nBudget: up to 4 steps and 200 traces\n\noriginal: \d+ traces/,
  );
  expect(run2).toMatch(/^Lab: coupon-boundary\nOnly variant: lower\n/);
  expect(run2).toContain("\nlower: ");
  expect(run1.split("\n")[5]).toMatch(/^- (hidden|visible|failure): /);
  expect(run2.split("\n")[5]).toMatch(/^- (hidden|visible|failure): /);
  expect(run1).not.toBe(run2.replaceAll("lower", "original"));
});

test("--variant says when its budget ended early", async () => {
  const output = await run([cart.id, "--variant", "original", "--traces", "1"]);
  expect(output).toBe(`Lab: vanishing-cart
Only variant: original
Budget: up to 4 steps and 1 traces

original: 1 traces of up to 4 steps
- No difference from the reference in these traces.
- Stopped at 1 traces, so longer traces were not all tried.`);
});

test("--variant works with --prefix", async () => {
  const prefix: Action[] = [{ type: "add", sku: "notebook" }];
  await withPrefixFile(JSON.stringify(prefix), async (path) => {
    const report = JSON.parse(
      await run([cart.id, "--variant", "original", "--prefix", path, "--json"]),
    );
    expect(report).toMatchObject({ variant: "original", prefix });
    const [{ divergences }] = report.patches;
    expect(divergences.length).toBeGreaterThan(0);
    for (const { actions } of divergences)
      expect(actions.slice(0, 1)).toEqual(prefix);
  });
});

test("--variant works with --kind and --export-trace", async () => {
  const args = [cart.id, "--variant", "original"];
  const { patches } = JSON.parse(await run([...args, "--json"]));
  const [first] = patches[0].divergences;
  const raw = await run([...args, "--kind", first.kind, "--export-trace", "1"]);
  expect(parseImportedCase(cart, raw)).toEqual(first.actions);
  await expect(run([...args, "--export-trace", "9999"])).rejects.toThrow(
    'Variant "original" has',
  );
});

test.each([
  [["--variant", "nope"], 'Unknown variant "nope" in coupon-boundary. For --variant choose from original, lower.'],
  [["--variant", "reference"], 'Unknown variant "reference"'],
  [["--variant", "strict"], 'Patch "strict" of coupon-boundary is approved. Use --patch strict instead.'],
  [["--patch", "strict", "--variant", "original"], "--patch and --variant cannot be used together."],
  [["--patch", "original"], 'Unknown patch "original"'],
])("refuses %j before running the engine", async (args, message) => {
  vi.mocked(execute).mockClear();
  await expect(run([coupon.id, ...args])).rejects.toThrow(message);
  expect(execute).not.toHaveBeenCalled();
});
