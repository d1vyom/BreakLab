import { catalog, decodeCatalog, same, type Lab } from "../content";
import { audit } from "../grading";
import type { Action } from "../runner/engine";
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

// Character references are decoded after GFM splits table rows/cells. Unlike
// backslash-escaping pipes inside inline code, this also handles literal
// backslashes, newlines and markup without creating Markdown structure.
function escapeMarkdown(value: string) {
  return value.replace(/[\r\n\t\\|&<>`*_[\]~!@#+]/g, (character) =>
    `&#${character.charCodeAt(0)};`,
  );
}

// List content also needs to protect leading indentation and list markers.
function escapeMarkdownListItem(value: string) {
  return escapeMarkdown(value).replace(
    /^ *(?:-|\d{1,9}[.)])(?= )|^ +/,
    (prefix) => prefix.replace(/[ .)-]/g, (character) => `&#${character.charCodeAt(0)};`),
  );
}

export function markdownTable(header: string[], rows: string[][]) {
  const line = (cells: string[]) => `| ${cells.map(escapeMarkdown).join(" | ")} |`;
  return [line(header), line(header.map(() => "---")), ...rows.map(line)];
}

// Counts the edits between two IDs. Swapping two neighbours is one edit.
function distance(a: string, b: string) {
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    rows[i] = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + (same ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

/**
 * The one ID that `typed` was probably meant to be. Short IDs allow fewer
 * edits, because almost any short word is close to another one.
 */
export function suggestId(typed: string, ids: string[]): string | undefined {
  const allowed = Math.min(2, Math.floor(typed.length / 3));
  const ranked = ids
    .map((id) => ({ id, edits: distance(typed.toLowerCase(), id.toLowerCase()) }))
    .sort((a, b) => a.edits - b.edits);
  const [best, next] = ranked;
  if (!best || best.edits > allowed || best.edits === next?.edits) return;
  return best.id;
}

export type ReportFormat = "text" | "json" | "markdown";

export interface ReportOptions {
  format?: ReportFormat;
  details?: boolean;
  fixture?: string;
  controls?: boolean;
  pairs?: boolean;
  titles?: boolean;
  groupFailures?: boolean;
}

export interface FailurePathGroup {
  path: string;
  failures: { fixtureId: string; variant: string; failStep: number }[];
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
  identicalCandidatePatternGroups: string[][];
  /** Only with the controls option. */
  unusedControls?: string[];
  /** Only with the groupFailures option, after the full audit succeeds. */
  failurePaths?: FailurePathGroup[];
  /** Only with the pairs option. */
  uncoveredPairs?: ReturnType<typeof findUncoveredPairs>;
  /** Only with the titles option: fixture ID to its title, in report order. */
  fixtureTitles?: Record<string, string>;
}

// A declared search button gets a fresh request ID on each press.
function withoutId(action: Action): Action {
  if (action.type !== "search") return action;
  return { type: action.type, query: action.query };
}

function findUnusedControls(lab: Lab): string[] {
  const used = lab.fixtures.flatMap(({ actions }) => actions.map(withoutId));
  return lab.view.controls
    .filter(({ action }) => !used.some((a) => same(a, withoutId(action))))
    .map(({ label }) => label);
}

function findUncoveredPairs(lab: Lab) {
  const limit = 20;
  const controls = lab.view.controls;
  const declared = controls.map(({ action }) => withoutId(action));
  const seen = controls.map(() => new Set<number>());
  for (const { actions } of lab.fixtures) {
    let previous = -1;
    for (const action of actions) {
      const current = withoutId(action);
      const index = declared.findIndex((candidate) => same(candidate, current));
      if (previous >= 0 && index >= 0) seen[previous].add(index);
      // An undeclared event (e.g. Deliver) also breaks adjacency.
      previous = index;
    }
  }

  const pairs: [string, string][] = [];
  for (const [i, first] of controls.entries()) {
    for (const [j, second] of controls.entries()) {
      if (seen[i].has(j)) continue;
      if (pairs.length === limit) return { pairs, limit, truncated: true };
      pairs.push([first.label, second.label]);
    }
  }
  return { pairs, limit, truncated: false };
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
  const candidateGroups = new Map<string, string[]>();

  for (const patch of patches) {
    const pattern = lab.fixtures
      .map(({ outcomes }) => outcomes[patch] === "pass")
      .join(",");

    const group = candidateGroups.get(pattern) ?? [];
    group.push(patch);
    candidateGroups.set(pattern, group);
  }

  const identicalCandidatePatternGroups = [...candidateGroups.values()].filter(
    (ids) => ids.length > 1,
  );

  return {
    variants,
    fixtures:
      only === undefined ? fixtures : fixtures.filter(({ id }) => id === only),
    distinctions,
    identicalPatternGroups,
    identicalCandidatePatternGroups,
  };
}

// The audit guarantees each declaration names the first failing step and
// a differing field. Keep fixture and variant declaration order within groups.
function groupFailurePaths(lab: Lab, only?: string): FailurePathGroup[] {
  const groups = new Map<string, FailurePathGroup>();
  const variants = ["original", ...lab.candidates.map(({ id }) => id)];
  for (const fixture of lab.fixtures) {
    if (only !== undefined && fixture.id !== only) continue;
    for (const variant of variants) {
      const result = fixture.outcomes[variant];
      if (result === "pass") continue;
      const group = groups.get(result.path) ?? {
        path: result.path,
        failures: [],
      };
      group.failures.push({
        fixtureId: fixture.id,
        variant,
        failStep: result.step,
      });
      groups.set(result.path, group);
    }
  }
  return [...groups.values()];
}

function formatFailurePaths(groups: FailurePathGroup[], markdown: boolean) {
  const rows = groups.flatMap(({ path, failures }) =>
    failures.map(({ fixtureId, variant, failStep }) => [
      path,
      fixtureId,
      variant,
      String(failStep),
    ]),
  );
  return [
    "",
    "",
    "Informational (declared first failure paths):",
    ...(rows.length
      ? [
          "",
          ...(markdown ? markdownTable : table)(
            ["Path", "Fixture", "Variant", "First failing step"],
            rows,
          ),
        ]
      : ["- none"]),
  ].join("\n");
}

// Keep each title on one line in text output; JSON retains the original title.
function escapeTextTitle(title: string) {
  return title.replace(/[\r\n]/g, (character) =>
    character === "\r" ? "\\r" : "\\n",
  );
}

// Titles of the fixtures the report lists, keyed by their stable IDs.
function fixtureTitles(lab: Lab, only?: string): Record<string, string> {
  return Object.fromEntries(
    lab.fixtures
      .filter(({ id }) => only === undefined || id === only)
      .map(({ id, title }) => [id, title]),
  );
}

function formatJson(lab: Lab, only?: string): FixtureReportJson {
  const {
    variants,
    fixtures,
    distinctions,
    identicalPatternGroups,
    identicalCandidatePatternGroups,
  } = summarize(lab, only);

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
    identicalCandidatePatternGroups,
  };
}

function format(lab: Lab, only?: string, markdown = false) {
  const escape = markdown ? escapeMarkdown : (value: string) => value;
  const {
    variants,
    fixtures,
    distinctions,
    identicalPatternGroups,
    identicalCandidatePatternGroups,
  } = summarize(lab, only);
  const rows = fixtures.map(({ id, entries }) => [
    id,
    ...entries.map(({ result }) =>
      result === "pass" ? "pass" : `fail: ${result.step}`,
    ),
  ]);
  const list = new Intl.ListFormat("en-GB");
  const notes = identicalPatternGroups.map(
    (ids) =>
      `- ${list.format(ids.map(escape))} share the same pattern across all variants.`,
  );
  const candidateNotes = identicalCandidatePatternGroups.map(
    (ids) =>
      `- ${list.format(ids)} share the same candidate pass/fail pattern across all fixtures.`,
  );

  return [
    `Lab: ${escape(lab.id)}`,
    "",
    "Expected verdicts:",
    ...lab.candidates.map(
      ({ id, approve }) =>
        `- ${escape(id)}: ${approve ? "Approve" : "Request changes"}`,
    ),
    "",
    ...(markdown ? markdownTable : table)(["Fixture", ...variants], rows),
    "",
    "Distinguishing fixtures (vs. reference):",
    ...distinctions.map(
      ({ patch, ids }) => `- ${escape(patch)}: ${ids.map(escape).join(", ") || "none"}`,
    ),
    "",
    "Informational (identical fixture pass/fail patterns):",
    ...(notes.length ? notes : ["- none"]),
    "",
    "Informational (identical candidate pass/fail patterns):",
    ...(candidateNotes.length ? candidateNotes : ["- none"]),
  ].join("\n");
}

// Reads the validated catalog only; no lab code runs.
export function list(labs = catalog) {
  const ids = labs.map((lab) => lab.id).sort();
  return { status: 0, output: ids.join("\n") };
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
    const ids = lab.fixtures.map(({ id: fixture }) => fixture);
    const close = suggestId(only, ids);
    return {
      status: 1,
      output: `Unknown fixture "${only}". ${close ? `Did you mean "${close}"? ` : ""}Choose from ${ids.join(", ")}.`,
    };
  }
  try {
    // The audit proves every declared first mismatch and every reference pass,
    // for the whole lab even when the table shows one fixture.
    await audit(lab, { details: options.details });
    const uncovered = options.pairs ? findUncoveredPairs(lab) : undefined;
    const failurePaths = options.groupFailures
      ? groupFailurePaths(lab, only)
      : undefined;
    if (options.format === "json") {
      return {
        status: 0,
        output: JSON.stringify(
          {
            ...formatJson(lab, only),
            ...(uncovered ? { uncoveredPairs: uncovered } : {}),
            ...(options.controls ? { unusedControls: findUnusedControls(lab) } : {}),
            ...(options.titles ? { fixtureTitles: fixtureTitles(lab, only) } : {}),
            ...(failurePaths ? { failurePaths } : {}),
          },
          null,
          2,
        ),
      };
    }
    const markdown = options.format === "markdown";
    const unused = options.controls ? findUnusedControls(lab) : undefined;
    const unusedSection = unused
      ? [
          "",
          "",
          "Informational (controls that no fixture uses):",
          ...(unused.length
            ? unused.map((label) => `- ${markdown ? escapeMarkdownListItem(label) : label}`)
            : ["- none"]),
        ].join("\n")
      : "";
    const pairLines = uncovered?.pairs.map(([first, second]) => {
      const label = `${first} → ${second}`;
      return `- ${markdown ? escapeMarkdownListItem(label) : label}`;
    });
    const pairSection = uncovered && pairLines
      ? [
          "",
          ...(markdown ? [""] : []),
          `Uncovered adjacent control pairs (limit ${uncovered.limit}):`,
          ...(pairLines.length ? pairLines : ["- none"]),
          ...(uncovered.truncated ? ["More pairs omitted."] : []),
        ].join("\n")
      : "";
    const titles = options.titles ? fixtureTitles(lab, only) : undefined;
    const titlesSection = titles
      ? [
          "",
          "",
          "Fixture titles:",
          ...Object.entries(titles).map(
            ([id, title]) =>
              `- ${markdown ? escapeMarkdownListItem(id) : id}: ${markdown ? escapeMarkdownListItem(title) : escapeTextTitle(title)}`,
          ),
        ].join("\n")
      : "";
    const unreferenced = findUnreferencedJsFiles(lab, labsRoot);
    const diagnostic = unreferenced.length
      ? [
          "",
          ...(markdown ? [""] : []),
          "Unreferenced JavaScript files:",
          ...unreferenced.map((file) => `- ${markdown ? escapeMarkdownListItem(file) : file}`),
        ].join("\n")
      : "";
    const failureSection = failurePaths
      ? formatFailurePaths(failurePaths, markdown)
      : "";
    return {
      status: 0,
      output: `${format(lab, only, markdown)}${unusedSection}${pairSection}${titlesSection}${failureSection}${diagnostic}`,
    };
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
