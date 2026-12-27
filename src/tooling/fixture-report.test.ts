import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";
import { catalog } from "../content";
import { listLabs, report } from "./fixture-report";

const coupon = catalog.find((lab) => lab.id === "coupon-boundary")!;

test("coupon report lists the rejected and accepted patches in declaration order", async () => {
  const expected = `Lab: coupon-boundary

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

test("listLabs returns sorted IDs without auditing fixture code", () => {
  const broken = { ...coupon, reference: coupon.original };
  expect(listLabs([{ ...coupon, id: "zeta" }, broken])).toBe(
    "coupon-boundary\nzeta",
  );
});

test("the CLI lists catalog lab IDs one per line in alphabetical order", () => {
  const result = spawnSync(process.execPath, ["src/tooling/cli.ts", "--list"], {
    encoding: "utf8",
  });
  expect(result.status).toBe(0);
  expect(result.stderr).toBe("");
  expect(result.stdout).toBe(
    catalog
      .map((lab) => lab.id)
      .sort()
      .join("\n") + "\n",
  );
});

test.each<[string, string[]]>([
  ["no arguments", []],
  ["an unknown flag", ["--missing"]],
  ["extra arguments", ["--list", coupon.id]],
])("the CLI rejects %s as an invalid command", (_, args) => {
  const result = spawnSync(process.execPath, ["src/tooling/cli.ts", ...args], {
    encoding: "utf8",
  });
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toBe("Usage: npm run report -- <lab-id> | --list\n");
});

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

test("an invalid reference state points to the event and schema field", async () => {
  const lab = { ...coupon, reference: "function step() { return {} }" };
  const { status, output } = await report(lab.id, [lab]);
  expect(status).toBe(1);
  expect(output).toContain("coupon-boundary/boundary/reference at event 1");
  expect(output).toContain("subtotal");
});
