import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const source = readFileSync(".github/workflows/assign-issue.yml", "utf8").replaceAll("\r\n", "\n");

/** The lines that stand deeper than `key:`, without comments. */
function block(text: string, key: string) {
  const lines = text.split("\n").filter((line) => !/^\s*(#|$)/.test(line));
  const start = lines.findIndex((line) => line.trim() === key + ":");
  if (start < 0) return [];
  const depth = (line: string) => line.search(/\S/);
  const after = lines.slice(start + 1);
  const end = after.findIndex((line) => depth(line) <= depth(lines[start]));
  return end < 0 ? after : after.slice(0, end);
}
const trimmed = (lines: string[]) => lines.map((line) => line.trim()).sort();
const names = (lines: string[]) => lines.filter((line) => /^ {2}\S/.test(line)).map((line) => line.trim());

/** What would let the hourly sweep and `/assign` race, or give a contributor's code the token. */
function problems(workflow: string) {
  const found: string[] = [];
  const check = (holds: boolean, problem: string) => holds || found.push(problem);
  const same = (actual: string[], expected: string[]) => actual.join("\n") === expected.join("\n");

  check(same(names(block(workflow, "on")).sort(), ["issue_comment:", "schedule:"]), "triggers");
  // One job for both triggers, so its group is the same for both, too.
  check(same(names(block(workflow, "jobs")), ["assign:"]), "jobs");
  const job = block(workflow, "assign").join("\n");
  check(
    same(trimmed(block(job, "concurrency")), ["group: breaklab-issue-assignment", "queue: max"]) &&
      workflow.match(/^\s*concurrency:/gm)?.length === 1,
    "queue",
  );
  check(
    /^permissions: \{\}$/m.test(workflow) &&
      same(trimmed(block(job, "permissions")), ["contents: read", "issues: write", "pull-requests: read"]),
    "permissions",
  );
  check(
    workflow.match(/actions\/checkout@/g)?.length === 1 &&
      job.match(/^\s*ref: .*$/gm)?.join().trim() === "ref: ${{ github.sha }}" &&
      /^\s*persist-credentials: false$/m.test(job) &&
      !/^\s*repository:/m.test(job),
    "checkout",
  );
  return found;
}

it("queues /assign and the hourly sweep together, with narrow permissions", () => {
  expect(problems(source)).toEqual([]);
});

it.each([
  ["a group for each trigger", "group: breaklab-issue-assignment", "group: breaklab-${{ github.event_name }}", "queue"],
  ["a queue that drops requests", "queue: max", "cancel-in-progress: true", "queue"],
  ["no queue at all", / {4}concurrency:\n.*\n.*\n/, "", "queue"],
  ["a second job for the sweep", "jobs:\n", "jobs:\n  sweep:\n    runs-on: ubuntu-latest\n", "jobs"],
  ["no hourly sweep", / {2}schedule:\n.*\n/, "", "triggers"],
  ["a trigger from a pull request", "on:\n", "on:\n  pull_request_target:\n", "triggers"],
  ["the code of a contributor", "${{ github.sha }}", "${{ github.event.pull_request.head.sha }}", "checkout"],
  ["a fork", "persist-credentials: false", "persist-credentials: false\n          repository: fork/BreakLab", "checkout"],
  ["a token that stays in the checkout", "persist-credentials: false", "persist-credentials: true", "checkout"],
  ["write access to the code", "contents: read", "contents: write", "permissions"],
  ["one more permission", "issues: write", "issues: write\n      actions: write", "permissions"],
  ["permissions for every job", "permissions: {}", "permissions: write-all", "permissions"],
])("notices %s", (_change, from, to, problem) => {
  const changed = source.replace(from, () => to);
  expect(changed).not.toBe(source);
  expect(problems(changed)).toEqual([problem]);
});
