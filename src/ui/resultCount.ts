/**
 * Polite, screen-reader friendly summary for the lab directory result list.
 * Handles zero, singular and plural counts so the announcement matches the
 * number of cards shown.
 */
export function resultCountText(count: number): string {
  if (count <= 0) return "No labs match these filters.";
  if (count === 1) return "1 lab matches your filters.";
  return `${count} labs match your filters.`;
}
