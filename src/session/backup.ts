import { z } from "zod";
import { same, type Lab } from "../content";
import {
  decode,
  fresh,
  key,
  load,
  read,
  sameEvidence,
  save,
  type Progress,
} from ".";

const FORMAT = "breaklab-backup";
const VERSION = 1;
export const BACKUP_LIMIT_BYTES = 2 * 1024 * 1024;

const envelope = z.strictObject({
  format: z.literal(FORMAT),
  version: z.literal(VERSION),
  labs: z
    .array(z.looseObject({ id: z.string(), revision: z.int().positive() }))
    .min(1),
});

/** Opening a lab saves a record too, so this looks for work in it. */
function savedProgress(lab: Lab) {
  const progress = load(lab);
  return sameEvidence(JSON.stringify(progress), JSON.stringify(fresh(lab)))
    ? null
    : progress;
}

export function hasProgress(lab: Lab) {
  return savedProgress(lab) !== null;
}

function serializeBackup(labs: Progress[]) {
  return (
    JSON.stringify({ format: FORMAT, version: VERSION, labs }, null, 2) + "\n"
  );
}

export function createBackup(labs: Lab[]) {
  return serializeBackup(labs.map(load));
}

/** Another tab may have edited or cleared this lab since the preview. */
export function createLocalCopy(lab: Lab) {
  const progress = savedProgress(lab);
  return progress && serializeBackup([progress]);
}

/** The picker refuses anything larger. Bytes, as `File.size` counts them. */
export const fitsBackupLimit = (file: Blob) => file.size <= BACKUP_LIMIT_BYTES;

export type BackupEntry =
  | {
      lab: Lab;
      state: "new" | "same" | "conflict";
      progress: Progress;
      current: Progress;
      /** What was saved here when the learner saw the preview. */
      stored: string | null;
    }
  | { id: string; lab?: undefined; state: "unknown" }
  | { lab: Lab; state: "revision"; revision: number };

/** Checks the whole file and writes nothing. Throws a message for the learner. */
export function readBackup(text: string, labs: Lab[]): BackupEntry[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("The file is incomplete or is not JSON.");
  }
  const { format, version } = (data ?? {}) as Record<string, unknown>;
  if (format !== FORMAT) throw new Error("This is not a BreakLab backup.");
  if (version !== VERSION)
    throw new Error("This backup uses a version that BreakLab cannot read.");
  const parsed = envelope.safeParse(data);
  if (!parsed.success) throw new Error("The backup is incomplete or damaged.");
  const records = parsed.data.labs;
  if (new Set(records.map((r) => r.id)).size !== records.length)
    throw new Error("The backup lists the same lab twice.");
  return records.map((record) => {
    const { id, revision } = record;
    const lab = labs.find((l) => l.id === id);
    if (!lab) return { id, state: "unknown" };
    if (lab.revision !== revision) return { lab, state: "revision", revision };
    let progress: Progress;
    try {
      progress = decode(lab, record);
      // Loading repairs old drafts. A backup that needs repair was changed.
      if (!same(JSON.parse(JSON.stringify(progress)), record))
        throw new Error("Repaired");
    } catch {
      throw new Error(`The saved progress for "${lab.title}" is damaged.`);
    }
    const state = !hasProgress(lab)
      ? "new"
      : sameEvidence(JSON.stringify(load(lab)), JSON.stringify(progress))
        ? "same"
        : "conflict";
    return {
      lab,
      state,
      progress,
      current: load(lab),
      stored: read(key(lab)),
    };
  });
}

/** Writes nothing if any chosen lab changed after the preview. */
export function restoreBackup(
  entries: Extract<BackupEntry, { progress: Progress }>[],
): "changed" | "saved" | "session-only" {
  if (entries.some((e) => !sameEvidence(e.stored, read(key(e.lab)))))
    return "changed";
  const stored = entries.map((e) => save(e.progress));
  return stored.every(Boolean) ? "saved" : "session-only";
}

export type BackupSummary = {
  /** Labs that can be restored: new here, or different and replaceable. */
  usable: number;
  /** Labs this site does not have, or saved for another revision. */
  unavailable: number;
  /** Labs already the same in this browser. */
  matching: number;
};

/** Counts the preview entries by what restoring them would do. */
export function summarizeBackup(entries: BackupEntry[]): BackupSummary {
  const summary = { usable: 0, unavailable: 0, matching: 0 };
  for (const e of entries) {
    if (e.state === "new" || e.state === "conflict") summary.usable++;
    else if (e.state === "same") summary.matching++;
    else summary.unavailable++;
  }
  return summary;
}
