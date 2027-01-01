import { catalog, type Lab } from "../content";
import { audit } from "../grading";

function table(header: string[], rows: string[][]) {
  const widths = header.map((label, i) =>
    Math.max(label.length, ...rows.map((row) => row[i].length)),
  );
  const line = (row: string[]) =>
    row
      .map((cell, i) => cell.padEnd(widths[i]))
      .join(" | ")
      .trimEnd();
  return [
    line(header),
    widths.map((width) => "-".repeat(width)).join("-|-"),
    ...rows.map(line),
  ];
}

type ReportFormat = "text" | "json";

export interface ReportOptions {
  format?: ReportFormat;
  details?: boolean;
}

export interface FixtureReportJson {
  labId: string;
  variants: string[];
  expectedVerdicts: Record<string, "approve" | "request-changes">;
  fixtures: {
    id: string;
    results: Record<string, "pass" | { failStep: number }>;
  }[];
  distinguishingFixtures: Record<string, string[]>;
  identicalPatternGroups: string[][];
}

function summarize(lab: Lab) {
  const patches = lab.candidates.map(({ id }) => id);
  const variants = ["original", "reference", ...patches];
  const groups = new Map<string, string[]>();
  const fixtures = lab.fixtures.map(({ id, outcomes }) => {
    const entries = variants.map((variant) => {
      const result = variant === "reference" ? "pass" : outcomes[variant];
      return { variant, result };
    });
    const pattern = entries.map(({ result }) => result === "pass").join();
    const group = groups.get(pattern) ?? [];
    group.push(id);
    groups.set(pattern, group);
    return { id, entries };
  });

  const distinctions = patches.map((patch) => ({
    patch,
    ids: lab.fixtures
      .filter((fixture) => fixture.outcomes[patch] !== "pass")
      .map(({ id }) => id),
  }));
  const identicalPatternGroups = [...groups.values()].filter(
    (ids) => ids.length > 1,
  );

  return { variants, fixtures, distinctions, identicalPatternGroups };
}

function formatJson(lab: Lab): FixtureReportJson {
  const { variants, fixtures, distinctions, identicalPatternGroups } =
    summarize(lab);

  return {
    labId: lab.id,
    variants,
    expectedVerdicts: Object.fromEntries(
      lab.candidates.map(({ id, approve }) => [
        id,
        approve ? "approve" : "request-changes",
      ]),
    ),
    fixtures: fixtures.map(({ id, entries }) => ({
      id,
      results: Object.fromEntries(
        entries.map(({ variant, result }) => [
          variant,
          result === "pass" ? "pass" : { failStep: result.step },
        ]),
      ),
    })),
    distinguishingFixtures: Object.fromEntries(
      distinctions.map(({ patch, ids }) => [patch, ids]),
    ),
    identicalPatternGroups,
  };
}

function format(lab: Lab) {
  const { variants, fixtures, distinctions, identicalPatternGroups } =
    summarize(lab);
  const rows = fixtures.map(({ id, entries }) => [
    id,
    ...entries.map(({ result }) =>
      result === "pass" ? "pass" : `fail: ${result.step}`,
    ),
  ]);
  const list = new Intl.ListFormat("en-GB");
  const notes = identicalPatternGroups.map(
    (ids) =>
      `- ${list.format(ids)} share the same pattern across all variants.`,
  );

  return [
    `Lab: ${lab.id}`,
    "",
    "Expected verdicts:",
    ...lab.candidates.map(
      ({ id, approve }) =>
        `- ${id}: ${approve ? "Approve" : "Request changes"}`,
    ),
    "",
    ...table(["Fixture", ...variants], rows),
    "",
    "Distinguishing fixtures (vs. reference):",
    ...distinctions.map(
      ({ patch, ids }) => `- ${patch}: ${ids.join(", ") || "none"}`,
    ),
    "",
    "Informational (identical pass/fail patterns):",
    ...(notes.length ? notes : ["- none"]),
  ].join("\n");
}

export async function report(
  id: string,
  labs = catalog,
  options: ReportOptions = {},
) {
  const lab = labs.find((entry) => entry.id === id);
  if (!lab) {
    const ids = labs.map((entry) => entry.id).join(", ");
    return { status: 1, output: `Unknown lab "${id}". Choose from ${ids}.` };
  }
  try {
    // The audit proves every declared first mismatch and every reference pass.
    await audit(lab, { details: options.details });
    if (options.format === "json") {
      return { status: 0, output: JSON.stringify(formatJson(lab), null, 2) };
    }
    return { status: 0, output: format(lab) };
  } catch (error) {
    return {
      status: 1,
      output: error instanceof Error ? error.message : String(error),
    };
  }
}
