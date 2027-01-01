import { catalog, decodeCatalog, type Lab } from "../content";
import { audit } from "../grading";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";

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
  fixture?: string;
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

export interface AggregateLabSummary {
  labId: string;
  status: "pass" | "fail";
  fixtures: number;
  candidates: number;
  variants: number;
  unreferencedFiles: number;
  error?: string;
}

export interface CatalogReportJson {
  overall: "pass" | "fail";
  summary: {
    totalLabs: number;
    passedLabs: number;
    failedLabs: number;
    totalFixtures: number;
    totalCandidates: number;
    totalUnreferencedFiles: number;
  };
  labs: AggregateLabSummary[];
}

function findUnreferencedJsFiles(lab: Lab, labsRoot = "labs"): string[] {
  const labDir = join(labsRoot, lab.id);
  if (!existsSync(labDir)) return [];

  const referenced = new Set<string>([
    "original.js",
    "reference.js",
    ...lab.candidates.map(({ id }) => `${id}.js`),
  ]);

  return readdirSync(labDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".js"))
    .map((entry) => entry.name)
    .filter((name) => !referenced.has(name))
    .sort();
}

function summarize(lab: Lab, only?: string) {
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
    (ids) => ids.length > 1 && (only === undefined || ids.includes(only)),
  );

  return {
    variants,
    fixtures: only === undefined
      ? fixtures
      : fixtures.filter(({ id }) => id === only),
    distinctions,
    identicalPatternGroups,
  };
}

function formatJson(lab: Lab, only?: string): FixtureReportJson {
  const { variants, fixtures, distinctions, identicalPatternGroups } =
    summarize(lab, only);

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

function format(lab: Lab, only?: string) {
  const { variants, fixtures, distinctions, identicalPatternGroups } =
    summarize(lab, only);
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
  labsRoot = "labs",

) {
  const lab = labs.find((entry) => entry.id === id);
  if (!lab) {
    const ids = labs.map((entry) => entry.id).join(", ");
    return { status: 1, output: `Unknown lab "${id}". Choose from ${ids}.` };
  }
  // A filter that names no fixture is a typo, not an empty table.
  const only = options.fixture;
  if (only !== undefined && !lab.fixtures.some(({ id: fixture }) => fixture === only)) {
    const ids = lab.fixtures.map(({ id: fixture }) => fixture).join(", ");
    return {
      status: 1,
      output: `Unknown fixture "${only}". Choose from ${ids}.`,
    };
  }
  try {
    // The audit proves every declared first mismatch and every reference pass,
    // for the whole lab even when the table shows one fixture.
    await audit(lab);
    if (options.format === "json") {
      return {
        status: 0,
        output: JSON.stringify(formatJson(lab, only), null, 2),
      };
    }
    const unreferenced = findUnreferencedJsFiles(lab, labsRoot);
    const diagnostic = unreferenced.length
      ? [
          "",
          "Unreferenced JavaScript files:",
          ...unreferenced.map((file) => `- ${file}`),
        ].join("\n")
      : "";
    return { status: 0, output: `${format(lab, only)}${diagnostic}` };
  } catch (error) {
    return {
      status: 1,
      output: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function reportFolder(
  folderPath: string,
  options: ReportOptions = {},
) {
  const abs = resolve(folderPath);
  let stats;
  try {
    stats = statSync(abs);
  } catch {
    return { status: 1, output: `Folder not found: "${folderPath}".` };
  }
  if (!stats.isDirectory()) {
    return { status: 1, output: `Not a directory: "${folderPath}".` };
  }
  const folderName = basename(abs);
  const files: Record<string, string> = {};
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const ext = extname(entry.name);
    if (ext !== ".json" && ext !== ".js") continue;
    files[`../../labs/${folderName}/${entry.name}`] = readFileSync(
      join(abs, entry.name),
      "utf8",
    );
  }
  if (!Object.keys(files).length) {
    return {
      status: 1,
      output: `No .json or .js lab files found in "${folderPath}".`,
    };
  }
  try {
    const labs = decodeCatalog(files);
    return await report(labs[0].id, labs, options, dirname(abs));
  } catch (error) {
    return {
      status: 1,
      output: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function reportAll(
  labs = catalog,
  options: Pick<ReportOptions, "format"> = {},
  labsRoot = "labs",
) {
  if (!labs.length) {
    return { status: 1, output: "No labs found in catalog." };
  }

  const summaries: AggregateLabSummary[] = [];
  for (const lab of labs) {
    const unreferencedFiles = findUnreferencedJsFiles(lab, labsRoot).length;
    try {
      await audit(lab);
      summaries.push({
        labId: lab.id,
        status: "pass",
        fixtures: lab.fixtures.length,
        candidates: lab.candidates.length,
        variants: 2 + lab.candidates.length,
        unreferencedFiles,
      });
    } catch (error) {
      summaries.push({
        labId: lab.id,
        status: "fail",
        fixtures: lab.fixtures.length,
        candidates: lab.candidates.length,
        variants: 2 + lab.candidates.length,
        unreferencedFiles,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const passedLabs = summaries.filter((entry) => entry.status === "pass").length;
  const failedLabs = summaries.length - passedLabs;
  const totalFixtures = summaries.reduce((sum, entry) => sum + entry.fixtures, 0);
  const totalCandidates = summaries.reduce((sum, entry) => sum + entry.candidates, 0);
  const totalUnreferencedFiles = summaries.reduce(
    (sum, entry) => sum + entry.unreferencedFiles,
    0,
  );
  const overall = failedLabs === 0 ? "pass" : "fail";
  const status = failedLabs === 0 ? 0 : 1;

  if (options.format === "json") {
    const json: CatalogReportJson = {
      overall,
      summary: {
        totalLabs: summaries.length,
        passedLabs,
        failedLabs,
        totalFixtures,
        totalCandidates,
        totalUnreferencedFiles,
      },
      labs: summaries,
    };
    return { status, output: JSON.stringify(json, null, 2) };
  }

  const rows = summaries.map((entry) => [
    entry.labId,
    entry.status,
    String(entry.fixtures),
    String(entry.candidates),
    String(entry.unreferencedFiles),
    entry.error ?? "ok",
  ]);
  const output = [
    `Catalog audit: ${summaries.length} labs (${passedLabs} passed, ${failedLabs} failed)`,
    "",
    ...table(["Lab", "Status", "Fixtures", "Patches", "Unreferenced", "Notes"], rows),
    "",
    `Overall: ${overall.toUpperCase()} (${passedLabs}/${summaries.length} labs, ${totalFixtures} fixtures, ${totalCandidates} patches)`,
  ].join("\n");
  return { status, output };
}
