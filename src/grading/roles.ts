import { z } from "zod";
import {
  actionLabel,
  observe,
  same,
  validateActions,
  validateState,
  type Lab,
} from "../content";
import { run } from "../runner/client";
import { EngineError, type Action, type State } from "../runner/engine";

export type Assertion = {
  actions: Action[];
  field: string;
  value: string;
  /** One-based event to assert on; defaults to the final event. */
  event?: number;
};

// Clamp a one-based event selection to the replayed trace, defaulting to the
// last event so existing assertions keep grading the final snapshot.
export function eventOffset(actions: Action[], event?: number) {
  const last = actions.length;
  const picked = event === undefined ? last : Math.min(Math.max(event, 1), last);
  return Math.max(picked - 1, 0);
}

function stateMessage(row: State, issue: z.core.$ZodIssue) {
  if (issue.code === "unrecognized_keys") {
    const key = issue.keys[0].replace(/[\p{Cc}\p{Cf}]/gu, "");
    const name = key.length > 40 ? key.slice(0, 39) + "…" : key;
    return `Unexpected field ${[...issue.path, name || '""'].join(".")}.`;
  }
  const field = issue.path.join(".") || "state";
  let value: unknown = row;
  for (const key of issue.path) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key))
      return `Missing field ${field}.`;
    value = (value as State)[String(key)];
  }
  if (issue.code === "invalid_type") {
    const article = /^[aeiou]/.test(issue.expected) ? "an" : "a";
    return `${field} must be ${article} ${issue.expected}.`;
  }
  return `Invalid value for ${field}.`;
}

export async function replay(
  lab: Lab,
  source: string,
  actions: Action[],
  signal: AbortSignal,
  runner = run,
) {
  signal.throwIfAborted();
  validateActions(lab, actions);
  if (!actions.length) return [];
  const rows = await runner(source, lab.view.initial, actions, signal);
  signal.throwIfAborted();
  if (rows.length !== actions.length) throw new EngineError("invalid-state", 1);
  rows.forEach((row, i) => {
    try {
      validateState(lab, row);
    } catch (error) {
      throw new EngineError(
        "invalid-state",
        i + 1,
        error instanceof z.ZodError
          ? stateMessage(row, error.issues[0])
          : "Return a state that matches this lab's rules.",
      );
    }
  });
  return rows;
}

export async function diagnose(
  lab: Lab,
  actions: Action[],
  event: number,
  cause: string,
  signal: AbortSignal,
  runner = run,
) {
  const actual = await replay(lab, lab.original, actions, signal, runner);
  const expected = await replay(lab, lab.reference, actions, signal, runner);
  const i = actual.findIndex(
    (row, n) => !same(observe(lab, row), observe(lab, expected[n])),
  );
  if (
    i < 0 ||
    actions[i].type !== lab.target.action ||
    !lab.target.fields.some(
      (k) => observe(lab, actual[i])[k] !== observe(lab, expected[i])[k],
    )
  )
    return { passed: false, message: "Reproduce the reported symptom first." };
  if (event !== i + 1)
    return {
      passed: false,
      message: "Compare adjacent events. Find the first visible difference.",
    };
  if (cause !== lab.cause)
    return {
      passed: false,
      message: "Right event. Reconsider why the values changed.",
    };
  return {
    passed: true,
    message: "You found the first divergence and its cause.",
  };
}

export function expectation(lab: Lab, test: Assertion) {
  const field = lab.view.fields.find((f) => f.path === test.field);
  if (!field || !test.actions.length || test.value.length > 120) return;
  if (field.format === "first" || field.format === "text") return test.value;
  // A count is a whole number; other numeric fields may have decimals.
  const pattern = field.format === "count" ? /^\d+$/ : /^\d+(\.\d+)?$/;
  if (
    pattern.test(test.value.trim()) &&
    Number.isFinite(Number(test.value))
  )
    return Number(test.value);
}

export function hasInvalidExpected(lab: Lab, test: Assertion) {
  const field = lab.view.fields.find((f) => f.path === test.field);
  if (
    !field ||
    !test.actions.length ||
    field.format === "first" ||
    field.format === "text" ||
    !test.value.trim().length
  )
    return false;
  return expectation(lab, test) === undefined;
}
export type TestComparison = {
  expected: string;
  original: string;
  reference: string;
};

export type TestCheckVerdict = {
  passed: boolean;
  message: string;
  original?: string | number;
  reference?: string | number;
  expected?: string | number;
  comparison?: TestComparison;
};

export function formatTesterValue(
  lab: Lab,
  fieldPath: string,
  result: string | number,
) {
  const format = lab.view.fields.find((f) => f.path === fieldPath)?.format;
  if (format === "rupees") return "₹" + result;
  if (format === "percent") return result + "%";
  if (format === "text" && result === "") return "Empty";
  return result === "" ? "No results" : JSON.stringify(result);
}

export async function checkTest(
  lab: Lab,
  test: Assertion,
  signal: AbortSignal,
  runner = run,
): Promise<TestCheckVerdict> {
  const value = expectation(lab, test);
  if (value === undefined)
    return {
      passed: false,
      message: "Add steps and enter a valid expected value for this field.",
    };
  const offset = eventOffset(test.actions, test.event);
  const read = async (source: string) =>
    observe(
      lab,
      (await replay(lab, source, test.actions, signal, runner))[offset]!,
    )[test.field];
  const original = await read(lab.original);
  const reference = await read(lab.reference);
  const passed = original !== value && reference === value;
  const expectedText = formatTesterValue(lab, test.field, value);
  const originalText = formatTesterValue(lab, test.field, original);
  const referenceText = formatTesterValue(lab, test.field, reference);
  return {
    passed,
    original,
    reference,
    expected: value,
    comparison: {
      expected: expectedText,
      original: originalText,
      reference: referenceText,
    },
    message:
      "Original " +
      originalText +
      ", reference " +
      referenceText +
      ". " +
      (passed
        ? "Regression caught."
        : reference !== value
          ? "Expected value must match the reference."
          : "The original also passes."),
  };
}

export function firstDiff(
  actual: unknown,
  expected: unknown,
  path = "",
): string | null {
  if (actual === expected) return null;
  if (
    !actual ||
    !expected ||
    typeof actual !== "object" ||
    typeof expected !== "object" ||
    Array.isArray(actual) !== Array.isArray(expected)
  ) {
    return path || null;
  }
  if (Array.isArray(actual) && Array.isArray(expected)) {
    const length = Math.min(actual.length, expected.length);
    for (let i = 0; i < length; i++) {
      const next = path ? `${path}.${i}` : String(i);
      const found = firstDiff(actual[i], expected[i], next);
      if (found !== null) return found;
    }
    if (actual.length !== expected.length) {
      return path ? `${path}.${length}` : String(length);
    }
    return null;
  }
  const actualRecord = actual as State;
  const expectedRecord = expected as State;
  const keys = Array.from(
    new Set([...Object.keys(expectedRecord), ...Object.keys(actualRecord)]),
  ).sort();
  for (const key of keys) {
    const next = path ? `${path}.${key}` : key;
    if (!Object.hasOwn(actualRecord, key) || !Object.hasOwn(expectedRecord, key)) {
      return next;
    }
    const found = firstDiff(actualRecord[key], expectedRecord[key], next);
    if (found !== null) return found;
  }
  return null;
}

export function formatDiffValue(value: unknown, missing = false): string {
  if (missing) return "missing";
  if (value === undefined) return "undefined";
  return JSON.stringify(value) ?? String(value);
}

export function formatAtPath(state: State, path: string): string {
  let current: unknown = state;
  for (const key of path.split(".")) {
    if (
      !current ||
      typeof current !== "object" ||
      !Object.hasOwn(current, key)
    ) {
      return formatDiffValue(undefined, true);
    }
    current = (current as Record<string, unknown>)[key];
  }
  return formatDiffValue(current);
}

export type CaseResult = {
  id: string;
  title: string;
  actions: Action[];
  passed: boolean;
  step: number;
  actual: State;
  expected: State;
  source: string;
  diff?: string;
  actionLabel?: string;
};

export async function suite(
  lab: Lab,
  source: string,
  accepted: Assertion | null,
  signal: AbortSignal,
  fixtureId?: string,
  runner = run,
) {
  const cases = lab.fixtures
    .filter((f) => fixtureId === undefined || f.id === fixtureId)
    .map(({ id, title, actions, expected }) => ({
      id,
      title,
      actions,
      expected,
    }));
  if (!cases.length) throw new Error("Unknown case");
  if (accepted && !fixtureId) {
    const { actions } = accepted;
    const expected = await replay(lab, lab.reference, actions, signal, runner);
    cases.push({
      id: "@learner",
      title: "Your regression test",
      actions,
      expected,
    });
  }
  const rows: CaseResult[] = [];
  for (const { id, title, actions, expected } of cases) {
    const actual = await replay(lab, source, actions, signal, runner);
    const mismatch = actual.findIndex((row, i) => !same(row, expected[i]));
    const i = mismatch < 0 ? actual.length - 1 : mismatch;
    const diff =
      mismatch >= 0
        ? (firstDiff(actual[i], expected[i]) ?? undefined)
        : undefined;
    rows.push({
      id,
      title,
      actions,
      source,
      passed: mismatch < 0,
      step: i + 1,
      actual: actual[i],
      expected: expected[i],
      ...(mismatch >= 0 ? { actionLabel: actionLabel(lab, actions, i) } : {}),
      ...(diff !== undefined ? { diff } : {}),
    });
  }
  return rows;
}

export function review(
  lab: Lab,
  candidateId: string,
  approve: boolean | null,
  reason: string,
  rows: CaseResult[],
) {
  const candidate = lab.candidates.find((c) => c.id === candidateId);
  if (!candidate || approve === null || !reason)
    return { passed: false, message: "Choose a verdict and a reason." };
  const evidence = rows.filter((r) => r.source === candidate.source);
  const supported = approve
    ? lab.fixtures.every((f) => evidence.some((r) => r.id === f.id && r.passed))
    : evidence.some(
        (r) => !r.passed && lab.fixtures.some((f) => f.id === r.id),
      );
  if (!supported)
    return {
      passed: false,
      message: approve
        ? "Approval needs a passing full suite."
        : "Find a failing case for this patch.",
    };
  const passed = approve === candidate.approve && reason === candidate.reason;
  return {
    passed,
    message: passed
      ? "Your review matches the evidence."
      : "Check the reason against the patch and evidence.",
  };
}
