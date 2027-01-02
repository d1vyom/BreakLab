import type { Action } from "../runner/engine";

export interface UndoResult {
  trace: Action[];
  event: number;
  clearedEvent: boolean;
}

export function undoLastEvent(
  trace: Action[],
  selectedEvent: number,
): UndoResult {
  if (!trace.length) {
    return { trace, event: selectedEvent, clearedEvent: false };
  }
  const shortened = trace.slice(0, -1);
  const clearedEvent = selectedEvent > shortened.length;
  return {
    trace: shortened,
    event: clearedEvent ? 0 : selectedEvent,
    clearedEvent,
  };
}
