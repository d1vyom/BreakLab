import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";
import { catalog } from "../content";
import { audit } from "../grading";
import { markdownTable, report, reportAll, type FixtureReportJson } from "./fixture-report";
import { chmodSync, cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
recovery | fail: 5  | pass      | pass    | pass

Distinguishing fixtures (vs. reference):
- lower: below, change
- strict: none

Informational (identical fixture pass/fail patterns):
- boundary and recovery share the same pattern across all variants.
- below and change share the same pattern across all variants.
- twice, invalid and empty share the same pattern across all variants.

Informational (identical candidate pass/fail patterns):
- none`;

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
      {
        ...strict,
        id: "also-approved",
        title: "Patch C · Also approved",
        source: coupon.reference,
      },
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

  expect(output).toContain(`Distinguishing fixtures (vs. reference):
- lower: none
- strict: below, change
- also-approved: none`);

  expect(output).toContain(
    "Informational (identical candidate pass/fail patterns):\n- lower and also-approved share the same candidate pass/fail pattern across all fixtures.",
  );

  const json = await report(lab.id, [lab], { format: "json" });
  expect(JSON.parse(json.output).identicalCandidatePatternGroups).toEqual([
    ["lower", "also-approved"],
  ]);
});

test("redundant cases remain evidence even when the first mismatch moves", async () => {
  const [boundary, below] = coupon.fixtures;
  const later = {
    ...below,
    id: "later",
    title: "Below the minimum (later)",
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

test.each([
  { name: "no ID", args: [] },
  { name: "two IDs", args: ["one", "two"] },
])("prints usage for $name", ({ args }) => {
  const result = spawnSync(process.execPath, ["src/tooling/cli.ts", ...args], {
    encoding: "utf8",
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Usage: npm run report -- <lab-id>");
  expect(result.stdout).toBe("");
});

test("a reference mismatch stops the report at the first incorrect event", async () => {
  const lab = { ...coupon, reference: coupon.original };
  const location = "coupon-boundary/boundary/reference diverged at event 3";
  expect(await report(lab.id, [lab])).toEqual({ status: 1, output: location });
  // A table filter must not hide detailed failures in other fixtures.
  expect(
    await report(lab.id, [lab], { fixture: "below", details: true }),
  ).toEqual({
    status: 1,
    output: location + " (discount: expected 5000, observed 0)",
  });
});

test("detailed failures bound the first difference and mark missing entries", async () => {
  const lab = structuredClone(catalog.find((l) => l.id === "stale-search")!);
  lab.reference = `function step() {
    return { query: "ca", latest: 1, pending: [{ id: 1, query: "ca" }],
      results: ["x".repeat(120)] };
  }`;
  const { status, output } = await report(lab.id, [lab], {
    format: "json",
    details: true,
  });
  expect(status).toBe(1);
  expect(output).toContain("reverse/reference diverged at event 1");
  expect(output).toContain("results.0: expected missing, observed ");
  expect(output).toMatch(/x+…\)$/);
  expect(output).not.toContain("x".repeat(120));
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
test("json format returns structured lab, variant, and fixture outcomes", async () => {
  const { status, output } = await report(coupon.id, undefined, {
    format: "json",
  });
  expect(status).toBe(0);
  expect(JSON.parse(output)).toEqual({
    labId: "coupon-boundary",
    variants: ["original", "reference", "lower", "strict"],
    expectedVerdicts: {
      lower: "request-changes",
      strict: "approve",
    },
    fixtures: [
      {
        id: "boundary",
        results: {
          original: { failStep: 3 },
          reference: "pass",
          lower: "pass",
          strict: "pass",
        },
      },
      {
        id: "below",
        results: {
          original: "pass",
          reference: "pass",
          lower: { failStep: 2 },
          strict: "pass",
        },
      },
      {
        id: "twice",
        results: {
          original: "pass",
          reference: "pass",
          lower: "pass",
          strict: "pass",
        },
      },
      {
        id: "invalid",
        results: {
          original: "pass",
          reference: "pass",
          lower: "pass",
          strict: "pass",
        },
      },
      {
        id: "change",
        results: {
          original: "pass",
          reference: "pass",
          lower: { failStep: 5 },
          strict: "pass",
        },
      },
      {
        id: "empty",
        results: {
          original: "pass",
          reference: "pass",
          lower: "pass",
          strict: "pass",
        },
      },
      {
        id: "recovery",
        results: {
          original: { failStep: 5 },
          reference: "pass",
          lower: "pass",
          strict: "pass",
        },
      },
    ],
    distinguishingFixtures: {
      lower: ["below", "change"],
      strict: [],
    },
    identicalPatternGroups: [
      ["boundary", "recovery"],
      ["below", "change"],
      ["twice", "invalid", "empty"],
    ],
    identicalCandidatePatternGroups: [],
  });
});

test("json format audits before emitting and keeps failures out of stdout", async () => {
  const lab = structuredClone(coupon);
  lab.candidates[0].source = lab.reference;
  const result = await report(lab.id, [lab], { format: "json" });
  expect(result.status).toBe(1);
  expect(result.output).toContain(
    "coupon-boundary/below/lower did not reproduce the declared failure",
  );
  expect(() => JSON.parse(result.output)).toThrow();
});

test("a focused report prints one fixture and keeps the default output", async () => {
  const whole = await report(coupon.id);
  const focused = await report(coupon.id, undefined, { fixture: "below" });

  expect(focused.status).toBe(0);
  expect(focused.output).toContain(
    "Fixture | original | reference | lower   | strict",
  );
  expect(focused.output).toMatch(
    /^below {3}\| pass +\| pass +\| fail: 2 \| pass$/m,
  );
  expect(focused.output).not.toContain("boundary | fail: 3");
  expect(focused.output).toContain(
    "- below and change share the same pattern across all variants.",
  );
  expect(focused.output).not.toContain("twice, invalid and empty");
  expect(focused.output).toContain("- lower: below, change");
  // The unfiltered report is untouched by the new option.
  expect(whole.output).toContain("boundary | fail: 3");
  expect(whole.output).toContain("twice, invalid and empty");
});

test("a focused json report carries one fixture", async () => {
  const { status, output } = await report(coupon.id, undefined, {
    format: "json",
    fixture: "change",
  });
  expect(status).toBe(0);
  const parsed = JSON.parse(output);
  expect(parsed.fixtures.map(({ id }: { id: string }) => id)).toEqual([
    "change",
  ]);
  expect(parsed.distinguishingFixtures.lower).toEqual(["below", "change"]);
  expect(parsed.identicalPatternGroups).toEqual([["below", "change"]]);
});

test("an unknown fixture ID is refused with the list of IDs", async () => {
  const { status, output } = await report(coupon.id, undefined, {
    fixture: "nope",
  });
  expect(status).toBe(1);
  expect(output).toBe(
    'Unknown fixture "nope". Choose from boundary, below, twice, invalid, change, empty, recovery.',
  );
});

test("a focused report still fails when the rest of the lab does not audit", async () => {
  const lab = structuredClone(coupon);
  // Break a fixture the focused report does not print.
  lab.candidates[0].source = lab.reference;
  const { status, output } = await report(lab.id, [lab], { fixture: "empty" });
  expect(status).toBe(1);
  expect(output).toContain("did not reproduce the declared failure");
});

test("the CLI accepts --fixture in either position", () => {
  const after = spawnSync(
    process.execPath,
    ["src/tooling/cli.ts", coupon.id, "--fixture", "below"],
    { encoding: "utf8" },
  );
  expect(after.status).toBe(0);
  expect(after.stderr).toBe("");
  expect(after.stdout).toMatch(
    /^below {3}\| pass +\| pass +\| fail: 2 \| pass$/m,
  );
  expect(after.stdout).not.toContain("boundary | fail: 3");

  const before = spawnSync(
    process.execPath,
    ["src/tooling/cli.ts", "--fixture=below", coupon.id],
    { encoding: "utf8" },
  );
  expect(before.status).toBe(0);
  expect(before.stdout).toBe(after.stdout);

  const bad = spawnSync(
    process.execPath,
    ["src/tooling/cli.ts", coupon.id, "--fixture", "nope"],
    { encoding: "utf8" },
  );
  expect(bad.status).toBe(1);
  expect(bad.stdout).toBe("");
  expect(bad.stderr).toContain('Unknown fixture "nope"');
});

test.each([
  ["--fixture", "below", "--fixture", "boundary"],
  ["--fixture=below", "--fixture=boundary"],
  ["--fixture", "below", "--fixture=boundary"],
  ["--fixture=below", "--fixture", "boundary"],
])("the CLI refuses a second fixture: %s %s %s %s", (...flags) => {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ["src/tooling/cli.ts", coupon.id, ...flags],
    { encoding: "utf8" },
  );
  expect(status).toBe(1);
  expect(stdout).toBe("");
  expect(stderr).toContain("--fixture can only be given once.");
});

test("the CLI supports --json in either position and rejects unknown flags", () => {
  const after = spawnSync(
    process.execPath,
    ["src/tooling/cli.ts", coupon.id, "--json"],
    { encoding: "utf8" },
  );
  expect(after.status).toBe(0);
  expect(after.stderr).toBe("");
  expect(JSON.parse(after.stdout).labId).toBe(coupon.id);

  const before = spawnSync(
    process.execPath,
    ["src/tooling/cli.ts", "--details", "--json", coupon.id],
    { encoding: "utf8" },
  );
  expect(before.status).toBe(0);
  expect(before.stderr).toBe("");
  expect(JSON.parse(before.stdout)).toEqual(JSON.parse(after.stdout));

  const missing = spawnSync(
    process.execPath,
    ["src/tooling/cli.ts", "missing", "--json"],
    { encoding: "utf8" },
  );
  expect(missing.status).toBe(1);
  expect(missing.stdout).toBe("");
  expect(missing.stderr).toContain('Unknown lab "missing"');

  const badFlag = spawnSync(
    process.execPath,
    ["src/tooling/cli.ts", coupon.id, "--yaml"],
    { encoding: "utf8" },
  );
  expect(badFlag.status).toBe(1);
  expect(badFlag.stdout).toBe("");
  expect(badFlag.stderr).toContain('Unknown flag "--yaml"');
}, 30_000);

test("reports unreferenced JavaScript files in a lab folder without hiding valid files", async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "breaklab-report-"));
  try {
    const clonedDir = join(tempRoot, coupon.id);
    cpSync(join("labs", coupon.id), clonedDir, { recursive: true });
    writeFileSync(
      join(clonedDir, "abandoned.js"),
      "function step(s) { return s; }\n",
    );

    const { status, output } = await report(coupon.id, [coupon], {}, tempRoot);
    expect(status).toBe(0);
    expect(output).toContain("Unreferenced JavaScript files:\n- abandoned.js");
    expect(output).not.toContain("- original.js");
    expect(output).not.toContain("- reference.js");
    for (const candidate of coupon.candidates) {
      expect(output).not.toContain(`- ${candidate.id}.js`);
    }
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("audits an external lab folder whose parent path contains spaces", () => {
  const tempRoot = mkdtempSync(
    join(tmpdir(), "breaklab report folder with spaces-"),
  );
  try {
    const extDir = join(tempRoot, coupon.id);
    cpSync(join("labs", coupon.id), extDir, { recursive: true });
    const before = snapshotFolder(extDir);

    const result = spawnSync(
      process.execPath,
      ["src/tooling/cli.ts", "--folder", extDir],
      { encoding: "utf8" },
    );

    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain(`Lab: ${coupon.id}`);
    expect(result.stdout).toContain("Distinguishing fixtures (vs. reference):");
    expect(snapshotFolder(extDir)).toEqual(before);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}, 30_000);
test("audits an external lab folder via --folder without changing tracked labs", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "breaklab-ext-"));
  try {
    const extDir = join(tempRoot, coupon.id);
    cpSync(join("labs", coupon.id), extDir, { recursive: true });

    const ok = spawnSync(
      process.execPath,
      ["src/tooling/cli.ts", "--folder", extDir],
      { encoding: "utf8" },
    );
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain(`Lab: ${coupon.id}`);
    expect(ok.stdout).toContain("Distinguishing fixtures (vs. reference):");

    const okJson = spawnSync(
      process.execPath,
      ["src/tooling/cli.ts", "--folder", extDir, "--json"],
      { encoding: "utf8" },
    );
    expect(okJson.status).toBe(0);
    expect(JSON.parse(okJson.stdout).labId).toBe(coupon.id);

    // Invalid manifest JSON produces a clear diagnostic on stderr.
    const validManifest = readFileSync(join(extDir, "manifest.json"), "utf8");
    writeFileSync(join(extDir, "manifest.json"), "{ invalid");
    const badJson = spawnSync(
      process.execPath,
      ["src/tooling/cli.ts", "--folder", extDir],
      { encoding: "utf8" },
    );
    expect(badJson.status).toBe(1);
    expect(badJson.stderr).toContain("invalid JSON");

    // Invalid reference source produces a fixture audit diagnostic on stderr.
    writeFileSync(join(extDir, "manifest.json"), validManifest);
    writeFileSync(
      join(extDir, "reference.js"),
      "function step(state) { return state; }",
    );
    const badRef = spawnSync(
      process.execPath,
      ["src/tooling/cli.ts", "--folder", extDir],
      { encoding: "utf8" },
    );
    expect(badRef.status).toBe(1);
    expect(badRef.stdout).toBe("");
    expect(badRef.stderr).toContain("reference");

    // Missing directory fails cleanly.
    const missing = spawnSync(
      process.execPath,
      ["src/tooling/cli.ts", "--folder", join(tempRoot, "does-not-exist")],
      { encoding: "utf8" },
    );
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("Folder not found");
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}, 30_000);


test.each([[], ["--json"]])(
  "an external lab folder with an empty candidates file names that file %j",
  (...flags) => {
    const tempRoot = mkdtempSync(join(tmpdir(), "breaklab-empty-"));
    try {
      const extDir = join(tempRoot, coupon.id);
      cpSync(join("labs", coupon.id), extDir, { recursive: true });
      const run = () =>
        spawnSync(
          process.execPath,
          ["src/tooling/cli.ts", "--folder", extDir, ...flags],
          { encoding: "utf8" },
        );
      // The copy is valid, so only the empty file can cause the error below.
      expect(run()).toMatchObject({ status: 0, stderr: "" });

      writeFileSync(join(extDir, "candidates.json"), "[]");
      const empty = run();
      expect(empty.status).toBe(1);
      expect(empty.stdout).toBe("");
      expect(empty.stderr.trim()).toBe(
        "labs/coupon-boundary/candidates.json: Too small: expected array to have >=1 items",
      );
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  },
  30_000,
);

test("Markdown report prints the audited fixture matrix in declaration order", async () => {
  const expected = `Lab: coupon-boundary

Expected verdicts:
- lower: Request changes
- strict: Approve

| Fixture | original | reference | lower | strict |
| --- | --- | --- | --- | --- |
| boundary | fail: 3 | pass | pass | pass |
| below | pass | pass | fail: 2 | pass |
| twice | pass | pass | pass | pass |
| invalid | pass | pass | pass | pass |
| change | pass | pass | fail: 5 | pass |
| empty | pass | pass | pass | pass |
| recovery | fail: 5 | pass | pass | pass |

Distinguishing fixtures (vs. reference):
- lower: below, change
- strict: none

Informational (identical fixture pass/fail patterns):
- boundary and recovery share the same pattern across all variants.
- below and change share the same pattern across all variants.
- twice, invalid and empty share the same pattern across all variants.

Informational (identical candidate pass/fail patterns):
- none`;

  expect(await report(coupon.id, undefined, { format: "markdown" })).toEqual({
    status: 0,
    output: expected,
  });

  const focused = await report(coupon.id, undefined, {
    format: "markdown",
    fixture: "below",
  });
  expect(focused.status).toBe(0);
  expect(focused.output).toContain("| below | pass | pass | fail: 2 | pass |");
  expect(focused.output).not.toContain("| boundary |");
  expect(focused.output).toContain("- lower: below, change");
});

test("reportAll summarizes synthetic passing and failing labs and matches individual audits", async () => {
  const passingLab = structuredClone(coupon);
  const failingLab = structuredClone(coupon);
  failingLab.id = "broken-coupon";
  failingLab.candidates[0].source = failingLab.reference;

  const singlePass = await report(passingLab.id, [passingLab]);
  const singleFail = await report(failingLab.id, [failingLab]);
  expect(singlePass.status).toBe(0);
  expect(singleFail.status).toBe(1);

  const allPass = await reportAll([passingLab], { format: "json" });
  expect(allPass.status).toBe(0);
  expect(JSON.parse(allPass.output)).toEqual({
    overall: "pass",
    summary: {
      totalLabs: 1,
      passedLabs: 1,
      failedLabs: 0,
      totalFixtures: passingLab.fixtures.length,
      totalCandidates: passingLab.candidates.length,
      totalUnreferencedFiles: 0,
    },
    labs: [
      {
        labId: passingLab.id,
        status: "pass",
        fixtures: passingLab.fixtures.length,
        candidates: passingLab.candidates.length,
        variants: 2 + passingLab.candidates.length,
        unreferencedFiles: 0,
      },
    ],
  });

  const mixedText = await reportAll([passingLab, failingLab]);
  expect(mixedText.status).toBe(1);
  expect(mixedText.output).toContain("Catalog audit: 2 labs (1 passed, 1 failed)");
  expect(mixedText.output).toContain("Overall: FAIL (1/2 labs,");
  expect(mixedText.output).toContain(singleFail.output);

  const mixedJson = await reportAll([passingLab, failingLab], { format: "json" });
  expect(mixedJson.status).toBe(1);
  const parsed = JSON.parse(mixedJson.output);
  expect(parsed.overall).toBe("fail");
  expect(parsed.summary.passedLabs).toBe(1);
  expect(parsed.summary.failedLabs).toBe(1);
  expect(parsed.labs[1]).toMatchObject({
    labId: "broken-coupon",
    status: "fail",
    error: singleFail.output,
  });

  // A malformed lab path (file where a directory is expected) records that lab's failure and continues.
  const tempRoot = mkdtempSync(join(tmpdir(), "breaklab-malformed-dir-"));
  try {
    const malformedLab = structuredClone(coupon);
    malformedLab.id = "not-a-directory";
    writeFileSync(join(tempRoot, "not-a-directory"), "not a dir");
    const resilient = await reportAll([malformedLab, passingLab], { format: "json" }, tempRoot);
    expect(resilient.status).toBe(1);
    const resParsed = JSON.parse(resilient.output);
    expect(resParsed.summary.passedLabs).toBe(1);
    expect(resParsed.summary.failedLabs).toBe(1);
    expect(resParsed.labs[0].status).toBe("fail");
    expect(resParsed.labs[1]).toMatchObject({ labId: passingLab.id, status: "pass" });

    // A failing lab still preserves its unreferencedFiles count in both lab summary and catalog totals.
    const abandonedLabDir = join(tempRoot, failingLab.id);
    cpSync(join("labs", coupon.id), abandonedLabDir, { recursive: true });
    writeFileSync(join(abandonedLabDir, "abandoned.js"), "// unused");
    const withUnref = await reportAll([passingLab, failingLab], { format: "json" }, tempRoot);
    expect(withUnref.status).toBe(1);
    const unrefParsed = JSON.parse(withUnref.output);
    expect(unrefParsed.summary.totalUnreferencedFiles).toBe(1);
    expect(unrefParsed.labs[1]).toMatchObject({
      labId: failingLab.id,
      status: "fail",
      unreferencedFiles: 1,
    });
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }

  // Empty catalog returns structured JSON when format is "json".
  const emptyJson = await reportAll([], { format: "json" });
  expect(emptyJson.status).toBe(1);
  expect(JSON.parse(emptyJson.output)).toEqual({
    overall: "fail",
    summary: {
      totalLabs: 0,
      passedLabs: 0,
      failedLabs: 0,
      totalFixtures: 0,
      totalCandidates: 0,
      totalUnreferencedFiles: 0,
    },
    labs: [],
  });
  expect(await reportAll([])).toEqual({ status: 1, output: "No labs found in catalog." });

  // Disk-backed reportAll isolates per-lab decode errors and continues auditing remaining valid labs.
  const catalogTemp = mkdtempSync(join(tmpdir(), "breaklab-decode-isolation-"));
  try {
    const brokenDir = join(catalogTemp, "a-broken");
    cpSync(join("labs", coupon.id), brokenDir, { recursive: true });
    writeFileSync(join(brokenDir, "manifest.json"), "{ invalid");
    cpSync(join("labs", coupon.id), join(catalogTemp, coupon.id), { recursive: true });

    const isolated = await reportAll(undefined, { format: "json" }, catalogTemp);
    expect(isolated.status).toBe(1);
    const isolatedParsed = JSON.parse(isolated.output);
    expect(isolatedParsed.overall).toBe("fail");
    expect(isolatedParsed.summary.totalLabs).toBe(2);
    expect(isolatedParsed.summary.passedLabs).toBe(1);
    expect(isolatedParsed.summary.failedLabs).toBe(1);
    expect(isolatedParsed.labs[0]).toMatchObject({ labId: "a-broken", status: "fail" });
    expect(isolatedParsed.labs[0].error).toContain("invalid JSON");
    expect(isolatedParsed.labs[1]).toMatchObject({ labId: coupon.id, status: "pass" });
  } finally {
    rmSync(catalogTemp, { recursive: true, force: true });
  }
});

test("the CLI supports --all in text and json modes and rejects incompatible combinations", () => {
  const text = spawnSync(process.execPath, ["src/tooling/cli.ts", "--all"], {
    encoding: "utf8",
  });
  expect(text.status).toBe(0);
  expect(text.stderr).toBe("");
  expect(text.stdout).toContain(`Catalog audit: ${catalog.length} labs (${catalog.length} passed, 0 failed)`);
  expect(text.stdout).toContain("Overall: PASS");

  const json = spawnSync(process.execPath, ["src/tooling/cli.ts", "--all", "--json"], {
    encoding: "utf8",
  });
  expect(json.status).toBe(0);
  expect(json.stderr).toBe("");
  const parsed = JSON.parse(json.stdout);
  expect(parsed.overall).toBe("pass");
  expect(parsed.summary.totalLabs).toBe(catalog.length);
  expect(parsed.labs.map((entry: { labId: string }) => entry.labId)).toEqual(
    catalog.map((lab) => lab.id),
  );

  for (const badArgs of [
    ["--all", coupon.id],
    ["--all", "--folder", "labs/coupon-boundary"],
    ["--all", "--fixture", "below"],
    ["--all", "--pairs"],
    ["--all", "--titles"],
    ["--all", "--group-failures"],
  ]) {
    const res = spawnSync(process.execPath, ["src/tooling/cli.ts", ...badArgs], {
      encoding: "utf8",
    });
    expect(res.status).toBe(1);
    expect(res.stdout).toBe("");
    expect(res.stderr).toContain("--all audits the whole catalog");
  }

  // End-to-end --all isolates a broken lab JSON instead of aborting on module import.
  const brokenRoot = mkdtempSync(join(tmpdir(), "breaklab-all-broken-catalog-"));
  try {
    for (const path of ["src", "labs", "package.json", "tsconfig.json"])
      cpSync(path, join(brokenRoot, path), { recursive: true });
    symlinkSync(join(process.cwd(), "node_modules"), join(brokenRoot, "node_modules"), "junction");
    writeFileSync(join(brokenRoot, "labs", "coupon-boundary", "manifest.json"), "{");
    const brokenAll = spawnSync(process.execPath, ["src/tooling/cli.ts", "--all", "--json"], {
      cwd: brokenRoot,
      encoding: "utf8",
    });
    expect(brokenAll.status).toBe(1);
    expect(brokenAll.stderr).toBe("");
    const brokenParsed = JSON.parse(brokenAll.stdout);
    expect(brokenParsed.overall).toBe("fail");
    expect(brokenParsed.summary.failedLabs).toBe(1);
    expect(brokenParsed.summary.passedLabs).toBe(catalog.length - 1);
    const failedEntry = brokenParsed.labs.find((e: { labId: string }) => e.labId === "coupon-boundary");
    expect(failedEntry.status).toBe("fail");
    expect(failedEntry.error).toContain("invalid JSON");
  } finally {
    rmSync(brokenRoot, { recursive: true, force: true });
  }
}, 30_000);

test("Markdown table escapes cell content without introducing extra rows or columns", () => {
  expect(
    markdownTable(["Fixture | ID", "Variant"], [
      ["line\\pipe|value\r\nnext", "<tag> & `code` *bold* [link]"],
    ]),
  ).toEqual([
    "| Fixture &#124; ID | Variant |",
    "| --- | --- |",
    "| line&#92;pipe&#124;value&#13;&#10;next | &#60;tag&#62; &#38; &#96;code&#96; &#42;bold&#42; &#91;link&#93; |",
  ]);
});

const markdownCli = (...args: string[]) =>
  spawnSync(process.execPath, ["src/tooling/cli.ts", ...args], {
    encoding: "utf8",
  });

test("Markdown CLI output is opt-in", () => {
  const cli = markdownCli;
  const after = cli(coupon.id, "--format", "markdown");
  const before = cli("--format=markdown", coupon.id);
  expect(after.status).toBe(0);
  expect(after.stderr).toBe("");
  expect(before.stdout).toBe(after.stdout);
  expect(before.status).toBe(0);
  expect(after.stdout).toContain("| boundary | fail: 3 | pass | pass | pass |");
  expect(after.stdout).toContain("| twice | pass | pass | pass | pass |");
  expect(cli(coupon.id).stdout).not.toContain("| Fixture |");
  expect(JSON.parse(cli(coupon.id, "--json").stdout).labId).toBe(coupon.id);

  const invalid = cli(coupon.id, "--format", "yaml");
  expect(invalid.status).toBe(1);
  expect(invalid.stdout).toBe("");
  expect(invalid.stderr).toContain("--format");

}, 30_000);

test.each([
  ["--json", "--format", "markdown"],
  ["--format", "markdown", "--json"],
  ["--json", "--format=markdown"],
  ["--format=markdown", "--json"],
])("rejects conflicting output format flags: %j", (...flags) => {
  const result = markdownCli(coupon.id, ...flags);

  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain(
    "--json and --format markdown cannot be used together",
  );
  expect(result.stderr).toContain("Usage: npm run report");
});

test("Markdown folder reports audit before printing a table", () => {
  const cli = markdownCli;
  const tempRoot = mkdtempSync(join(tmpdir(), "breaklab-markdown-"));
  try {
    const extDir = join(tempRoot, coupon.id);
    cpSync(join("labs", coupon.id), extDir, { recursive: true });
    const valid = cli("--folder", extDir, "--format", "markdown");
    expect(valid.status).toBe(0);
    expect(valid.stdout).toContain("| below | pass | pass | fail: 2 | pass |");
    writeFileSync(
      join(extDir, "unreferenced#&.js"),
      "function step(s) { return s; }\n",
    );
    const diagnostic = cli("--folder", extDir, "--format", "markdown");
    expect(diagnostic.status).toBe(0);
    expect(diagnostic.stdout).toContain("- unreferenced&#35;&#38;.js");
    const markers = ["- abandoned.js", "+ unused.js", "1. old.js", "2) extra.js", "    indented.js"];
    for (const file of markers) {
      writeFileSync(join(extDir, file), "function step(s) { return s; }\n");
    }
    const escaped = cli("--folder", extDir, "--format", "markdown");
    expect(escaped.status).toBe(0);
    expect(escaped.stdout).toContain("\n\nUnreferenced JavaScript files:\n");
    expect(escaped.stdout).toContain("- &#45; abandoned.js");
    expect(escaped.stdout).toContain("- &#43; unused.js");
    expect(escaped.stdout).toContain("- 1&#46; old.js");
    expect(escaped.stdout).toContain("- 2&#41; extra.js");
    expect(escaped.stdout).toContain("- &#32;&#32;&#32;&#32;indented.js");
    writeFileSync(
      join(extDir, "reference.js"),
      "function step(state) { return state; }",
    );
    const bad = cli("--folder", extDir, "--format", "markdown");
    expect(bad.status).toBe(1);
    expect(bad.stdout).toBe("");
    expect(bad.stderr).toContain("reference");
    const detailed = cli("--folder", extDir, "--format", "markdown", "--details");
    expect(detailed.status).toBe(1);
    expect(detailed.stdout).toBe("");
    expect(detailed.stderr).toContain("expected");
    expect(detailed.stderr).toContain("observed");
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}, 30_000);

const unusedHeading = "Informational (controls that no fixture uses):";
const cart = catalog.find((lab) => lab.id === "vanishing-cart")!;
const search = catalog.find((lab) => lab.id === "stale-search")!;

// The same lab with one more button, which no fixture can use yet.
function withControl(lab: typeof cart, label: string, action: typeof cart.view.controls[number]["action"]) {
  return {
    ...lab,
    id: "synthetic",
    view: { ...lab.view, controls: [...lab.view.controls, { label, action }] },
  };
}

async function unused(lab: typeof cart) {
  const { status, output } = await report(lab.id, [lab], { format: "json", controls: true });
  expect(status).toBe(0);
  return JSON.parse(output).unusedControls;
}

test("a shop control counts as unused until a fixture presses it", async () => {
  const pressed = cart.fixtures.flatMap(({ actions }) => actions);
  expect(pressed).not.toContainEqual({ type: "remove", sku: "pencil" });
  const before = await unused(cart);
  const lab = withControl(cart, "Take out a pencil", { type: "remove", sku: "pencil" });
  expect(await unused(lab)).toEqual([...before, "Take out a pencil"]);

  // Every button that a fixture presses leaves the list, and no other does.
  const expected = lab.view.controls
    .filter(({ action }) => !pressed.some((a) => JSON.stringify(a) === JSON.stringify(action)))
    .map(({ label }) => label);
  expect(await unused(lab)).toEqual(expected);
});

test("search controls are matched by query, not by the generated request ID", async () => {
  const searches = search.fixtures
    .flatMap(({ actions }) => actions)
    .filter(({ type }) => type === "search");
  // A later request has an ID that the control in view.json never has.
  expect(searches.some(({ id }) => id === 2)).toBe(true);
  const labels = (lab: typeof search) =>
    lab.view.controls
      .filter(({ action }) => action.type === "search")
      .filter(({ action }) => searches.some(({ query }) => query === action.query))
      .map(({ label }) => label);
  const list = await unused(search);
  expect(labels(search).length).toBeGreaterThan(0);
  for (const label of labels(search)) expect(list).not.toContain(label);

  const lab = withControl(search, "Search cart", { type: "search", query: "cart" });
  lab.view.queries = [...(search.view.queries ?? ["ca", "cat"]), "cart"];
  expect(await unused(lab)).toEqual([...list, "Search cart"]);
  expect(JSON.stringify(await unused(lab))).not.toContain("Deliver");
});

test("Markdown escapes a leading asterisk in an unused control label", async () => {
  const lab = withControl(cart, "* Remove pencil", { type: "remove", sku: "pencil" });
  const result = await report(lab.id, [lab], { format: "markdown", controls: true });
  expect(result.status).toBe(0);
  expect(result.output).toContain("- &#42; Remove pencil");
});

test("the unused controls are opt-in and only add a section", async () => {
  const lab = withControl(cart, "Take out a pencil", { type: "remove", sku: "pencil" });
  for (const format of ["text", "markdown"] as const) {
    const plain = await report(lab.id, [lab], { format });
    const full = await report(lab.id, [lab], { format, controls: true });
    expect(plain.status).toBe(0);
    expect(full.status).toBe(0);
    expect(plain.output).not.toContain(unusedHeading);
    expect(full.output.startsWith(`${plain.output}\n\n${unusedHeading}\n`)).toBe(true);
    expect(full.output).toContain("- Take out a pencil");
  }
  const plain = await report(lab.id, [lab], { format: "json" });
  expect(JSON.parse(plain.output)).not.toHaveProperty("unusedControls");
});

test("a focused report still checks the controls against every fixture", async () => {
  const [{ id }] = cart.fixtures;
  const all = await report(cart.id, [cart], { format: "json", controls: true });
  const one = await report(cart.id, [cart], { format: "json", controls: true, fixture: id });
  expect(JSON.parse(one.output).unusedControls).toEqual(JSON.parse(all.output).unusedControls);
});

test("the CLI accepts --controls", () => {
  const result = spawnSync(
    process.execPath,
    ["src/tooling/cli.ts", "coupon-boundary", "--controls"],
    { encoding: "utf8" },
  );
  expect(result.status).toBe(0);
  expect(result.stdout).toContain(unusedHeading);
});

test("text and json keep nonalphabetical fixture and patch declaration order", async () => {
  const [lower, strict] = coupon.candidates;
  const [boundary, below] = coupon.fixtures;
  // Both lists are declared in reverse alphabetical order.
  const patches = [strict, lower];
  const fixtures = [boundary, below];
  const lab = { ...coupon, id: "ordering", candidates: patches, fixtures };
  const variants = ["original", "reference", "strict", "lower"];

  const text = await report(lab.id, [lab]);
  expect(text.status).toBe(0);
  expect(text.output).toContain(`Expected verdicts:
- strict: Approve
- lower: Request changes

Fixture  | original | reference | strict | lower
---------|----------|-----------|--------|--------
boundary | fail: 3  | pass      | pass   | pass
below    | pass     | pass      | pass   | fail: 2

Distinguishing fixtures (vs. reference):
- strict: none
- lower: below`);

  const json = await report(lab.id, [lab], { format: "json" });
  expect(json.status).toBe(0);
  const parsed: FixtureReportJson = JSON.parse(json.output);
  expect(parsed.variants).toEqual(variants);
  expect(parsed.fixtures.map(({ id }) => id)).toEqual(["boundary", "below"]);
  for (const { results } of parsed.fixtures) {
    expect(Object.keys(results)).toEqual(variants);
  }
  expect(Object.keys(parsed.expectedVerdicts)).toEqual(["strict", "lower"]);
  expect(Object.keys(parsed.distinguishingFixtures)).toEqual(["strict", "lower"]);
  expect(parsed.expectedVerdicts).toEqual({ strict: "approve", lower: "request-changes" });
});

function snapshotFolder(dir: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(dir)
      .sort()
      .map((name) => [name, readFileSync(join(dir, name), "utf8")]),
  );
}

test("standalone --folder report supports --details and --controls without modifying a read-only folder", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "breaklab-readonly-report-"));
  const extDir = join(tempRoot, coupon.id);
  const canLock = process.platform !== "win32" && process.getuid?.() !== 0;
  try {
    cpSync(join("labs", coupon.id), extDir, { recursive: true });
    const validBefore = snapshotFolder(extDir);

    if (canLock) {
      for (const name of Object.keys(validBefore)) {
        chmodSync(join(extDir, name), 0o444);
      }
      chmodSync(extDir, 0o555);
    }

    const ok = spawnSync(
      process.execPath,
      ["src/tooling/cli.ts", "--folder", extDir, "--details", "--controls"],
      { encoding: "utf8" },
    );
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain(`Lab: ${coupon.id}`);
    expect(ok.stdout).toContain(unusedHeading);
    expect(ok.stderr).toBe("");
    expect(snapshotFolder(extDir)).toEqual(validBefore);

    const okJson = spawnSync(
      process.execPath,
      ["src/tooling/cli.ts", "--folder", extDir, "--json", "--details", "--controls"],
      { encoding: "utf8" },
    );
    expect(okJson.status).toBe(0);
    const parsed = JSON.parse(okJson.stdout);
    expect(parsed.labId).toBe(coupon.id);
    expect(Array.isArray(parsed.unusedControls)).toBe(true);
    expect(okJson.stderr).toBe("");
    expect(snapshotFolder(extDir)).toEqual(validBefore);

    // Unlock briefly to introduce a failing reference, then lock again.
    if (canLock) {
      chmodSync(extDir, 0o755);
      chmodSync(join(extDir, "reference.js"), 0o644);
    }
    writeFileSync(join(extDir, "reference.js"), "function step(state) { return state; }\n");
    const brokenBefore = snapshotFolder(extDir);
    if (canLock) {
      chmodSync(join(extDir, "reference.js"), 0o444);
      chmodSync(extDir, 0o555);
    }

    const fail = spawnSync(
      process.execPath,
      ["src/tooling/cli.ts", "--folder", extDir, "--details", "--controls"],
      { encoding: "utf8" },
    );
    expect(fail.status).toBe(1);
    expect(fail.stdout).toBe("");
    expect(fail.stderr).toContain("reference");
    expect(fail.stderr).toContain("expected");
    expect(fail.stderr).toContain("observed");
    expect(snapshotFolder(extDir)).toEqual(brokenBefore);
  } finally {
    if (canLock) {
      try {
        chmodSync(extDir, 0o755);
        for (const name of readdirSync(extDir)) {
          chmodSync(join(extDir, name), 0o644);
        }
      } catch {
        // Folder may not have been created yet.
      }
    }
    rmSync(tempRoot, { recursive: true, force: true });
  }
}, 30_000);

const titlesHeading = "Fixture titles:";

// A lab whose fixture titles all differ from their IDs.
const titled = {
  ...coupon,
  id: "synthetic-titles",
  fixtures: coupon.fixtures.map((fixture, i) => ({
    ...fixture,
    title: `Lesson case ${i + 1}: ${fixture.title}`,
  })),
};

test("fixture titles are opt-in and only add a metadata section", async () => {
  for (const format of ["text", "markdown"] as const) {
    const plain = await report(titled.id, [titled], { format });
    const full = await report(titled.id, [titled], { format, titles: true });
    expect(plain.status).toBe(0);
    expect(full.status).toBe(0);
    expect(plain.output).not.toContain(titlesHeading);
    expect(full.output.startsWith(`${plain.output}\n\n${titlesHeading}\n`)).toBe(true);
    for (const { id, title } of titled.fixtures) {
      expect(id).not.toBe(title);
      expect(full.output).toContain(`- ${id}: `);
    }
    expect(full.output).toContain(`- ${titled.fixtures[0].id}: Lesson case 1`);
  }

  const plain = JSON.parse((await report(titled.id, [titled], { format: "json" })).output);
  const full = JSON.parse(
    (await report(titled.id, [titled], { format: "json", titles: true })).output,
  );
  expect(plain).not.toHaveProperty("fixtureTitles");
  const { fixtureTitles, ...rest } = full;
  expect(rest).toEqual(plain);
  expect(fixtureTitles).toEqual(
    Object.fromEntries(titled.fixtures.map(({ id, title }) => [id, title])),
  );
  expect(Object.keys(fixtureTitles)).toEqual(titled.fixtures.map(({ id }) => id));
  expect(full.fixtures.map(({ id }: { id: string }) => id)).toEqual(
    plain.fixtures.map(({ id }: { id: string }) => id),
  );
});

test("a focused report lists only the chosen fixture title", async () => {
  const { id, title } = titled.fixtures[1];
  const json = JSON.parse(
    (await report(titled.id, [titled], { format: "json", titles: true, fixture: id })).output,
  );
  expect(json.fixtureTitles).toEqual({ [id]: title });
  const text = await report(titled.id, [titled], { titles: true, fixture: id });
  expect(text.output).toContain(`${titlesHeading}\n- ${id}: ${title}`);
  expect(text.output).not.toContain(`- ${titled.fixtures[0].id}: `);
});

test("fixture titles combine with the unused controls section", async () => {
  const both = await report(titled.id, [titled], { controls: true, titles: true });
  expect(both.status).toBe(0);
  expect(both.output).toContain(unusedHeading);
  expect(both.output).toContain(titlesHeading);
  expect(both.output.indexOf(unusedHeading)).toBeLessThan(both.output.indexOf(titlesHeading));
  const json = JSON.parse(
    (await report(titled.id, [titled], { format: "json", controls: true, titles: true })).output,
  );
  expect(Array.isArray(json.unusedControls)).toBe(true);
  expect(Object.keys(json.fixtureTitles)).toHaveLength(titled.fixtures.length);
});

test("fixture titles are not printed when the lab fails its audit", async () => {
  const broken = {
    ...titled,
    fixtures: titled.fixtures.map((fixture, i) =>
      i === 0 ? { ...fixture, outcomes: { ...fixture.outcomes, original: "pass" as const } } : fixture,
    ),
  };
  const good = await report(titled.id, [titled], { format: "json", titles: true });
  expect(good.status).toBe(0);
  const result = await report(broken.id, [broken], { format: "json", titles: true });
  expect(result.status).toBe(1);
  expect(result.output).not.toContain("fixtureTitles");
});

test("the CLI accepts --titles for a lab and a folder", () => {
  const result = spawnSync(
    process.execPath,
    ["src/tooling/cli.ts", "coupon-boundary", "--json", "--titles"],
    { encoding: "utf8" },
  );
  expect(result.status).toBe(0);
  const parsed = JSON.parse(result.stdout);
  expect(parsed.fixtureTitles.boundary).toBe("Exactly ₹500");

  const folder = spawnSync(
    process.execPath,
    ["src/tooling/cli.ts", "--folder", "labs/coupon-boundary", "--titles"],
    { encoding: "utf8" },
  );
  expect(folder.status).toBe(0);
  expect(folder.stdout).toContain(`${titlesHeading}\n- boundary: Exactly ₹500`);

  const plain = spawnSync(process.execPath, ["src/tooling/cli.ts", "coupon-boundary", "--json"], {
    encoding: "utf8",
  });
  expect(plain.stdout).not.toContain("fixtureTitles");
});

test("text report escapes line breaks in fixture titles and JSON keeps the original", async () => {
  const title = "Exactly 500\n- below: Not the below title\rSecond\r\nThird";
  const lab = {
    ...titled,
    fixtures: titled.fixtures.map((fixture, i) => (i === 0 ? { ...fixture, title } : fixture)),
  };
  const { id } = lab.fixtures[0];
  const text = await report(lab.id, [lab], { titles: true });
  expect(text.status).toBe(0);
  expect(text.output).toContain(titlesHeading);
  const section = text.output.slice(text.output.indexOf(titlesHeading));
  expect(section.split("\n").slice(0, lab.fixtures.length + 1)).toEqual([
    titlesHeading,
    "- " + id + ": " + "Exactly 500\\n- below: Not the below title\\rSecond\\r\\nThird",
    ...lab.fixtures.slice(1).map((fixture) => "- " + fixture.id + ": " + fixture.title),
  ]);

  const json = await report(lab.id, [lab], { format: "json", titles: true });
  expect(json.status).toBe(0);
  expect(JSON.parse(json.output).fixtureTitles[id]).toBe(title);

  const markdown = await report(lab.id, [lab], { format: "markdown", titles: true });
  expect(markdown.status).toBe(0);
  expect(markdown.output).toContain("- " + id + ": Exactly 500&#10;");
});

test("--list prints every catalog ID once, sorted, one per line", () => {
  const result = spawnSync(process.execPath, ["src/tooling/cli.ts", "--list"], { encoding: "utf8" });
  expect(result.status).toBe(0);
  expect(result.stderr).toBe("");
  expect(result.stdout).toBe(catalog.map((lab) => lab.id).sort().join("\n") + "\n");
});

test.each([[[]], [["--lsit"]], [["--list", "extra"]]])("the CLI prints usage for %j", (args) => {
  const result = spawnSync(process.execPath, ["src/tooling/cli.ts", ...args], { encoding: "utf8" });
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("Usage: npm run report");
});

test("the CLI marks a catalog that fails to load as invalid", () => {
  const root = mkdtempSync(join(tmpdir(), "breaklab-broken-catalog-"));
  try {
    for (const path of ["src", "labs", "package.json", "tsconfig.json"])
      cpSync(path, join(root, path), { recursive: true });
    symlinkSync(join(process.cwd(), "node_modules"), join(root, "node_modules"), "junction");
    writeFileSync(join(root, "labs", "coupon-boundary", "manifest.json"), "{");
    const result = spawnSync(process.execPath, ["src/tooling/cli.ts", "--list"], { cwd: root, encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toMatch(/^Invalid catalog: /);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function multiPathLab() {
  const lab = structuredClone(coupon);
  lab.candidates[0].source = lab.reference.replace(
    "code: action.value",
    'code: action.value === "INVALID" ? "" : action.value',
  );
  // Keep the original discount failure, a different code-only candidate
  // failure, and a passing control, all with audited full state snapshots.
  lab.fixtures = lab.fixtures.filter(({ id }) =>
    ["boundary", "invalid", "empty"].includes(id),
  );
  for (const fixture of lab.fixtures) {
    fixture.outcomes.lower =
      fixture.id === "invalid" ? { step: 4, path: "code", value: "" } : "pass";
  }
  return lab;
}

const failurePaths = [
  {
    path: "discount",
    failures: [{ fixtureId: "boundary", variant: "original", failStep: 3 }],
  },
  {
    path: "code",
    failures: [{ fixtureId: "invalid", variant: "lower", failStep: 4 }],
  },
];

test("grouped first failures include distinct audited paths and exclude passing controls", async () => {
  const lab = multiPathLab();
  const base = await report(lab.id, [lab], { format: "json" });
  const grouped = await report(lab.id, [lab], {
    format: "json",
    groupFailures: true,
  });
  expect(base.status).toBe(0);
  expect(grouped.status).toBe(0);
  expect(JSON.parse(base.output)).not.toHaveProperty("failurePaths");
  expect(JSON.parse(grouped.output)).toEqual({
    ...JSON.parse(base.output),
    failurePaths,
  });
});

test("failure path groups preserve fixture and variant order with multiple failures at one path", async () => {
  const result = await report(coupon.id, [coupon], {
    format: "json",
    groupFailures: true,
  });
  expect(result.status).toBe(0);
  expect(JSON.parse(result.output).failurePaths).toEqual([
    {
      path: "discount",
      failures: [
        { fixtureId: "boundary", variant: "original", failStep: 3 },
        { fixtureId: "below", variant: "lower", failStep: 2 },
        { fixtureId: "change", variant: "lower", failStep: 5 },
        { fixtureId: "recovery", variant: "original", failStep: 5 },
      ],
    },
  ]);
});

test("grouping respects the displayed fixture; a passing fixture shows no failures", async () => {
  const lab = multiPathLab();
  const result = await report(lab.id, [lab], {
    fixture: "invalid",
    format: "json",
    groupFailures: true,
  });
  expect(result.status).toBe(0);
  expect(JSON.parse(result.output).failurePaths).toEqual([failurePaths[1]]);
  const control = await report(lab.id, [lab], {
    fixture: "empty",
    groupFailures: true,
  });
  expect(control.status).toBe(0);
  expect(control.output).toContain(
    "Informational (declared first failure paths):\n- none",
  );
});

test("grouping never hides an audit failure beyond the selected fixture", async () => {
  const lab = multiPathLab();
  lab.candidates[0].source = lab.reference;
  const result = await report(lab.id, [lab], {
    fixture: "empty",
    format: "json",
    groupFailures: true,
  });
  expect(result.status).toBe(1);
  expect(result.output).toContain(
    "invalid/lower did not reproduce the declared failure",
  );
  expect(result.output).not.toContain("failurePaths");
});

test("grouped text and Markdown append only failure rows", async () => {
  const lab = multiPathLab();
  const normal = await report(lab.id, [lab]);
  const grouped = await report(lab.id, [lab], { groupFailures: true });
  expect(grouped.status).toBe(0);
  expect(grouped.output.startsWith(normal.output)).toBe(true);
  const section = grouped.output.split(
    "Informational (declared first failure paths):",
  )[1];
  expect(section).toMatch(/discount\s+\| boundary\s+\| original\s+\| 3/);
  expect(section).toMatch(/code\s+\| invalid\s+\| lower\s+\| 4/);
  expect(section).not.toContain("empty");
  const markdown = await report(lab.id, [lab], {
    format: "markdown",
    groupFailures: true,
  });
  expect(markdown.status).toBe(0);
  expect(markdown.output).toContain(
    "| Path | Fixture | Variant | First failing step |",
  );
  expect(markdown.output).toContain("| discount | boundary | original | 3 |");
  expect(markdown.output).toContain("| code | invalid | lower | 4 |");
});

test("CLI groups audited failures for catalog labs and external folders", () => {
  const args = ["src/tooling/cli.ts", "--group-failures", "--json"];
  const result = spawnSync(process.execPath, [...args, coupon.id], {
    encoding: "utf8",
  });
  expect(result.status).toBe(0);
  expect(result.stderr).toBe("");
  expect(JSON.parse(result.stdout).failurePaths[0].path).toBe("discount");
  const temp = mkdtempSync(join(tmpdir(), "breaklab-group-report-"));
  try {
    const folder = join(temp, coupon.id);
    cpSync(join("labs", coupon.id), folder, { recursive: true });
    const external = spawnSync(
      process.execPath,
      [...args, "--folder", folder],
      { encoding: "utf8" },
    );
    expect(external.status).toBe(0);
    expect(external.stderr).toBe("");
    expect(JSON.parse(external.stdout).failurePaths).toEqual(
      JSON.parse(result.stdout).failurePaths,
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}, 30_000);

test("failure groups compose with upstream pairs, titles and controls", async () => {
  const options = { format: "json", pairs: true, titles: true, controls: true } as const;
  const base = await report(coupon.id, [coupon], options);
  const combined = await report(coupon.id, [coupon], { ...options, groupFailures: true });
  expect(base.status).toBe(0);
  expect(combined.status).toBe(0);
  const data = JSON.parse(combined.output);
  expect(data).toEqual({ ...JSON.parse(base.output), failurePaths: data.failurePaths });
  expect(data.failurePaths).not.toHaveLength(0);
  expect(data).toHaveProperty("uncoveredPairs");
  expect(data).toHaveProperty("fixtureTitles");
  expect(data).toHaveProperty("unusedControls");
});
