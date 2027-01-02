import { useSyncExternalStore } from "react";
import { z } from "zod";
import { id as labId, type Lab } from "../content";
import { read } from ".";

// Outside every lab's prefix, so clearing a lab's data keeps its bookmark.
export const bookmarksKey = "breaklab:bookmarks";
const listeners = new Set<() => void>();
// Set only while the browser refuses to store, so this tab still works.
let sessionOnly: string | null = null;

const snapshot = () => sessionOnly ?? read(bookmarksKey) ?? "[]";

/** Saved lab IDs, ignoring anything that is not a list of strings. */
export function parseBookmarks(raw: string | null): string[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(value)
      ? [...new Set(value.filter((id) => typeof id === "string"))]
      : [];
  } catch {
    return [];
  }
}

export function loadBookmarks(): string[] {
  return parseBookmarks(snapshot());
}

function saveBookmarks(ids: string[]): "saved" | "session-only" {
  const next = JSON.stringify(ids);
  try {
    localStorage.setItem(bookmarksKey, next);
    sessionOnly = null;
  } catch {
    sessionOnly = next;
  }
  listeners.forEach((listener) => listener());
  return sessionOnly === null ? "saved" : "session-only";
}

export function toggleBookmark(id: string): void {
  const saved = loadBookmarks();
  saveBookmarks(
    saved.includes(id)
      ? saved.filter((savedId) => savedId !== id)
      : [...saved, id],
  );
}

const FORMAT = "breaklab-bookmarks";
export const BOOKMARK_LIMIT_BYTES = 64 * 1024;
const MAX_BOOKMARK_IDS = 1000;
const envelope = z.strictObject({
  format: z.literal(FORMAT),
  version: z.literal(1),
  bookmarks: z.array(labId).max(MAX_BOOKMARK_IDS),
});

export function createBookmarkExport(labs: Lab[], saved = loadBookmarks()) {
  const bookmarks = labs
    .filter((lab) => saved.includes(lab.id))
    .map((lab) => lab.id);
  if (bookmarks.length > MAX_BOOKMARK_IDS)
    throw new Error("Too many bookmarks to export.");
  const text =
    JSON.stringify({ format: FORMAT, version: 1, bookmarks }, null, 2) + "\n";
  if (!fitsBookmarkLimit(new Blob([text])))
    throw new Error("The bookmark file is too large.");
  return text;
}

export const fitsBookmarkLimit = (file: Blob) =>
  file.size <= BOOKMARK_LIMIT_BYTES;

/** Read and validate without changing storage. Unknown IDs are shown, not imported. */
export function readBookmarkExport(text: string) {
  if (!fitsBookmarkLimit(new Blob([text])))
    throw new Error("The bookmark file is too large.");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("The bookmark file is incomplete or is not JSON.");
  }
  const parsed = envelope.safeParse(value);
  if (!parsed.success)
    throw new Error("This is not a valid BreakLab bookmark file.");
  const bookmarks = [...new Set(parsed.data.bookmarks)];
  return {
    bookmarks,
    duplicates: parsed.data.bookmarks.length - bookmarks.length,
  };
}

export function previewBookmarkImport(
  ids: string[],
  labs: Lab[],
  saved: string[],
) {
  const known = new Map(labs.map((lab) => [lab.id, lab]));
  return ids.map((id) => ({
    id,
    title: known.get(id)?.title ?? id,
    state: !known.has(id)
      ? ("unavailable" as const)
      : saved.includes(id)
        ? ("existing" as const)
        : ("new" as const),
  }));
}

/** Merge against current state, never replace it or touch progress keys. */
export function mergeBookmarks(ids: string[], labs: Lab[]) {
  const saved = loadBookmarks();
  const additions = previewBookmarkImport([...new Set(ids)], labs, saved)
    .filter((entry) => entry.state === "new")
    .map((entry) => entry.id);
  const result = additions.length
    ? saveBookmarks([...saved, ...additions])
    : "saved";
  return { added: additions.length, result };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const external = (event: StorageEvent) => {
    if (event.key === null || event.key === bookmarksKey) {
      sessionOnly = null;
      listener();
    }
  };
  window.addEventListener("storage", external);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", external);
  };
}

/** Re-renders when a bookmark changes in this tab or another one. */
export function useBookmarks(): string[] {
  return parseBookmarks(useSyncExternalStore(subscribe, snapshot));
}
