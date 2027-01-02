import { z } from "zod";
import { MAX_ACTIONS, validateActions, type Lab } from "../content";
import { run } from "../runner/client";
import type { Action } from "../runner/engine";
import { replay, type Assertion } from "./roles";

export const MAX_IMPORT_BYTES = 65536;

const importedCaseSchema = z.object({
  actions: z
    .array(z.record(z.string(), z.json()))
    .min(1, "Imported JSON must include at least one action.")
    .max(MAX_ACTIONS, `Imported JSON cannot exceed ${MAX_ACTIONS} actions.`),
});

// Everything in the file except the snapshots, which need a replay. The Debrief
// previews this and the download is built from it, so the two list the same
// actions. The checked step and expected value are not part of the file.
export function exportOutline({ actions }: Assertion) {
  return { id: "exported-case", actions };
}

// Only the actions and what the reference does with them. A fixture's title and
// outcomes are written by the lab author, so they are not invented here.
export async function exportCase(
  lab: Lab,
  accepted: Assertion,
  signal: AbortSignal,
  runner = run,
) {
  const outline = exportOutline(accepted);
  const expected = await replay(
    lab,
    lab.reference,
    outline.actions,
    signal,
    runner,
  );
  return { ...outline, expected };
}

/** Validates an exported or fixture JSON payload and returns its actions for this lab. */
export function parseImportedCase(lab: Lab, raw: string): Action[] {
  if (new TextEncoder().encode(raw).length > MAX_IMPORT_BYTES) {
    throw new Error(
      `File exceeds the ${MAX_IMPORT_BYTES / 1024} KiB import limit.`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Could not parse JSON. Check the file format and try again.");
  }
  const result = importedCaseSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      result.error.issues[0]?.message ??
        "Imported JSON must be an object with a valid actions array.",
    );
  }
  const actions = result.data.actions as Action[];
  try {
    validateActions(lab, actions);
  } catch (e) {
    throw new Error(
      `${(e as Error).message}. Check that these actions belong to "${lab.id}" and follow valid order.`,
      { cause: e },
    );
  }
  return actions;
}
