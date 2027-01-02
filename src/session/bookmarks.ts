import { useSyncExternalStore } from "react";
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

export function toggleBookmark(id: string): void {
  const saved = loadBookmarks();
  const next = JSON.stringify(
    saved.includes(id)
      ? saved.filter((savedId) => savedId !== id)
      : [...saved, id],
  );
  try {
    localStorage.setItem(bookmarksKey, next);
    sessionOnly = null;
  } catch {
    sessionOnly = next;
  }
  listeners.forEach((listener) => listener());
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
