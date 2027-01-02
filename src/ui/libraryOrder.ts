export type LibraryOrder = "recommended" | "title";

export const libraryOrders: readonly LibraryOrder[] = ["recommended", "title"];

export const orderLabels: Record<LibraryOrder, string> = {
  recommended: "Recommended",
  title: "Title A–Z",
};

/** Keeps the catalog order, or sorts a filtered list by title. */
export function orderLabs<T extends { title: string }>(
  labs: readonly T[],
  order: LibraryOrder,
): T[] {
  if (order === "recommended") return [...labs];
  return [...labs].sort((a, b) =>
    a.title.localeCompare(b.title, "en", { sensitivity: "base" }),
  );
}
