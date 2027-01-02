import { useId, useRef, useState } from "react";
import type { Lab } from "../content";
import { load, roles, type Progress } from "../session";
import {
  createBackup,
  createLocalCopy,
  fitsBackupLimit,
  hasProgress,
  readBackup,
  restoreBackup,
  summarizeBackup,
  type BackupEntry,
} from "../session/backup";
import {
  createBookmarkExport,
  fitsBookmarkLimit,
  mergeBookmarks,
  previewBookmarkImport,
  readBookmarkExport,
  useBookmarks,
} from "../session/bookmarks";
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

function NothingToBackUp({ labs }: { labs: Lab[] }) {
  const opened = labs
    .map((lab) => ({ lab, ...load(lab) }))
    .filter((p) => p.visited > 0)
    .sort((a, b) => b.visited - a.visited);
  const { lab, lastRole } = opened[0] ?? { lab: labs[0], lastRole: roles[0] };
  return (
    <>
      <p>
        There is no progress in this browser to back up yet.
        {opened.length > 0 &&
          ` You have opened ${labCount(opened.length)}, but opening or bookmarking a lab saves no work.`}{" "}
        A lab appears here after you run an action, change its code or test, use
        a hint or complete a role.
      </p>
      <p>
        <a href={`#/lab/${lab.id}/${lastRole}`}>
          {opened.length ? "Resume" : "Start"} {lab.title}
        </a>
      </p>
    </>
  );
}

export function Backup({ labs }: { labs: Lab[] }) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const [entries, setEntries] = useState<BackupEntry[]>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const idPrefix = useId();
  const opening = useRef(0);
  const contents = useRef("");
  const saved = labs.filter(hasProgress);
  const selected = saved.filter((lab) => !skipped.includes(lab.id));
  const toggle = (ids: string[], id: string) =>
    ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];

  function download(local?: Lab) {
    const data = local ? createLocalCopy(local) : createBackup(selected);
    if (data === null) {
      setMessage("");
      setError(
        "Local progress for this lab is no longer available. Nothing was downloaded.",
      );
      return;
    }
    const backup = new Blob([data], {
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
    link.download = local
      ? `breaklab-${local.id}.json`
      : "breaklab-backup.json";
    link.click();
    URL.revokeObjectURL(url);
    setError("");
    setMessage(
      "Backup of " + labCount(local ? 1 : selected.length) + " created.",
    );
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
          <p className={s.backupSummary}>
            {selected.length} of {labCount(saved.length)} selected
          </p>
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
          <button
            type="button"
            onClick={() => download()}
            disabled={!selected.length}
          >
            Download backup
          </button>
        </fieldset>
      ) : (
        <NothingToBackUp labs={labs} />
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
          {entries.map((e) => {
            if ("progress" in e && e.state !== "same") {
              const inputId = `${idPrefix}-restore-${e.lab.id}`;
              const descId = `${inputId}-desc`;
              return (
                <div key={e.lab.id} className={s.backupChoice}>
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={chosen.includes(e.lab.id)}
                    aria-describedby={descId}
                    onChange={() => setChosen(toggle(chosen, e.lab.id))}
                  />
                  <div>
                    <label htmlFor={inputId}>
                      {e.state === "conflict" ? "Replace " : "Restore "}
                      {e.lab.title}
                    </label>
                    <div id={descId}>
                      <small>Backup: {summary(e.lab, e.progress)}</small>
                      {e.state === "conflict" && (
                        <small>
                          This browser: {summary(e.lab, e.current)}. Replacing
                          deletes it.
                        </small>
                      )}
                    </div>
                    {e.state === "conflict" && (
                      <button type="button" onClick={() => download(e.lab)}>
                        Download local copy of {e.lab.title}
                      </button>
                    )}
                  </div>
                </div>
              );
            }
            return (
              <p key={e.lab ? e.lab.id : e.id}>
                {e.lab ? e.lab.title : e.id}
                <small>{unavailable(e)}</small>
              </p>
            );
          })}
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

export function BookmarkBackup({ labs }: { labs: Lab[] }) {
  const saved = useBookmarks();
  const count = labs.filter((lab) => saved.includes(lab.id)).length;
  const [preview, setPreview] =
    useState<ReturnType<typeof readBookmarkExport>>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const opening = useRef(0);
  const entries = previewBookmarkImport(preview?.bookmarks ?? [], labs, saved);
  const additions = entries.filter((entry) => entry.state === "new");
  const existing = entries.filter((entry) => entry.state === "existing");
  const unavailable = entries.filter((entry) => entry.state === "unavailable");

  function download() {
    setError("");
    setMessage("");
    try {
      const blob = new Blob([createBookmarkExport(labs, saved)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "breaklab-bookmarks.json";
      link.click();
      URL.revokeObjectURL(url);
      setMessage("Bookmark list of " + labCount(count) + " created.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function open() {
    const picked = file.current?.files?.[0];
    if (!picked) return;
    const turn = ++opening.current;
    setPreview(undefined);
    setMessage("");
    setError("");
    try {
      if (!fitsBookmarkLimit(picked))
        throw new Error("The bookmark file is too large.");
      const text = await picked.text();
      if (turn !== opening.current) return;
      setPreview(readBookmarkExport(text));
      setMessage("Opened bookmark list. Nothing has changed yet.");
    } catch (e) {
      if (turn !== opening.current) return;
      if (file.current) file.current.value = "";
      setError(
        (e instanceof Error ? e.message : String(e)) + " Nothing was changed.",
      );
    }
  }

  function close() {
    opening.current++;
    setPreview(undefined);
    if (file.current) file.current.value = "";
    file.current?.focus();
  }

  function restore() {
    const { added, result } = mergeBookmarks(preview?.bookmarks ?? [], labs);
    setError("");
    setMessage(
      "Added " +
        labCount(added) +
        " to bookmarks." +
        (result === "session-only"
          ? " Browser storage is blocked or full, so the changes last only until you close this tab."
          : ""),
    );
    close();
  }

  return (
    <section className={s.backup} aria-labelledby="bookmark-backup-heading">
      <h2 id="bookmark-backup-heading">Move your bookmarks</h2>
      <p>
        Download a bookmark list or add bookmarks from another browser. This is
        separate from progress backups and never changes your drafts or grades.
      </p>
      <button type="button" onClick={download} disabled={!count}>
        Download bookmarks ({count})
      </button>
      <label className={s.file}>
        Open a bookmark list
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
      {preview && (
        <fieldset>
          <legend>Bookmarks in this file</legend>
          <p className={s.backupSummary}>
            {labCount(additions.length)} to add, {labCount(existing.length)}{" "}
            already bookmarked, {labCount(unavailable.length)} unavailable.{" "}
            {preview.duplicates} duplicate{" "}
            {preview.duplicates === 1 ? "ID" : "IDs"} ignored.
          </p>
          {entries.map((entry) => (
            <p key={entry.id}>
              {entry.title}
              <small>
                {entry.state === "new"
                  ? "Will be added"
                  : entry.state === "existing"
                    ? "Already bookmarked"
                    : "Lab unavailable; will not be imported"}
              </small>
            </p>
          ))}
          <div className={s.actions}>
            <button
              type="button"
              onClick={restore}
              disabled={!additions.length}
            >
              Add {labCount(additions.length)} to bookmarks
            </button>
            <button
              type="button"
              onClick={() => {
                setMessage("Closed the bookmark list. Nothing was changed.");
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
