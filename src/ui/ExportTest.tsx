import { useEffect, useRef, useState } from "react";
import type { Lab } from "../content";
import { exportCase } from "../grading/exportCase";
import type { Assertion } from "../grading/roles";
import s from "./App.module.css";

export function ExportTest({
  lab,
  accepted,
}: {
  lab: Lab;
  accepted: Assertion;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const running = useRef<AbortController>(null);
  useEffect(() => () => running.current?.abort(), []);

  async function download() {
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setError("");
    try {
      const data = await exportCase(lab, accepted, controller.signal);
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2) + "\n"], {
          type: "application/json",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `${lab.id}-r${lab.revision}-case.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(
        "The reference replay failed, so nothing was downloaded. " +
          (e instanceof Error ? e.message : String(e)),
      );
    }
    setBusy(false);
  }

  return (
    <>
      <p className={s.printHidden}>
        <button type="button" onClick={download} disabled={busy}>
          {busy ? "Exporting…" : "Export test case"}
        </button>
      </p>
      <p className={s.printHidden}>
        <small>
          The file has the actions and the full reference snapshots. Before
          adding it to <code>fixtures.json</code>, replace the <code>id</code>{" "}
          and write a <code>title</code> and <code>outcomes</code> for the
          original and every candidate.
        </small>
      </p>
      {error && (
        <p role="alert" className={`${s.error} ${s.printHidden}`}>
          {error}
        </p>
      )}
    </>
  );
}
