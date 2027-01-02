import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  actionLabel,
  catalog,
  controls,
  observe,
  same,
  validateActions,
  validateState,
  type Lab,
} from "../content";
import { MAX_IMPORT_BYTES, parseImportedCase } from "../grading/exportCase";
import { firstDiff, formatAtPath } from "../grading/roles";
import {
  EngineError,
  execute,
  type Action,
  type State,
} from "../runner/engine";

const limits = {
  steps: { initial: 4, max: 8 },
  traces: { initial: 200, max: 2000 },
};
const MAX_SHOWN = 5;
const MAX_VALUE_LENGTH = 120;

const kinds = ["hidden", "visible", "failure"] as const;
type Kind = (typeof kinds)[number];

const usage = `Usage: npm run find-divergence -- <lab-id> [--patch <id> | --variant <id>] [--kind <kind>]... [--prefix <file>] [--steps <n>] [--traces <n>] [--json | --export-trace <n>]
  --patch   search only this approved patch (default: every approved patch)
  --variant search only the original or this rejected patch
  --kind    show only findings of this kind: ${kinds.join(", ")} (default: every kind)
  --prefix  local JSON action prefix (counts toward steps and traces)
  --steps   longest trace to try, 1 to ${limits.steps.max} (default ${limits.steps.initial})
  --traces  most traces to try for each patch, 1 to ${limits.traces.max} (default ${limits.traces.initial})
  --export-trace  export the nth divergence (1-based) of --patch or --variant as Tester import JSON`;

export interface Divergence {
  /**
   * hidden: the visible fields agree, but the full states do not.
   * visible: a visible field differs.
   * failure: the patch throws or returns a state that the lab does not allow.
   */
  kind: Kind;
  actions: Action[];
  steps: string[];
  /** The first differing field and both values, except for a failure. */
  path?: string;
  reference?: string;
  patch?: string;
  message?: string;
}

export interface PatchDivergences {
  id: string;
  traces: number;
  /** False when the trace budget ended before every trace was covered. */
  complete: boolean;
  divergences: Divergence[];
  /** Findings that --kind does not show. Only with that option. */
  leftOut?: Partial<Record<Kind, number>>;
}

export interface DivergenceReport {
  labId: string;
  /** Each patch has this whole budget to itself. */
  limits: { steps: number; traces: number };
  /** The patch that was asked for. Missing when every approved patch was searched. */
  only?: string;
  /** The original or the rejected patch that --variant asked for. */
  variant?: string;
  /** The kinds that --kind asked for. Missing when every kind is shown. */
  kinds?: Kind[];
  /** The requested legal prefix, when supplied. */
  prefix?: Action[];
  patches: PatchDivergences[];
}

// One step at a time. The engine already gives every step a fresh context and
// only the JSON state, so the states match a run of the whole trace. Only the
// engine's size and time limits then count for each step instead of the trace.
async function next(lab: Lab, source: string, state: State, action: Action) {
  const [row] = await execute(source, state, [action]);
  validateState(lab, row);
  return row;
}

function reason(error: unknown) {
  // A missing interpreter says nothing about the patch.
  if (error instanceof EngineError && error.kind === "load") throw error;
  return error instanceof EngineError
    ? error.message
    : "The state does not match the rules of this lab.";
}

type Implementation = Pick<Lab["candidates"][number], "id" | "source">;

async function search(
  lab: Lab,
  patch: Implementation,
  budget: DivergenceReport["limits"],
  prefix: Action[] = [],
): Promise<PatchDivergences> {
  const divergences: Divergence[] = [];
  // The same states with the same next actions lead to the same results.
  const key = (actions: Action[], reference: State, actual: State) =>
    JSON.stringify([
      reference,
      actual,
      // Repeated states within the forced prefix must not prune its next step.
      Math.min(actions.length, prefix.length),
      controls(lab, actions).map((control) => control.action),
    ]);
  const queue = [
    {
      actions: [] as Action[],
      reference: lab.view.initial,
      patch: lab.view.initial,
    },
  ];
  const seen = new Set([key([], lab.view.initial, lab.view.initial)]);
  let traces = 0;
  // Breadth first, in the order of the controls: short traces come first and
  // the order never changes.
  for (const node of queue) {
    if (node.actions.length >= budget.steps) continue;
    const choices =
      node.actions.length < prefix.length
        ? [{ action: prefix[node.actions.length] }]
        : controls(lab, node.actions);
    for (const { action } of choices) {
      if (traces >= budget.traces)
        return { id: patch.id, traces, complete: false, divergences };
      traces++;
      const actions = [...node.actions, action];
      const found = (rest: Omit<Divergence, "actions" | "steps">) =>
        divergences.push({
          ...rest,
          actions,
          steps: actions.map((_, i) => actionLabel(lab, actions, i)),
        });

      let reference: State;
      try {
        reference = await next(lab, lab.reference, node.reference, action);
      } catch (error) {
        const steps = actions.map((_, i) => actionLabel(lab, actions, i));
        throw new Error(
          `The reference of ${lab.id} fails after ${steps.join(" > ")}: ${reason(error)}`,
          { cause: error },
        );
      }
      let actual: State;
      try {
        actual = await next(lab, patch.source, node.patch, action);
      } catch (error) {
        found({ kind: "failure", message: reason(error) });
        continue;
      }
      if (!same(actual, reference)) {
        const path = firstDiff(actual, reference)!;
        found({
          kind: same(observe(lab, actual), observe(lab, reference))
            ? "hidden"
            : "visible",
          path,
          reference: formatAtPath(reference, path),
          patch: formatAtPath(actual, path),
        });
        // Longer traces would only repeat this first difference.
        continue;
      }
      const reached = key(actions, reference, actual);
      if (seen.has(reached)) continue;
      seen.add(reached);
      queue.push({ actions, reference, patch: actual });
    }
  }
  return { id: patch.id, traces, complete: true, divergences };
}

function select(lab: Lab, only: string | undefined) {
  const approved = lab.candidates.filter((patch) => patch.approve);
  if (only === undefined) return approved;
  const patch = lab.candidates.find(({ id }) => id === only);
  if (patch?.approve) return [patch];
  throw new Error(
    (patch
      ? `Patch "${only}" of ${lab.id} is rejected, and only approved patches are compared. `
      : `Unknown patch "${only}" in ${lab.id}. `) +
      (approved.length
        ? `Choose from ${approved.map(({ id }) => id).join(", ")}.`
        : "This lab has no approved patch."),
  );
}

// These are meant to fail, so they are only searched when someone names one.
function selectVariant(lab: Lab, id: string): Implementation {
  if (id === "original") return { id, source: lab.original };
  const patch = lab.candidates.find((candidate) => candidate.id === id);
  if (patch && !patch.approve) return patch;
  const choices = [
    "original",
    ...lab.candidates.filter(({ approve }) => !approve).map((c) => c.id),
  ];
  throw new Error(
    (patch
      ? `Patch "${id}" of ${lab.id} is approved. Use --patch ${id} instead. `
      : `Unknown variant "${id}" in ${lab.id}. `) +
      `For --variant choose from ${choices.join(", ")}.`,
  );
}

/**
 * Runs every approved patch, or `only` the one named, beside the reference on
 * short legal traces. With `variant` it runs the original or one rejected patch
 * instead. It reads the lab only: fixtures, outcomes and verdicts
 * stay as they are.
 */
export async function findDivergences(
  lab: Lab,
  budget: DivergenceReport["limits"] = {
    steps: limits.steps.initial,
    traces: limits.traces.initial,
  },
  only?: string,
  prefix?: Action[],
  variant?: string,
): Promise<DivergenceReport> {
  if (prefix !== undefined) {
    if (!Array.isArray(prefix) || prefix.length === 0)
      throw new Error("--prefix needs at least one action.");
    if (prefix.length > budget.steps || prefix.length > budget.traces)
      throw new Error("--prefix must fit within both --steps and --traces.");
    validateActions(lab, prefix);
  }
  const patches: PatchDivergences[] = [];
  const selected: Implementation[] =
    variant === undefined ? select(lab, only) : [selectVariant(lab, variant)];
  for (const patch of selected)
    patches.push(await search(lab, patch, budget, prefix));
  return {
    labId: lab.id,
    limits: budget,
    ...(only !== undefined && { only }),
    ...(variant !== undefined && { variant }),
    ...(prefix !== undefined && { prefix }),
    patches,
  };
}

/**
 * Keeps only the findings of some kinds. It filters a finished report, so the
 * search, its budget and the number of traces stay the same.
 */
export function showKinds(
  report: DivergenceReport,
  shown: Kind[],
): DivergenceReport {
  return {
    ...report,
    kinds: kinds.filter((kind) => shown.includes(kind)),
    patches: report.patches.map((patch) => {
      const leftOut: PatchDivergences["leftOut"] = {};
      for (const { kind } of patch.divergences)
        if (!shown.includes(kind)) leftOut[kind] = (leftOut[kind] ?? 0) + 1;
      return {
        ...patch,
        divergences: patch.divergences.filter(({ kind }) =>
          shown.includes(kind),
        ),
        leftOut,
      };
    }),
  };
}

const short = (text: string) =>
  text.length <= MAX_VALUE_LENGTH
    ? text
    : text.slice(0, MAX_VALUE_LENGTH - 1) + "…";

function format({
  labId,
  limits: budget,
  only,
  variant,
  kinds: shown,
  prefix,
  patches,
}: DivergenceReport) {
  const lines = [`Lab: ${labId}`];
  if (only !== undefined || variant !== undefined)
    lines.push(
      variant === undefined ? `Only patch: ${only}` : `Only variant: ${variant}`,
      `Budget: up to ${budget.steps} steps and ${budget.traces} traces`,
    );
  if (prefix) lines.push(`Action prefix: ${JSON.stringify(prefix)}`);
  if (shown) lines.push(`Only findings of kind: ${shown.join(", ")}`);
  if (!patches.length)
    lines.push("", "This lab has no approved patch to compare.");
  for (const { id, traces, complete, divergences, leftOut } of patches) {
    lines.push("", `${id}: ${traces} traces of up to ${budget.steps} steps`);
    const others = kinds.filter((kind) => leftOut?.[kind]);
    if (!divergences.length)
      lines.push(
        others.length
          ? "- No finding of this kind in these traces."
          : "- No difference from the reference in these traces.",
      );
    for (const d of divergences.slice(0, MAX_SHOWN))
      lines.push(
        `- ${d.kind}: ${d.steps.join(" > ")}`,
        d.kind === "failure"
          ? `  ${d.message}`
          : `  ${d.path}: reference ${short(d.reference!)}, patch ${short(d.patch!)}`,
      );
    if (divergences.length > MAX_SHOWN)
      lines.push(
        `- ${divergences.length - MAX_SHOWN} more. Use --json to see all.`,
      );
    if (others.length)
      lines.push(
        `- Not shown: ${others.map((kind) => `${leftOut![kind]} ${kind}`).join(", ")}.`,
      );
    if (!complete)
      lines.push(
        `- Stopped at ${budget.traces} traces, so longer traces were not all tried.`,
      );
  }
  return lines.join("\n");
}

function whole(name: keyof typeof limits, value: string | undefined) {
  const { initial, max } = limits[name];
  if (value === undefined) return initial;
  const number = /^\d+$/.test(value) ? Number(value) : 0;
  if (number < 1 || number > max)
    throw new Error(`--${name} needs a whole number from 1 to ${max}.`);
  return number;
}

function toKind(value: string): Kind {
  const kind = kinds.find((name) => name === value);
  if (!kind) throw new Error(`--kind needs ${kinds.join(", ")}.`);
  return kind;
}

// Read only a bounded local regular file; opening non-blocking also avoids
// waiting on a named pipe. The tester importer checks the lab and action order.
function readPrefix(lab: Lab, path: string): Action[] {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile())
      throw new Error("--prefix must name a local regular file.");
    if (stat.size > MAX_IMPORT_BYTES)
      throw new Error("--prefix file exceeds the 64 KiB import limit.");
    const buffer = Buffer.alloc(MAX_IMPORT_BYTES + 1);
    let read = 0;
    while (read < buffer.length) {
      const count = readSync(fd, buffer, read, buffer.length - read, null);
      if (!count) break;
      read += count;
    }
    if (read > MAX_IMPORT_BYTES)
      throw new Error("--prefix file exceeds the 64 KiB import limit.");
    const raw = buffer.subarray(0, read).toString("utf8");
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error("--prefix file is not valid JSON.");
    }
    return parseImportedCase(
      lab,
      Array.isArray(data) ? JSON.stringify({ actions: data }) : raw,
    );
  } finally {
    closeSync(fd);
  }
}

export async function run(args: string[], labs = catalog): Promise<string> {
  let id: string;
  let only: string | undefined;
  let variant: string | undefined;
  let shown: Kind[] | undefined;
  let budget: DivergenceReport["limits"];
  let json: boolean | undefined;
  let exportTrace: number | undefined;
  let prefixPath: string | undefined;
  try {
    const { positionals, values } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        patch: { type: "string" },
        prefix: { type: "string" },
        variant: { type: "string" },
        kind: { type: "string", multiple: true },
        steps: { type: "string" },
        traces: { type: "string" },
        json: { type: "boolean" },
        "export-trace": { type: "string" },
      },
    });
    if (positionals.length !== 1) throw new Error("Name one lab.");
    id = positionals[0];
    only = values.patch;
    prefixPath = values.prefix;
    variant = values.variant;
    if (only !== undefined && variant !== undefined)
      throw new Error("--patch and --variant cannot be used together.");
    shown = values.kind?.map(toKind);
    json = values.json;
    if (values["export-trace"] !== undefined) {
      if (only === undefined && variant === undefined)
        throw new Error("--export-trace requires --patch or --variant.");
      if (json)
        throw new Error("--export-trace cannot be combined with --json.");
      const raw = values["export-trace"];
      exportTrace = /^\d+$/.test(raw) ? Number(raw) : 0;
      if (!Number.isSafeInteger(exportTrace) || exportTrace < 1)
        throw new Error("--export-trace needs a positive whole number.");
    }
    budget = {
      steps: whole("steps", values.steps),
      traces: whole("traces", values.traces),
    };
  } catch (error) {
    throw new Error(`${(error as Error).message}\n${usage}`, { cause: error });
  }
  const lab = labs.find((entry) => entry.id === id);
  if (!lab)
    throw new Error(
      `Unknown lab "${id}". Choose from ${labs.map((entry) => entry.id).join(", ")}.`,
    );
  const prefix =
    prefixPath === undefined ? undefined : readPrefix(lab, prefixPath);
  const found = await findDivergences(lab, budget, only, prefix, variant);
  const report = shown ? showKinds(found, shown) : found;
  if (exportTrace !== undefined) {
    const { divergences } = report.patches[0];
    const selected = divergences[exportTrace - 1];
    if (selected === undefined)
      throw new Error(
        `${variant === undefined ? `Patch "${only}"` : `Variant "${variant}"`} has ${divergences.length} divergence(s)${shown ? ` of kind ${report.kinds!.join(", ")}` : ""} within this budget; cannot export trace ${exportTrace}.`,
      );
    const output = JSON.stringify({ actions: selected.actions }, null, 2);
    // The Tester accepts action-only JSON. Validate with its actual importer
    // rather than exporting an assertion or an unearned fixture verdict.
    parseImportedCase(lab, output);
    return output;
  }
  return json ? JSON.stringify(report, null, 2) : format(report);
}
