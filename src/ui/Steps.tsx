import { useState, useRef, useEffect } from "react";
import { ArrowUp, ArrowDown, X } from "lucide-react";
import { controls, MAX_ACTIONS, validateActions, type Lab } from "../content";
import type { Assertion } from "../grading/roles";
import type { Action } from "../runner/engine";
import { actionLabel } from "./Simulation";
import s from "./App.module.css";

type FocusTarget = {
  index: number;
  button: "up" | "down" | "remove" | "picker";
};

export function Steps({
  lab,
  test,
  edit,
  copy,
  example,
}: {
  lab: Lab;
  test: Assertion;
  edit: (t: Assertion) => void;
  copy: Action[];
  example: Action[];
}) {
  const [selection, setSelection] = useState(0),
    [warning, setWarning] = useState(""),
    [pendingFocus, setPendingFocus] = useState<FocusTarget | null>(null);
  const items = controls(lab, test.actions);
  const index = items[selection] ? selection : 0;
  const upRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const downRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const removeRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pickerRef = useRef<HTMLSelectElement | null>(null);
  const addButtonRef = useRef<HTMLButtonElement | null>(null);

  // Ensure ref arrays are sized to the current step count.
  upRefs.current = upRefs.current.slice(0, test.actions.length);
  downRefs.current = downRefs.current.slice(0, test.actions.length);
  removeRefs.current = removeRefs.current.slice(0, test.actions.length);

  // After a render triggered by a move or remove, focus the intended target.
  useEffect(() => {
    if (!pendingFocus) return;
    const { index: idx, button } = pendingFocus;
    if (button === "picker" || idx < 0 || idx >= test.actions.length) {
      if (pickerRef.current) {
        pickerRef.current.focus();
      } else if (addButtonRef.current) {
        addButtonRef.current.focus();
      }
      setPendingFocus(null);
      return;
    }
    let target: HTMLButtonElement | null = null;
    if (button === "up") target = upRefs.current[idx];
    else if (button === "down") target = downRefs.current[idx];
    else if (button === "remove") target = removeRefs.current[idx];
    if (target) {
      target.focus();
    } else if (upRefs.current[idx]) {
      upRefs.current[idx]!.focus();
    }
    setPendingFocus(null);
  }, [pendingFocus, test.actions.length]);

  function replace(actions: Action[]): boolean {
    try {
      validateActions(lab, actions);
    } catch (e) {
      setWarning(
        (e as Error).message +
          ". Keep requests in order and deliver each only once after searching.",
      );
      return false;
    }
    edit({ ...test, actions });
    setSelection(0);
    setWarning("");
    return true;
  }
  function move(i: number, d: number) {
    const actions = test.actions.slice();
    const item = actions.splice(i, 1)[0];
    if (d) actions.splice(i + d, 0, item);

    let focus: FocusTarget | null = null;
    if (d !== 0) {
      const newIndex = i + d;
      if (d === -1) {
        focus =
          newIndex === 0
            ? { index: newIndex, button: "down" }
            : { index: newIndex, button: "up" };
      } else {
        focus =
          newIndex === actions.length - 1
            ? { index: newIndex, button: "up" }
            : { index: newIndex, button: "down" };
      }
    } else {
      const targetIndex = i < actions.length ? i : i - 1;
      if (targetIndex >= 0 && targetIndex < actions.length) {
        focus = { index: targetIndex, button: "up" };
      } else {
        focus = { index: -1, button: "picker" };
      }
    }

    if (replace(actions) && focus) {
      setPendingFocus(focus);
    }
  }
  return (
    <>
      <div className={s.actions}>
        <button type="button" onClick={() => replace(example)}>
          Load example
        </button>
        <button
          type="button"
          disabled={!copy.length}
          onClick={() => replace(copy)}
        >
          Use replay
        </button>
        {test.actions.length > 0 && (
          <button type="button" onClick={() => replace([])}>
            Clear steps
          </button>
        )}
      </div>
      <ol className={s.steps}>
        {test.actions.map((_, i) => (
          <li key={i}>
            <span>
              {i + 1}. {actionLabel(lab, test.actions, i)}
            </span>
            <button
              type="button"
              ref={(el) => {
                upRefs.current[i] = el;
              }}
              aria-label={"Move step " + (i + 1) + " up"}
              disabled={!i}
              onClick={() => move(i, -1)}
            >
              <ArrowUp />
            </button>
            <button
              type="button"
              ref={(el) => {
                downRefs.current[i] = el;
              }}
              aria-label={"Move step " + (i + 1) + " down"}
              disabled={i === test.actions.length - 1}
              onClick={() => move(i, 1)}
            >
              <ArrowDown />
            </button>
            <button
              type="button"
              ref={(el) => {
                removeRefs.current[i] = el;
              }}
              aria-label={"Remove step " + (i + 1)}
              onClick={() => move(i, 0)}
            >
              <X />
            </button>
          </li>
        ))}
      </ol>
      {items.length > 0 ? (
        <div className={s.actions}>
          <select
            ref={pickerRef}
            aria-label="Next step"
            value={index}
            onChange={(e) => setSelection(+e.target.value)}
          >
            {items.map((item, i) => (
              <option key={i} value={i}>
                {item.label}
              </option>
            ))}
          </select>
          <button
            ref={addButtonRef}
            type="button"
            onClick={() => replace([...test.actions, items[index].action])}
          >
            Add step
          </button>
        </div>
      ) : (
        test.actions.length >= MAX_ACTIONS && (
          <p role="status">
            Step limit reached ({MAX_ACTIONS} actions max). Remove a step or use
            Clear steps to add another.
          </p>
        )
      )}
      {warning && <p role="alert">{warning}</p>}
      <label>
        Field
        <select
          value={test.field}
          onChange={(e) => edit({ ...test, field: e.target.value })}
        >
          {lab.view.fields.map((f) => (
            <option key={f.path} value={f.path}>
              {f.label}
              {f.format === "rupees" && " (₹)"}
            </option>
          ))}
        </select>
      </label>
      <label>
        Expected value
        <input
          maxLength={120}
          required={lab.view.kind !== "search"}
          value={test.value}
          onChange={(e) => edit({ ...test, value: e.target.value })}
        />
      </label>
      {lab.view.kind === "search" && <small>Leave blank for the result.</small>}
    </>
  );
}
