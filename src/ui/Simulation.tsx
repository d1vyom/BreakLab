import {
  Notebook,
  Pencil,
  ShoppingCart,
  Search,
  ReceiptText,
} from "lucide-react";
import { controls, observe, receiptTotal, same, type Lab } from "../content";
import type { Action, State } from "../runner/engine";
import s from "./App.module.css";

export function actionLabel(lab: Lab, actions: Action[], i: number) {
  return (
    controls(lab, actions.slice(0, i)).find((c) => same(c.action, actions[i]))
      ?.label ?? "Invalid step"
  );
}
export function formatRupees(paise: number) {
  return "₹" + paise / 100;
}
export function Simulation({
  lab,
  actions,
  state,
  play,
  busy,
}: {
  lab: Lab;
  actions: Action[];
  state: State;
  play: (a: Action[]) => void;
  busy: boolean;
}) {
  const items: Lab["view"]["controls"] = controls(lab, actions);
  const shop = lab.view.kind === "shop";
  const fields = observe(lab, state);
  function button({ label, action }: (typeof items)[number]) {
    const selected =
      (action.type === "subtotal" && state.subtotal === action.value) ||
      (action.type === "code" && state.code === action.value);
    return (
      <button
        type="button"
        key={label}
        disabled={busy}
        onClick={() => play([...actions, action])}
        aria-pressed={
          ["subtotal", "code"].includes(String(action.type))
            ? selected
            : undefined
        }
      >
        {label}
      </button>
    );
  }
  return (
    <>
      {shop ? (
        <>
          {items
            .filter((i) => i.action.type === "add")
            .map((item) => (
              <div className={s.item} key={item.label}>
                {item.action.sku === "notebook" ? (
                  <>
                    <Notebook />
                    Notebook
                  </>
                ) : (
                  <>
                    <Pencil />
                    Pencil
                  </>
                )}
                {button(item)}
              </div>
            ))}
          <div className={s.ticket}>
            <strong>
              <ShoppingCart /> Cart
            </strong>
            {lab.view.fields.map((f) => (
              <div key={f.path}>
                {f.label} <b>{fields[f.path] ?? "—"}</b>
              </div>
            ))}
          </div>
        </>
      ) : lab.view.kind === "receipt" ? (
        <div className={s.ticket}>
          <strong>
            <ReceiptText /> Checkout
          </strong>
          <div>
            Subtotal <b>{formatRupees(Number(state.subtotal))}</b>
          </div>
          <div>
            Coupon <b>{String(state.code || "None")}</b>
          </div>
          <div>
            Discount <b>{formatRupees(Number(state.discount))}</b>
          </div>
          <div>
            Total <b>{formatRupees(receiptTotal(state))}</b>
          </div>
        </div>
      ) : (
        <div className={s.ticket}>
          <strong>
            <Search /> {String(state.query || "Search")}
          </strong>
          <div>
            Latest request <b>{String(state.latest ?? "None")}</b>
          </div>
          <div>
            Pending requests{" "}
            <b>
              {(state.pending as State[])
                .map((p) => p.query + " #" + p.id)
                .join(", ") || "None"}
            </b>
          </div>
          <div>
            Results{" "}
            {(state.results as string[]).length === 0 ? (
              <b>No results</b>
            ) : (state.results as string[]).length === 1 ? (
              <b>{(state.results as string[])[0]}</b>
            ) : (
              <details className={s.resultList}>
                <summary>{(state.results as string[]).length} results</summary>
                <ul>
                  {(state.results as string[]).map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </div>
      )}
      <div className={s.actions}>
        {items.filter((i) => i.action.type !== "add").map(button)}
        {!items.length && "20 event limit reached. Restart to try again."}
      </div>
    </>
  );
}
export function Evidence({
  lab,
  actions,
  rows,
}: {
  lab: Lab;
  actions: Action[];
  rows: State[];
}) {
  return rows.length ? (
    <ol className={s.events}>
      {rows.map((row, i) => {
        const before = observe(lab, rows[i - 1] ?? lab.view.initial),
          after = observe(lab, row);
        return (
          <li key={i}>
            <b>
              {i + 1}. {actionLabel(lab, actions, i)}
            </b>
            {lab.view.fields.map((f) => (
              <span key={f.path}>
                {f.label}{" "}
                <code>
                  {JSON.stringify(before[f.path])} →{" "}
                  {JSON.stringify(after[f.path])}
                </code>
              </span>
            ))}
          </li>
        );
      })}
    </ol>
  ) : (
    <p>Use the app to record an event. Watch how the values change here.</p>
  );
}
