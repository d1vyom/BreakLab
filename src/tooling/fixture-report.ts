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

function format(lab: Lab) {
  const patches = lab.candidates.map(({ id }) => id);
  const variants = ["original", "reference", ...patches];
  const groups = new Map<string, string[]>();
  const rows = lab.fixtures.map(({ id, outcomes }) => {
    const results = variants.map((variant) =>
      variant === "reference" ? "pass" : outcomes[variant],
    );
    const pattern = results.map((result) => result === "pass").join();
    const group = groups.get(pattern) ?? [];
    group.push(id);
    groups.set(pattern, group);
    const cells = results.map((result) =>
      result === "pass" ? "pass" : `fail: ${result.step}`,
    );
    return [id, ...cells];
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
    "Expected verdicts:",
    ...lab.candidates.map(
      ({ id, approve }) =>
        `- ${id}: ${approve ? "Approve" : "Request changes"}`,
    ),
    "",
    ...table(["Fixture", ...variants], rows),
    "",
    "Distinguishing fixtures (vs. reference):",
    ...distinctions,
    "",
    "Informational (identical pass/fail patterns):",
    ...(notes.length ? notes : ["- none"]),
  ].join("\n");
}

// Reads the validated catalog only; no lab code runs.
export function list(labs = catalog) {
  const ids = labs.map((lab) => lab.id).sort();
  return { status: 0, output: ids.join("\n") };
}

export async function report(id: string, labs = catalog) {
  const lab = labs.find((entry) => entry.id === id);
  if (!lab) {
    const ids = labs.map((entry) => entry.id).join(", ");
    return { status: 1, output: `Unknown lab "${id}". Choose from ${ids}.` };
  }
  try {
    // The audit proves every declared first mismatch and every reference pass.
    await audit(lab);
    return { status: 0, output: format(lab) };
  } catch (error) {
    return {
      status: 1,
      output: error instanceof Error ? error.message : String(error),
    };
  }
}
