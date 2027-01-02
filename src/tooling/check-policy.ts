import { spawnSync } from "node:child_process";

/** Reads one GitHub REST path. There is no way to write through it. */
export type Get = (path: string) => unknown;
export type PolicyReport = { status: 0 | 1; output: string };
type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The same value with sorted keys and lists: their order means nothing in a policy. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map((item) => JSON.stringify(canonical(item)));
    return [...new Set(items)].sort().map((item) => JSON.parse(item));
  }
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonical(value[key])]),
  );
}

function compare(
  path: string,
  expected: unknown,
  live: unknown,
  differences: string[],
) {
  if (isObject(expected) && isObject(live)) {
    for (const key of new Set([...Object.keys(expected), ...Object.keys(live)]))
      compare(
        path ? `${path}.${key}` : key,
        expected[key],
        live[key],
        differences,
      );
    return;
  }
  const show = (value: unknown) =>
    value === undefined ? "not set" : JSON.stringify(canonical(value));
  if (show(expected) !== show(live))
    differences.push(
      `- ${path}\n    checked in: ${show(expected)}\n    live:       ${show(live)}`,
    );
}

/** The parts of a policy that decide what may run, with each rule under its type. */
function settings(policy: unknown, source: string): Json {
  if (
    !isObject(policy) ||
    typeof policy.name !== "string" ||
    typeof policy.enforcement !== "string" ||
    !isObject(policy.conditions) ||
    !Array.isArray(policy.rules)
  )
    throw new Error(`${source} is not a complete Actions policy.`);
  const rules: Json = {};
  for (const rule of policy.rules) {
    if (!isObject(rule) || typeof rule.type !== "string" || rule.type in rules)
      throw new Error(`${source} has a missing or repeated rule type.`);
    rules[rule.type] = rule.parameters ?? {};
  }
  const { name, enforcement, conditions } = policy;
  return { name, enforcement, conditions, rules };
}

/** The list has no conditions or rules, so it only serves to find the ID. */
function listPolicies(repo: string, get: Get) {
  const found: { id: number; name: string }[] = [];
  for (let page = 1; ; page++) {
    const answer = get(
      `repos/${repo}/actions/policies?has_parents=false&per_page=100&page=${page}`,
    );
    if (!isObject(answer) || !Array.isArray(answer.policies))
      throw new Error("GitHub did not return a list of Actions policies.");
    for (const policy of answer.policies) {
      if (
        !isObject(policy) ||
        typeof policy.id !== "number" ||
        typeof policy.name !== "string"
      )
        throw new Error(
          "GitHub returned an Actions policy without ID or name.",
        );
      found.push({ id: policy.id, name: policy.name });
    }
    if (answer.policies.length < 100) return found;
  }
}

/** Compares the live policy with the checked-in one. Throws if it cannot tell. */
export function checkPolicy(
  repo: string,
  file: string,
  payload: unknown,
  get: Get,
  options: { quiet?: boolean } = {},
): PolicyReport {
  const expected = settings(payload, file);
  const policies = listPolicies(repo, get);
  const matches = policies.filter(({ name }) => name === expected.name);
  const differences: string[] = [];

  if (!matches.length) {
    const others = policies.map(({ id, name }) => `"${name}" (${id})`);
    differences.push(
      `- No live policy is named "${expected.name}".\n    live policies: ${others.join(", ") || "none"}`,
    );
  } else if (matches.length > 1) {
    const ids = matches.map(({ id }) => id).join(", ");
    differences.push(
      `- ${matches.length} live policies are named "${expected.name}": ${ids}`,
    );
  } else {
    const live = get(`repos/${repo}/actions/policies/${matches[0].id}`);
    compare("", expected, settings(live, "The live policy"), differences);
  }

  if (!differences.length)
    return {
      status: 0,
      output: options.quiet
        ? ""
        : `"${expected.name}" (${matches[0].id}) matches ${file}.`,
    };
  return {
    status: 1,
    output: [
      `The live Actions policy of ${repo} differs from ${file}:`,
      ...differences,
      "Nothing was changed. Decide which side is right, then update the other by hand.",
    ].join("\n"),
  };
}

/** Uses the login of the GitHub CLI, so no token passes through this code. */
export function ghGet(path: string, spawn: typeof spawnSync = spawnSync) {
  const result = spawn("gh", ["api", "--method", "GET", path], {
    encoding: "utf8",
    timeout: 30_000,
  });
  if (result.error) {
    const { code } = result.error as NodeJS.ErrnoException;
    throw new Error(
      code === "ENOENT"
        ? "The GitHub CLI was not found. Install it from https://cli.github.com and run gh auth login."
        : `The GitHub CLI could not run: ${result.error.message}`,
    );
  }
  if (result.status !== 0) {
    const reason =
      result.stderr.trim() || `gh stopped with status ${result.status}`;
    const hint = /HTTP 40[134]/.test(reason)
      ? "\nOnly repository administrators can read Actions policies. Check the account with gh auth status."
      : "";
    throw new Error(`${reason}${hint}`);
  }
  return JSON.parse(result.stdout) as unknown;
}
