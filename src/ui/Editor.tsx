import { useEffect, useRef, type RefObject } from "react";
import CodeMirror, { EditorView, EditorState } from "@uiw/react-codemirror";
import { javascript } from "@codemirror/lang-javascript";
import { fitsSource } from "../session";

export type DraftSelection = { anchor: number; head: number };

const extensions = [
  javascript(),
  EditorView.lineWrapping,
  EditorView.contentAttributes.of({ "aria-label": "JavaScript draft" }),
];

function clampOffset(text: string, offset: number) {
  const clamped = Math.max(0, Math.min(offset, text.length));
  // Avoid splitting a UTF-16 surrogate pair if clamping against a shorter doc.
  if (
    clamped > 0 &&
    clamped < text.length &&
    text.charCodeAt(clamped - 1) >= 0xd800 &&
    text.charCodeAt(clamped - 1) <= 0xdbff &&
    text.charCodeAt(clamped) >= 0xdc00 &&
    text.charCodeAt(clamped) <= 0xdfff
  ) {
    return clamped - 1;
  }
  return clamped;
}

export function readEditorSelection(view: EditorView): DraftSelection {
  const { anchor, head } = view.state.selection.main;
  return { anchor, head };
}

export function restoreEditorSelection(
  view: EditorView,
  selection: DraftSelection,
  focus = true,
) {
  const text = view.state.doc.toString();
  const anchor = clampOffset(text, selection.anchor);
  const head = clampOffset(text, selection.head);
  view.dispatch({ selection: { anchor, head }, scrollIntoView: focus });
  if (focus) view.focus();
}

function shouldRestoreFocus(
  view: EditorView,
  focusOrigin?: Element | null,
) {
  const active = document.activeElement;
  return (
    !active ||
    active === document.body ||
    active === document.documentElement ||
    active === focusOrigin ||
    view.dom.contains(active)
  );
}

export default function Editor({
  value,
  onChange,
  onLimit,
  selectionRef,
  captureSelectionRef,
  focusOriginRef,
  onReady,
  onUnmount,
}: {
  value: string;
  onChange: (s: string) => void;
  onLimit: () => void;
  selectionRef?: RefObject<DraftSelection | null>;
  captureSelectionRef?: RefObject<(() => DraftSelection | null) | null>;
  focusOriginRef?: RefObject<Element | null>;
  onReady?: () => void;
  onUnmount?: () => void;
}) {
  const pendingSelectionRef = useRef(selectionRef?.current ?? null);
  const pendingFocusOriginRef = useRef(focusOriginRef?.current ?? null);
  useEffect(() => {
    if (selectionRef) selectionRef.current = null;
    if (focusOriginRef) focusOriginRef.current = null;
  }, [selectionRef, focusOriginRef]);
  useEffect(() => {
    return () => {
      if (captureSelectionRef) captureSelectionRef.current = null;
      onUnmount?.();
    };
  }, [captureSelectionRef, onUnmount]);
  return (
    <CodeMirror
      indentWithTab={false}
      value={value}
      onChange={onChange}
      onCreateEditor={(view) => {
        if (captureSelectionRef) {
          captureSelectionRef.current = () => readEditorSelection(view);
        }
        if (pendingSelectionRef.current) {
          restoreEditorSelection(
            view,
            pendingSelectionRef.current,
            shouldRestoreFocus(view, pendingFocusOriginRef.current),
          );
        }
        onReady?.();
      }}
      extensions={[
        ...extensions,
        EditorState.changeFilter.of((t) => {
          if (!t.docChanged || fitsSource(t.newDoc.toString())) return true;
          queueMicrotask(onLimit);
          return false;
        }),
      ]}
    />
  );
}
