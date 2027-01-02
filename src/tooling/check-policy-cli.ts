import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { checkPolicy, ghGet } from "./check-policy.ts";

const file = ".github/policies/pr-notifications.json";

try {
  const path = resolve(import.meta.dirname, "../..", file);
  const payload: unknown = JSON.parse(readFileSync(path, "utf8"));
  const { status, output } = checkPolicy(
    "d1vyom/BreakLab",
    file,
    payload,
    ghGet,
  );
  if (status) console.error(output);
  else console.log(output);
  process.exitCode = status;
} catch (error) {
  // 2 and not 1: a check that could not run says nothing about drift.
  console.error(
    `Could not check the policy. ${error instanceof Error ? error.message : error}`,
  );
  process.exitCode = 2;
}
