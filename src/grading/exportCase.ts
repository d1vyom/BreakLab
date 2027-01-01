import type { Lab } from "../content";
import { run } from "../runner/client";
import { replay, type Assertion } from "./roles";

// Only the actions and what the reference does with them. A fixture's title and
// outcomes are written by the lab author, so they are not invented here.
export async function exportCase(
  lab: Lab,
  accepted: Assertion,
  signal: AbortSignal,
  runner = run,
) {
  const { actions } = accepted;
  const expected = await replay(lab, lab.reference, actions, signal, runner);
  return { id: "exported-case", actions, expected };
}
