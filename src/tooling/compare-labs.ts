import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { decodeCatalog, id as labId, same, type Lab } from "../content";

const usage =
  "Usage: npm run compare-labs -- <before-folder> <after-folder> [--sections] [--outcomes] [--json]";

type Area =
  "view" | "actions" | "fields" | "fixtures" | "patches" | "source" | "diagnosis";

export interface Change {
  area: Area;
  change: "added" | "removed" | "changed";
  item: string;
  /** What differs inside a changed item. */
  parts?: string[];
}

type Declared = "pass" | { failStep: number };

/** A declared outcome that is pass in one revision and a failure in the other. */
export interface OutcomeFlip {
  fixture: string;
  variant: string;
  /** For a patch, its verdict in the later revision. */
  role: "original" | "approved" | "rejected";
  before: Declared;
  after: Declared;
}

export interface LabComparison {
  labId: string;
  revision: { before: number; after: number };
  /** Saved answers, traces, tests, drafts or reviews can depend on these. */
  evidence: Change[];
  /** Wording, labels, credits and order. */
  presentation: string[];
  /** The number of changes in every evidence section. Only with --sections. */
  sections?: Record<Area, number>;
  /** Metadata from fixtures.json, no code was run. Only with --outcomes. */
  declaredOutcomeFlips?: OutcomeFlip[];
}

const areas: Record<Area, string> = {
  view: "View",
  actions: "Actions",
  fields: "Fields",
  fixtures: "Fixtures",
  patches: "Patches",
  source: "Source files",
  diagnosis: "Causes, reasons and target",
};

// Typed by every key of a lab, so a new key does not compile until someone
// decides where it belongs in this report.
const coverage: Record<keyof Lab, "identity" | "compared" | "presentation"> = {
  id: "identity",
  revision: "identity",
  title: "presentation",
  concept: "presentation",
  difficulty: "presentation",
  report: "presentation",
  author: "presentation",
  credits: "presentation",
  hints: "presentation",
  debrief: "presentation",
  causes: "compared",
  cause: "compared",
  reasons: "compared",
  target: "compared",
  example: "compared",
  original: "compared",
  reference: "compared",
  view: "compared",
  candidates: "compared",
  fixtures: "compared",
};

/** Pairs two lists by key and keeps the order of the lists. */
function pair<T>(before: T[], after: T[], key: (item: T) => string) {
  const old = new Map(before.map((item) => [key(item), item]));
  const next = new Map(after.map((item) => [key(item), item]));
  const kept = [...old.keys()].filter((name) => next.has(name));
  return {
    removed: before.filter((item) => !next.has(key(item))),
    added: after.filter((item) => !old.has(key(item))),
    kept: kept.map((name) => ({
      name,
      before: old.get(name)!,
      after: next.get(name)!,
    })),
    moved: !same(
      kept,
      [...next.keys()].filter((name) => old.has(name)),
    ),
  };
}

// An action has the same meaning whatever the order of its keys.
function actionKey(action: Lab["view"]["controls"][number]["action"]) {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(action).sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
  );
}

// A search lab without a list uses these, as in src/content/index.ts.
const queries = ({ view }: Lab) =>
  view.kind === "search" ? (view.queries ?? ["ca", "cat"]) : [];

function fixtureParts(
  before: Lab["fixtures"][number],
  after: Lab["fixtures"][number],
) {
  const parts: string[] = [];
  const event = (a: unknown[], b: unknown[]) =>
    Array.from({ length: Math.max(a.length, b.length) }).findIndex(
      (_, i) => !same(a[i], b[i]),
    ) + 1;
  if (!same(before.actions, after.actions))
    parts.push(`actions from event ${event(before.actions, after.actions)}`);
  if (!same(before.expected, after.expected))
    parts.push(
      `expected state from event ${event(before.expected, after.expected)}`,
    );
  // A patch that only one revision has is already listed under Patches.
  for (const variant of Object.keys(before.outcomes))
    if (
      Object.hasOwn(after.outcomes, variant) &&
      !same(before.outcomes[variant], after.outcomes[variant])
    )
      parts.push(`outcome for ${variant}`);
  return parts;
}

export function compareLabs(before: Lab, after: Lab): LabComparison {
  if (before.id !== after.id)
    throw new Error(
      `These are different labs: "${before.id}" and "${after.id}". Compare two revisions of one lab.`,
    );
  const evidence: Change[] = [];
  const presentation: string[] = [];
  const changed = (area: Area, item: string, parts?: string[]) =>
    evidence.push({ area, change: "changed", item, ...(parts && { parts }) });
  const listed = <T>(
    area: Area,
    { added, removed }: { added: T[]; removed: T[] },
    name: (item: T) => string,
  ) => {
    for (const item of removed)
      evidence.push({ area, change: "removed", item: name(item) });
    for (const item of added)
      evidence.push({ area, change: "added", item: name(item) });
  };

  for (const [key, kind] of Object.entries(coverage))
    if (
      kind === "presentation" &&
      !same(before[key as keyof Lab], after[key as keyof Lab])
    )
      presentation.push(key);

  if (before.view.kind !== after.view.kind) changed("view", "kind");
  if (!same(before.view.initial, after.view.initial))
    changed("view", "initial state");

  const controls = pair(before.view.controls, after.view.controls, (c) =>
    actionKey(c.action),
  );
  listed("actions", controls, (c) => `${c.label} ${actionKey(c.action)}`);
  for (const c of controls.kept)
    if (c.before.label !== c.after.label)
      presentation.push(`label of action ${c.name}`);
  if (controls.moved) presentation.push("order of actions");
  const words = pair(queries(before), queries(after), (word) => word);
  listed("actions", words, (word) => `query "${word}"`);

  const fields = pair(before.view.fields, after.view.fields, (f) => f.path);
  listed("fields", fields, (f) => f.path);
  for (const f of fields.kept) {
    if (f.before.format !== f.after.format)
      changed("fields", f.name, ["format"]);
    if (f.before.label !== f.after.label)
      presentation.push(`label of field ${f.name}`);
  }
  if (fields.moved) presentation.push("order of fields");

  const fixtures = pair(before.fixtures, after.fixtures, (f) => f.id);
  listed("fixtures", fixtures, (f) => f.id);
  for (const f of fixtures.kept) {
    const parts = fixtureParts(f.before, f.after);
    if (parts.length) changed("fixtures", f.name, parts);
    if (f.before.title !== f.after.title)
      presentation.push(`title of fixture ${f.name}`);
  }
  if (fixtures.moved) presentation.push("order of fixtures");
  if (before.example !== after.example) changed("fixtures", "example");

  const patches = pair(before.candidates, after.candidates, (c) => c.id);
  listed("patches", patches, (c) => c.id);
  for (const key of ["original", "reference"] as const)
    if (before[key] !== after[key]) changed("source", `${key}.js`);
  for (const c of patches.kept) {
    const parts = [
      ...(c.before.approve !== c.after.approve ? ["verdict"] : []),
      ...(c.before.reason !== c.after.reason ? ["reason"] : []),
    ];
    if (parts.length) changed("patches", c.name, parts);
    if (c.before.source !== c.after.source) changed("source", `${c.name}.js`);
    for (const key of ["title", "pitfall"] as const)
      if (c.before[key] !== c.after[key])
        presentation.push(`${key} of patch ${c.name}`);
  }
  if (patches.moved) presentation.push("order of patches");

  if (before.cause !== after.cause) changed("diagnosis", "correct cause");
  for (const [key, name] of [
    ["causes", "cause"],
    ["reasons", "reason"],
  ] as const) {
    const choices = pair(before[key], after[key], (choice) => choice.id);
    listed("diagnosis", choices, (choice) => `${name} ${choice.id}`);
    for (const c of choices.kept)
      if (c.before.label !== c.after.label)
        presentation.push(`label of ${name} ${c.name}`);
    if (choices.moved) presentation.push(`order of ${key}`);
  }
  if (before.target.action !== after.target.action)
    changed("diagnosis", "target action");
  const targets = pair(before.target.fields, after.target.fields, (f) => f);
  listed("diagnosis", targets, (path) => `target field ${path}`);
  if (targets.moved) presentation.push("order of target fields");

  const order = Object.keys(areas);
  return {
    labId: before.id,
    revision: { before: before.revision, after: after.revision },
    evidence: evidence.sort(
      (a, b) => order.indexOf(a.area) - order.indexOf(b.area),
    ),
    presentation,
  };
}

/** Counts the changes of every section, so that unchanged ones are named too. */
export function countSections(evidence: Change[]) {
  return Object.fromEntries(
    Object.keys(areas).map((area) => [
      area,
      evidence.filter((change) => change.area === area).length,
    ]),
  ) as Record<Area, number>;
}

/**
 * Lists the declared outcomes that changed from pass to fail or the reverse.
 * A fixture or patch that only one revision has is already listed as evidence.
 */
export function flippedOutcomes(before: Lab, after: Lab): OutcomeFlip[] {
  const declared = (
    outcome: Lab["fixtures"][number]["outcomes"][string],
  ): Declared => (outcome === "pass" ? "pass" : { failStep: outcome.step });
  const variants = [
    { id: "original", role: "original" as const },
    ...after.candidates.map(({ id, approve }) => ({
      id,
      role: approve ? ("approved" as const) : ("rejected" as const),
    })),
  ];
  return pair(before.fixtures, after.fixtures, (f) => f.id).kept.flatMap(
    (fixture) =>
      variants.flatMap(({ id, role }) => {
        if (!Object.hasOwn(fixture.before.outcomes, id)) return [];
        const old = fixture.before.outcomes[id];
        const next = fixture.after.outcomes[id];
        if ((old === "pass") === (next === "pass")) return [];
        return {
          fixture: fixture.name,
          variant: id,
          role,
          before: declared(old),
          after: declared(next),
        };
      }),
  );
}

function formatFlips(flips: OutcomeFlip[]) {
  const text = (outcome: Declared) =>
    outcome === "pass" ? "pass" : `fail at event ${outcome.failStep}`;
  return [
    "Declared outcomes that changed between pass and fail",
    "This is metadata from fixtures.json. No code was run, so use npm run report for the audit.",
    ...(flips.length
      ? flips.map(
          ({ fixture, variant, role, before, after }) =>
            `- ${fixture}, ${role === "original" ? role : `${role} patch ${variant}`}: ${text(before)} -> ${text(after)}`,
        )
      : ["- none"]),
    "",
  ];
}

function format({
  labId,
  revision,
  evidence,
  presentation,
  sections,
  declaredOutcomeFlips,
}: LabComparison) {
  const groups = Object.entries(areas).flatMap(([area, title]) => {
    const changes = evidence.filter((change) => change.area === area);
    return changes.length
      ? [
          `${title}:`,
          ...changes.map(
            ({ change, item, parts }) =>
              `- ${change}: ${item}${parts ? ` (${parts.join(", ")})` : ""}`,
          ),
        ]
      : [];
  });
  return [
    `Lab: ${labId}`,
    `Revision: ${revision.before} -> ${revision.after}`,
    "",
    "Changes that can affect saved evidence",
    ...(groups.length ? groups : ["- none"]),
    ...(sections
      ? [
          "",
          "Evidence sections compared",
          ...Object.entries(sections).map(
            ([area, count]) =>
              `- ${areas[area as Area]}: ${count ? `${count} ${count === 1 ? "change" : "changes"}` : "unchanged"}`,
          ),
        ]
      : []),
    "",
    ...(declaredOutcomeFlips ? formatFlips(declaredOutcomeFlips) : []),
    "Wording, labels, credits and order",
    ...(presentation.length
      ? presentation.map((item) => `- changed: ${item}`)
      : ["- none"]),
    "",
    "This report does not decide the revision. That is up to the author.",
  ].join("\n");
}

function load(name: "before" | "after", folder: string): Lab {
  const path = resolve(folder);
  try {
    if (!statSync(path).isDirectory()) throw new Error("This is not a folder.");
    const files: Record<string, string> = {};
    for (const entry of readdirSync(path, { withFileTypes: true }))
      if (entry.isFile() && [".json", ".js"].includes(extname(entry.name)))
        // Git can check out the same file with other line endings on Windows.
        files[entry.name] = readFileSync(join(path, entry.name), "utf8").replace(
          /\r\n/g,
          "\n",
        );
    // The catalog wants a folder named after the lab. Two revisions side by
    // side cannot both have that name, so take it from the manifest instead.
    let owner = basename(path);
    try {
      const parsed = labId.safeParse(JSON.parse(files["manifest.json"]).id);
      if (parsed.success) owner = parsed.data;
    } catch {
      // decodeCatalog explains a missing or invalid manifest.
    }
    const [lab] = decodeCatalog(
      Object.fromEntries(
        Object.entries(files).map(([file, text]) => [
          `labs/${owner}/${file}`,
          text,
        ]),
      ),
    );
    if (!lab) throw new Error("There are no lab files here.");
    return lab;
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
    throw new Error(
      `Cannot read the "${name}" folder ${folder}\n${missing ? "Folder not found." : (error as Error).message}`,
      { cause: error },
    );
  }
}

/** Reads two lab folders and returns the report. It never writes a file. */
export function compareFolders(args: string[]): string {
  let folders: string[];
  let json: boolean | undefined;
  let sections: boolean | undefined;
  let outcomes: boolean | undefined;
  try {
    const { positionals, values } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        json: { type: "boolean" },
        sections: { type: "boolean" },
        outcomes: { type: "boolean" },
      },
    });
    folders = positionals;
    ({ json, sections, outcomes } = values);
  } catch (error) {
    throw new Error(`${(error as Error).message}\n${usage}`, { cause: error });
  }
  if (folders.length !== 2) throw new Error(usage);
  const before = load("before", folders[0]);
  const after = load("after", folders[1]);
  const comparison = compareLabs(before, after);
  if (sections) comparison.sections = countSections(comparison.evidence);
  if (outcomes) comparison.declaredOutcomeFlips = flippedOutcomes(before, after);
  return json ? JSON.stringify(comparison, null, 2) : format(comparison);
}
