import { useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { ArrowUp, ArrowDown, X } from "lucide-react";
import { controls, MAX_ACTIONS, validateActions, type Lab } from "../content";
import type { Assertion } from "../grading/roles";
import type { Action } from "../runner/engine";
import { actionLabel } from "./Simulation";
import s from "./App.module.css";

const expectedHints: Partial<
  Record<Lab["view"]["fields"][number]["format"], string>
> = {
  quantity: "Enter the number of items.",
  rupees: "Enter an amount in rupees, without the ₹ sign.",
  first: "Leave blank for no result.",
};

export function Steps({
  lab,
  test,
  edit,
  copy,
  example,
  expectedInputRef,
  expectedInvalid = false,
  expectedErrorId,
}: {
  lab: Lab;
  test: Assertion;
  edit: (t: Assertion) => void;
  copy: Action[];
  example: Action[];
  expectedInputRef?: RefObject<HTMLInputElement | null>;
  expectedInvalid?: boolean;
  expectedErrorId?: string;
}) {
  const [selection, setSelection] = useState(0),
    [insertAt, setInsertAt] = useState<number | null>(null),
    [warning, setWarning] = useState("");
  const picker = useRef<HTMLSelectElement>(null);
  const focusAfterClear = useRef(false);
  useLayoutEffect(() => {
    if (focusAfterClear.current) {
      focusAfterClear.current = false;
      picker.current?.focus();
    }
  }, [test.actions.length]);
  const hintId = useId();
  const format = lab.view.fields.find((f) => f.path === test.field)?.format;
  // Only a first-result field reads a blank answer as "no result".
  const allowsBlank = format === "first";
  const hint = format && expectedHints[format];
  const describedBy =
    [hint ? hintId : undefined, expectedInvalid ? expectedErrorId : undefined]
      .filter(Boolean)
      .join(" ") || undefined;
  const position = Math.min(insertAt ?? test.actions.length, test.actions.length);
  const atLimit = test.actions.length >= MAX_ACTIONS;
  const items = atLimit ? [] : controls(lab, test.actions.slice(0, position));
  const index = items[selection] ? selection : 0;
  function replace(actions: Action[]) {
    try {
      validateActions(lab, actions);
    } catch (e) {
      setWarning(
        (e as Error).message +
          ". Keep requests in order and deliver each only once after searching.",
      );
      return;
    }
    edit({ ...test, actions });
    setSelection(0);
    setInsertAt(null);
    setWarning("");
  }
  function move(i: number, d: number) {
    const actions = test.actions.slice();
    const item = actions.splice(i, 1)[0];
    if (d) actions.splice(i + d, 0, item);
    replace(actions);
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
          <button
            type="button"
            onClick={() => {
              focusAfterClear.current = true;
              replace([]);
            }}
          >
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
              aria-label={"Move step " + (i + 1) + " up"}
              disabled={!i}
              onClick={() => move(i, -1)}
            >
              <ArrowUp />
            </button>
            <button
              type="button"
              aria-label={"Move step " + (i + 1) + " down"}
              disabled={i === test.actions.length - 1}
              onClick={() => move(i, 1)}
            >
              <ArrowDown />
            </button>
            <button
              type="button"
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
            aria-label="Insert position"
            value={position}
            onChange={(e) => {
              const at = +e.target.value;
              setInsertAt(at === test.actions.length ? null : at);
              setSelection(0);
              setWarning("");
            }}
          >
            <option value={test.actions.length}>Append</option>
            {test.actions.map((_, i) => (
              <option key={i} value={i}>
                Before step {i + 1}
              </option>
            ))}
          </select>
          <select
            ref={picker}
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
            type="button"
            onClick={() => {
              const actions = test.actions.slice();
              actions.splice(position, 0, items[index].action);
              replace(actions);
            }}
          >
            Add step
          </button>
        </div>
      ) : (
        atLimit && (
          <p role="status">
            Step limit reached ({MAX_ACTIONS} actions max). Remove a step or use
            Clear steps to add another.
          </p>
        )
      )}
      {warning && <p role="alert">{warning}</p>}
      {test.actions.length > 1 && (
        <label>
          Event
          <select
            value={Math.min(test.event ?? test.actions.length, test.actions.length)}
            onChange={(e) => edit({ ...test, event: +e.target.value })}
          >
            {test.actions.map((_, i) => (
              <option key={i} value={i + 1}>
                After step {i + 1}
              </option>
            ))}
          </select>
        </label>
      )}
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
          ref={expectedInputRef}
          maxLength={120}
          required={!allowsBlank}
          aria-invalid={expectedInvalid ? "true" : undefined}
          aria-describedby={describedBy}
          value={test.value}
          onChange={(e) => edit({ ...test, value: e.target.value })}
        />
      </label>
      {hint && <small id={hintId}>{hint}</small>}
    </>
  );
}
