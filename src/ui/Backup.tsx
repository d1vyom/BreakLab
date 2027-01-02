import { useRef, useState } from "react";
import type { Lab } from "../content";
import { load, roles, type Progress } from "../session";
import {
  createBackup,
  fitsBackupLimit,
  hasProgress,
  readBackup,
  restoreBackup,
  summarizeBackup,
  type BackupEntry,
} from "../session/backup";
import s from "./App.module.css";

const labCount = (n: number) => n + (n === 1 ? " lab" : " labs");
function summary(lab: Lab, p: Progress) {
  const earned = roles.filter((role) => p.earned[role]).length;
  return (
    earned +
    " of 4 roles complete" +
    (p.source !== lab.original ? ", edited code" : "")
  );
}

function unavailable(e: BackupEntry) {
  if (e.state === "unknown")
    return "Cannot be restored. This site does not have the lab.";
  if (e.state === "revision")
    return `Cannot be restored. It was saved for revision ${e.revision}, and this site has revision ${e.lab.revision}.`;
  return "Already the same in this browser.";
}

function BackupCounts({ entries }: { entries: BackupEntry[] }) {
  const { usable, unavailable, matching } = summarizeBackup(entries);
  return (
    <p className={s.backupSummary}>
      {labCount(usable)} can be restored, {labCount(unavailable)} cannot be
      restored, and {labCount(matching)} {matching === 1 ? "is" : "are"} already
      the same in this browser.
      {unavailable > 0 &&
        " The labs that cannot be restored are left out, and each one says why below."}
    </p>
  );
}

export function Backup({ labs }: { labs: Lab[] }) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const [entries, setEntries] = useState<BackupEntry[]>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const opening = useRef(0);
  const contents = useRef("");
  const saved = labs.filter(hasProgress);
  const selected = saved.filter((lab) => !skipped.includes(lab.id));
  const toggle = (ids: string[], id: string) =>
    ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];

  function download() {
    const backup = new Blob([createBackup(selected)], {
      type: "application/json",
    });
    if (!fitsBackupLimit(backup)) {
      setMessage("");
      setError(
        "This backup would be too large to open again, so nothing was downloaded. Select fewer labs, then save the others in a second backup.",
      );
      return;
    }
    const url = URL.createObjectURL(backup);
    const link = document.createElement("a");
    link.href = url;
    link.download = "breaklab-backup.json";
    link.click();
    URL.revokeObjectURL(url);
    setError("");
    setMessage("Backup of " + labCount(selected.length) + " created.");
  }

  function preview(text: string) {
    const found = readBackup(text, labs);
    setEntries(found);
    // Replacing progress is never preselected.
    setChosen(found.flatMap((e) => (e.state === "new" ? [e.lab.id] : [])));
    return found;
  }

  async function open() {
    const picked = file.current?.files?.[0];
    if (!picked) return;
    const turn = ++opening.current;
    setEntries(undefined);
    setMessage("");
    setError("");
    try {
      if (!fitsBackupLimit(picked))
        throw new Error("The file is too large to be a BreakLab backup.");
      const text = await picked.text();
      if (turn !== opening.current) return;
      const found = preview(text);
      contents.current = text;
      setMessage(
        "Opened a backup of " +
          labCount(found.length) +
          ". Nothing has changed yet.",
      );
    } catch (e) {
      if (turn !== opening.current) return;
      // Browsers report no change when the same file is picked again.
      if (file.current) file.current.value = "";
      setError(
        (e instanceof Error ? e.message : String(e)) + " Nothing was changed.",
      );
    }
  }

  function close() {
    opening.current++;
    setEntries(undefined);
    if (file.current) file.current.value = "";
    file.current?.focus();
  }

  function restore() {
    const picked = (entries ?? []).flatMap((e) =>
      "progress" in e && chosen.includes(e.lab.id) ? [e] : [],
    );
    const result = restoreBackup(picked);
    if (result === "changed") {
      preview(contents.current);
      setMessage("");
      setError(
        "Progress changed in another tab, so nothing was restored. Check the list and choose again.",
      );
      return;
    }
    setError("");
    setMessage(
      "Restored " +
        labCount(picked.length) +
        "." +
        (result === "session-only"
          ? " Browser storage is blocked or full, so it lasts only until you close this tab."
          : ""),
    );
    close();
  }

  return (
    <section className={s.backup} aria-labelledby="backup-heading">
      <h2 id="backup-heading">Move your progress</h2>
      <p>
        Save your finished roles and drafts to a file, then open it in another
        browser. The file never leaves your device.
      </p>
      {saved.length ? (
        <fieldset>
          <legend>Labs to back up</legend>
          <div className={s.actions}>
            <button type="button" onClick={() => setSkipped([])}>
              Select all
            </button>
            <button
              type="button"
              onClick={() => setSkipped(saved.map((lab) => lab.id))}
            >
              Deselect all
            </button>
          </div>
          {saved.map((lab) => (
            <label key={lab.id}>
              <input
                type="checkbox"
                checked={!skipped.includes(lab.id)}
                onChange={() => setSkipped(toggle(skipped, lab.id))}
              />
              <span>
                {lab.title}
                <small>{summary(lab, load(lab))}</small>
              </span>
            </label>
          ))}
          <button type="button" onClick={download} disabled={!selected.length}>
            Download backup
          </button>
        </fieldset>
      ) : (
        <p>There is no progress in this browser to back up yet.</p>
      )}
      <label className={s.file}>
        Open a backup
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          onChange={open}
        />
      </label>
      <p role="status">{message}</p>
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      {entries && (
        <fieldset>
          <legend>Labs in this backup</legend>
          <BackupCounts entries={entries} />
          {entries.map((e) =>
            "progress" in e && e.state !== "same" ? (
              <label key={e.lab.id}>
                <input
                  type="checkbox"
                  checked={chosen.includes(e.lab.id)}
                  onChange={() => setChosen(toggle(chosen, e.lab.id))}
                />
                <span>
                  {e.state === "conflict" ? "Replace " : "Restore "}
                  {e.lab.title}
                  <small>Backup: {summary(e.lab, e.progress)}</small>
                  {e.state === "conflict" && (
                    <small>
                      This browser: {summary(e.lab, e.current)}. Replacing
                      deletes it.
                    </small>
                  )}
                </span>
              </label>
            ) : (
              <p key={e.lab ? e.lab.id : e.id}>
                {e.lab ? e.lab.title : e.id}
                <small>{unavailable(e)}</small>
              </p>
            ),
          )}
          <div className={s.actions}>
            <button type="button" onClick={restore} disabled={!chosen.length}>
              Restore {labCount(chosen.length)}
            </button>
            <button
              type="button"
              onClick={() => {
                setMessage("Closed the backup. Nothing was changed.");
                setError("");
                close();
              }}
            >
              Cancel
            </button>
          </div>
        </fieldset>
      )}
    </section>
  );
}
