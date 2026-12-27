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

function variants(lab: Lab) {
  return ["original", "reference", ...lab.candidates.map(({ id }) => id)];
}

function results(names: string[], fixture: Lab["fixtures"][number]) {
  return names.map((variant) =>
    variant === "reference" ? "pass" : fixture.outcomes[variant],
  );
}

function format(lab: Lab) {
  const names = variants(lab);
  const patches = lab.candidates.map(({ id }) => id);
  const groups = new Map<string, string[]>();
  const rows = lab.fixtures.map((fixture) => {
    const outcomes = results(names, fixture);
    const pattern = outcomes.map((result) => result === "pass").join();
    const group = groups.get(pattern) ?? [];
    group.push(fixture.id);
    groups.set(pattern, group);
    const cells = outcomes.map((result) =>
      result === "pass" ? "pass" : `fail: ${result.step}`,
    );
    return [fixture.id, ...cells];
  });

  const distinctions = patches.map((patch) => {
    const ids = lab.fixtures
      .filter((fixture) => fixture.outcomes[patch] !== "pass")
      .map(({ id }) => id);
    return `- ${patch}: ${ids.join(", ") || "none"}`;
  });
  const list = new Intl.ListFormat("en-GB");
  const notes = [...groups.values()]
    .filter((ids) => ids.length > 1)
    .map(
      (ids) =>
        `- ${list.format(ids)} share the same pattern across all variants.`,
    );

  return [
    `Lab: ${lab.id}`,
    "",
    ...table(["Fixture", ...names], rows),
    "",
    "Distinguishing fixtures (vs. reference):",
    ...distinctions,
    "",
    "Informational (identical pass/fail patterns):",
    ...(notes.length ? notes : ["- none"]),
  ].join("\n");
}

function formatJson(lab: Lab) {
  const names = variants(lab);
  return {
    lab: lab.id,
    variants: names,
    fixtures: lab.fixtures.map((fixture) => ({
      id: fixture.id,
      results: Object.fromEntries(
        results(names, fixture).map((result, i) => [
          names[i],
          result === "pass" ? "pass" : { step: result.step },
        ]),
      ),
    })),
  };
}

export async function report(id: string, labs = catalog, json = false) {
  const lab = labs.find((entry) => entry.id === id);
  if (!lab) {
    const ids = labs.map((entry) => entry.id).join(", ");
    return { status: 1, output: `Unknown lab "${id}". Choose from ${ids}.` };
  }
  try {
    // The audit proves every declared first mismatch and every reference pass.
    await audit(lab);
    return {
      status: 0,
      output: json ? JSON.stringify(formatJson(lab), null, 2) : format(lab),
    };
  } catch (error) {
    return {
      status: 1,
      output: error instanceof Error ? error.message : String(error),
    };
  }
}
