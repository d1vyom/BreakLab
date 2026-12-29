import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";
import { catalog } from "../content";
import { audit } from "../grading";
import { report } from "./fixture-report";

const coupon = catalog.find((lab) => lab.id === "coupon-boundary")!;

test("coupon report lists the rejected and accepted patches in declaration order", async () => {
  const expected = `Lab: coupon-boundary

Expected verdicts:
- lower: Request changes
- strict: Approve

Fixture  | original | reference | lower   | strict
---------|----------|-----------|---------|-------
boundary | fail: 3  | pass      | pass    | pass
below    | pass     | pass      | fail: 2 | pass
twice    | pass     | pass      | pass    | pass
invalid  | pass     | pass      | pass    | pass
change   | pass     | pass      | fail: 5 | pass
empty    | pass     | pass      | pass    | pass

Distinguishing fixtures (vs. reference):
- lower: below, change
- strict: none

Informational (identical pass/fail patterns):
- below and change share the same pattern across all variants.
- twice, invalid and empty share the same pattern across all variants.`;
  expect(await report(coupon.id)).toEqual({ status: 0, output: expected });
});

test("expected verdicts follow each patch's approve flag, not its ID", async () => {
  const [lower, strict] = coupon.candidates;
  const lab = {
    ...coupon,
    id: "swapped-verdicts",
    candidates: [
      { ...strict, id: "lower" },
      { ...lower, id: "strict" },
      { ...strict, id: "also-approved" },
    ],
    fixtures: coupon.fixtures.map((fixture) => ({
      ...fixture,
      outcomes: {
        original: fixture.outcomes.original,
        lower: "pass" as const,
        strict: fixture.outcomes.lower,
        "also-approved": "pass" as const,
      },
    })),
  };
  const { status, output } = await report(lab.id, [lab]);
  expect(status).toBe(0);
  expect(output).toContain(`Lab: swapped-verdicts

Expected verdicts:
- lower: Approve
- strict: Request changes
- also-approved: Approve

Fixture  | original | reference | lower | strict  | also-approved
---------|----------|-----------|-------|---------|--------------
boundary | fail: 3  | pass      | pass  | pass    | pass
below    | pass     | pass      | pass  | fail: 2 | pass`);
});

test("redundant cases remain evidence even when the first mismatch moves", async () => {
  const [boundary, below] = coupon.fixtures;
  const later = {
    ...below,
    id: "later",
    actions: [below.actions[0], ...below.actions],
    expected: [below.expected[0], ...below.expected],
    outcomes: {
      ...below.outcomes,
      lower: { step: 3, path: "discount", value: 4990 },
    },
  };
  const lab = {
    ...coupon,
    id: "redundant",
    fixtures: [boundary, below, later],
  };
  const { status, output } = await report(lab.id, [lab]);
  expect(status).toBe(0);
  expect(output).toContain("- lower: below, later");
  expect(output).toContain(
    "- below and later share the same pattern across all variants.",
  );
});

test("the CLI rejects an unknown ID on stderr and lists valid IDs", () => {
  const result = spawnSync(
    process.execPath,
    ["src/tooling/cli.ts", "missing"],
    {
      encoding: "utf8",
    },
  );
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain('Unknown lab "missing"');
  expect(result.stderr).toContain(coupon.id);
});

const cli = (...args: string[]) =>
  spawnSync(process.execPath, ["src/tooling/cli.ts", ...args], {
    encoding: "utf8",
  });

test("--list prints every catalog ID once, sorted, one per line", () => {
  const result = cli("--list");
  expect(result.status).toBe(0);
  expect(result.stderr).toBe("");
  expect(result.stdout).toBe(
    catalog
      .map((lab) => lab.id)
      .sort()
      .join("\n") + "\n",
  );
});

test.each([[[]], [["--lsit"]], [["--list", "extra"]]])(
  "the CLI prints usage for %j",
  (args) => {
    const result = cli(...args);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("Usage: npm run report");
  },
);

test("a reference mismatch stops the report at the first incorrect event", async () => {
  const lab = { ...coupon, reference: coupon.original };
  const { status, output } = await report(lab.id, [lab]);
  expect(status).toBe(1);
  expect(output).toContain(
    "coupon-boundary/boundary/reference diverged at event 3",
  );
});

test("execution errors identify the fixture, patch and event", async () => {
  const lab = structuredClone(coupon);
  lab.candidates[0].source = `function step(state, action) {
    if (action.type === "code") throw new Error();
    return state;
  }`;
  const { status, output } = await report(lab.id, [lab]);
  expect(status).toBe(1);
  expect(output).toContain("coupon-boundary/boundary/lower at event 2");
  expect(output).toContain(
    "Check that step(state, action) runs without throwing.",
  );
});

test("the command audits declared failures before printing any rows", async () => {
  const lab = structuredClone(coupon);
  lab.candidates[0].source = lab.reference;
  const { status, output } = await report(lab.id, [lab]);
  expect(status).toBe(1);
  expect(output).toContain(
    "coupon-boundary/below/lower did not reproduce the declared failure",
  );
  expect(output).not.toContain("Fixture ");
});

test.each([
  ["vanishing-cart", "twice", 3, "cart.missing", 0],
  ["vanishing-cart", "twice", 3, "cart.notebook.count", 0],
  ["vanishing-cart", "twice", 3, "__proto__", 0],
  // Exists only in the actual row: the expected results are still empty.
  ["stale-search", "waiting", 3, "results.0", "ca #1"],
])(
  "an invalid failure path is located in %s/%s at step %i: %s",
  async (id, fixture, step, path, value) => {
    const lab = structuredClone(catalog.find((entry) => entry.id === id)!);
    lab.fixtures.find((entry) => entry.id === fixture)!.outcomes.original = {
      step,
      path,
      value,
    };
    const message = `${id}/${fixture}/original has an invalid failure path "${path}"; it must exist in both the actual and expected state`;
    await expect(audit(lab)).rejects.toThrow(message);
    expect(await report(id, [lab])).toEqual({ status: 1, output: message });
  },
);

test("an invalid reference state points to the event and schema field", async () => {
  const lab = { ...coupon, reference: "function step() { return {} }" };
  const { status, output } = await report(lab.id, [lab]);
  expect(status).toBe(1);
  expect(output).toContain("coupon-boundary/boundary/reference at event 1");
  expect(output).toContain("subtotal");
});
