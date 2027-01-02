import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useEffect,
  type ChangeEvent,
  type RefObject,
} from "react";
import { ArrowUp, ArrowDown, Copy, X } from "lucide-react";
import {
  actionLabel,
  controls,
  MAX_ACTIONS,
  validateActions,
  type Lab,
} from "../content";
import { MAX_IMPORT_BYTES, parseImportedCase } from "../grading/exportCase";
import { eventOffset, type Assertion } from "../grading/roles";
import type { Action } from "../runner/engine";
import s from "./App.module.css";

type FocusTarget = {
  index: number;
  button: "up" | "down" | "duplicate" | "remove" | "picker";
};

const expectedHints: Partial<
  Record<Lab["view"]["fields"][number]["format"], string>
> = {
  quantity: "Enter the number of items.",
  rupees: "Enter an amount in rupees, without the ₹ sign.",
  percent: "Enter a percentage, without the % sign.",
  first: "Leave blank for no result.",
  text: "Leave blank for empty text.",
};

function sameSteps(a: Action[], b: Action[]) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function Steps({
  lab,
  test,
  accepted,
  edit,
  copy,
  example,
  expectedInputRef,
  expectedInvalid = false,
  expectedErrorId,
}: {
  lab: Lab;
  test: Assertion;
  accepted?: Assertion | null;
  edit: (t: Assertion) => void;
  copy: Action[];
  example: Action[];
  expectedInputRef?: RefObject<HTMLInputElement | null>;
  expectedInvalid?: boolean;
  expectedErrorId?: string;
}) {
  const [selection, setSelection] = useState(0),
    [insertAt, setInsertAt] = useState<number | null>(null),
    [warning, setWarning] = useState(""),
    [importStatus, setImportStatus] = useState(""),
    [importPreview, setImportPreview] = useState<{
      actions: Action[];
      draft: Assertion;
    } | null>(null),
    [pendingFocus, setPendingFocus] = useState<FocusTarget | null>(null),
    // The draft that Load example replaced, and what it was replaced with.
    [replaced, setReplaced] = useState<{
      draft: Assertion;
      by: Assertion;
    } | null>(null);
  const pickerRef = useRef<HTMLSelectElement | null>(null);
  const exampleRef = useRef<HTMLButtonElement | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);
  const importButtonRef = useRef<HTMLButtonElement | null>(null);
  const cancelImportRef = useRef<HTMLButtonElement | null>(null);
  const importVersion = useRef(0);
  const focusAfterClear = useRef(false);
  useLayoutEffect(() => {
    if (focusAfterClear.current) {
      focusAfterClear.current = false;
      pickerRef.current?.focus();
    }
  }, [test.actions.length]);
  const hintId = useId();
  const format = lab.view.fields.find((f) => f.path === test.field)?.format;
  // A blank answer is valid for first-result and text fields.
  const allowsBlank = format === "first" || format === "text";
  const hint = format && expectedHints[format];
  const describedBy =
    [hint ? hintId : undefined, expectedInvalid ? expectedErrorId : undefined]
      .filter(Boolean)
      .join(" ") || undefined;
  const position = Math.min(
    insertAt ?? test.actions.length,
    test.actions.length,
  );
  // The step the grader reads, also when the chosen one no longer exists.
  const observed = eventOffset(test.actions, test.event) + 1;
  const atLimit = test.actions.length >= MAX_ACTIONS;
  // Search steps carry request numbers, and each request arrives only once.
  const canDuplicate = lab.view.kind !== "search";
  const items = atLimit ? [] : controls(lab, test.actions.slice(0, position));
  const index = items[selection] ? selection : 0;
  const upRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const downRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const duplicateRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const removeRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const addButtonRef = useRef<HTMLButtonElement | null>(null);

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
    else if (button === "duplicate") target = duplicateRefs.current[idx];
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
    setInsertAt(null);
    setWarning("");
    setImportStatus("");
    return true;
  }
  const latestTest = useRef(test);
  useLayoutEffect(() => {
    latestTest.current = test;
    // A preview only authorizes replacing the draft that was inspected.
    if (importPreview && importPreview.draft !== test) {
      setImportPreview(null);
      setImportStatus("Import cancelled because the draft changed.");
    }
  }, [test, importPreview]);
  useLayoutEffect(() => {
    if (importPreview && importPreview.draft === test)
      cancelImportRef.current?.focus();
  }, [importPreview, test]);

  function applyImport(actions: Action[]) {
    setImportPreview(null);
    edit({ ...test, actions, value: "", event: undefined });
    setReplaced(null);
    setSelection(0);
    setInsertAt(null);
    setWarning("");
    setImportStatus(
      `Imported ${actions.length} ${actions.length === 1 ? "step" : "steps"}. Enter an expected value and submit to check.`,
    );
    expectedInputRef?.current?.focus();
  }

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const version = ++importVersion.current;
    const isCurrent = () =>
      version === importVersion.current && importRef.current === input;
    setImportPreview(null);
    setImportStatus("");
    setWarning("");
    if (file.size > MAX_IMPORT_BYTES) {
      setWarning(
        `File exceeds the ${MAX_IMPORT_BYTES / 1024} KiB import limit.`,
      );
      return;
    }
    try {
      const text = await file.text();
      if (!isCurrent()) return;
      if (latestTest.current !== test) {
        setImportStatus("Import cancelled because the draft changed.");
        return;
      }
      const actions = parseImportedCase(lab, text);
      if (test.actions.length || test.value || test.event !== undefined) {
        setImportPreview({ actions, draft: test });
      } else {
        applyImport(actions);
      }
    } catch (error) {
      if (!isCurrent()) return;
      setImportStatus("");
      setWarning(error instanceof Error ? error.message : String(error));
    }
  }

  function cancelImport() {
    setImportPreview(null);
    setImportStatus("Import cancelled. Pending draft unchanged.");
    importButtonRef.current?.focus();
  }
  function confirmImport() {
    if (!importPreview || importPreview.draft !== latestTest.current) return;
    applyImport(importPreview.actions);
  }
  function loadExample() {
    if (!replace(example)) return;
    setReplaced(
      test.actions.length && !sameSteps(test.actions, example)
        ? { draft: test, by: { ...test, actions: example } }
        : null,
    );
  }
  function restoreAccepted() {
    if (!accepted) return;
    try {
      validateActions(lab, accepted.actions);
    } catch (e) {
      setWarning(
        (e as Error).message +
          ". Keep requests in order and deliver each only once after searching.",
      );
      return;
    }
    edit({
      actions: accepted.actions.map((a) => ({ ...a })),
      field: accepted.field,
      value: accepted.value,
      event: accepted.event,
    });
    setSelection(0);
    setInsertAt(null);
    setWarning("");
    setImportStatus("");
    setReplaced(null);
  }
  // Any other change to the draft ends the offer, so an undo never loses newer work.
  const canUndo =
    replaced !== null &&
    sameSteps(test.actions, replaced.by.actions) &&
    test.event === replaced.by.event &&
    test.field === replaced.by.field &&
    test.value === replaced.by.value;
  function undoExample() {
    if (!replaced || !replace(replaced.draft.actions)) return;
    edit(replaced.draft);
    setReplaced(null);
    exampleRef.current?.focus();
  }
  function move(i: number, d: number) {
    const actions = test.actions.slice();
    const item = actions.splice(i, 1)[0];
    if (d) actions.splice(i + d, 0, item);

    let focus: FocusTarget;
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
        const button: "up" | "down" | "remove" =
          targetIndex < actions.length - 1 ? "down" : "remove";
        focus = { index: targetIndex, button };
      } else {
        focus = { index: -1, button: "picker" };
      }
    }

    if (replace(actions)) {
      setPendingFocus(focus);
    }
  }
  function duplicate(i: number) {
    const actions = test.actions.slice();
    actions.splice(i + 1, 0, actions[i]);
    // At the limit, the new step's own Duplicate control is disabled.
    const button = actions.length < MAX_ACTIONS ? "duplicate" : "up";
    if (replace(actions)) setPendingFocus({ index: i + 1, button });
  }
  return (
    <>
      <div className={s.actions}>
        <button ref={exampleRef} type="button" onClick={loadExample}>
          Load example
        </button>
        {canUndo && (
          <button type="button" onClick={undoExample}>
            Undo load example
          </button>
        )}
        <button
          type="button"
          disabled={!copy.length}
          onClick={() => replace(copy)}
        >
          Use replay
        </button>
        {accepted && (
          <button type="button" onClick={restoreAccepted}>
            Restore accepted case
          </button>
        )}
        <input
          ref={importRef}
          type="file"
          accept="application/json,.json"
          aria-label="Import test case JSON"
          hidden
          onChange={(e) => void importFile(e)}
        />
        <button
          ref={importButtonRef}
          type="button"
          onClick={() => importRef.current?.click()}
        >
          Import JSON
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
      {importPreview && importPreview.draft === test && (
        <fieldset className={s.importPreview}>
          <legend>Preview imported steps</legend>
          <p>
            {importPreview.actions.length} incoming{" "}
            {importPreview.actions.length === 1 ? "step" : "steps"}. Replacing
            will clear the pending expected value and event. Your accepted test
            will not change.
          </p>
          <ol aria-label="Incoming steps">
            {importPreview.actions.map((_, i) => (
              <li key={i}>{actionLabel(lab, importPreview.actions, i)}</li>
            ))}
          </ol>
          <div className={s.actions}>
            <button type="button" ref={cancelImportRef} onClick={cancelImport}>
              Cancel import
            </button>
            <button type="button" onClick={confirmImport}>
              Replace pending steps
            </button>
          </div>
        </fieldset>
      )}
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
            {canDuplicate && (
              <button
                type="button"
                ref={(el) => {
                  duplicateRefs.current[i] = el;
                }}
                aria-label={"Duplicate step " + (i + 1)}
                disabled={atLimit}
                onClick={() => duplicate(i)}
              >
                <Copy />
              </button>
            )}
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
      {importStatus && <p role="status">{importStatus}</p>}
      {test.actions.length > 1 && (
        <label>
          Event
          <select
            value={Math.min(
              test.event ?? test.actions.length,
              test.actions.length,
            )}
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
              {f.format === "percent" && " (%)"}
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
      {test.actions.length > 0 && (
        <p>
          <small>
            Checked after{" "}
            {test.event === undefined ? "the last step, " : "step "}
            {observed}: {actionLabel(lab, test.actions, observed - 1)}
          </small>
        </p>
      )}
    </>
  );
}
