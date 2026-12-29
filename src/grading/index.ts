import { EngineError, execute, type Json, type State } from "../runner/engine";
import {
  observe,
  same,
  validateLab,
  validateState,
  type Lab,
} from "../content";

function read(state: State, path: string, where: string) {
  return path.split(".").reduce<Json>((value, key) => {
    if (
      !value ||
      typeof value !== "object" ||
      !Object.hasOwn(value, key) ||
      key === "length"
    )
      throw new Error(
        `${where} has an invalid failure path "${path}"; it must exist in both the actual and expected state`,
      );
    return (value as State)[key];
  }, state);
}
export async function audit(input: Lab): Promise<void> {
  const lab = validateLab(input);
  const variants = [
    { id: "reference", source: lab.reference },
    { id: "original", source: lab.original },
    ...lab.candidates,
  ];
  for (const f of lab.fixtures) {
    for (const variant of variants) {
      const where = [lab.id, f.id, variant.id].join("/");
      let rows: State[];
      let event = 1;
      try {
        rows = await execute(variant.source, lab.view.initial, f.actions);
        for (const row of rows) {
          validateState(lab, row);
          event++;
        }
      } catch (cause) {
        if (!(cause instanceof Error)) throw cause;
        if (cause instanceof EngineError) event = cause.step;
        throw new Error(`${where} at event ${event}: ${cause.message}`, {
          cause,
        });
      }
      const first = rows.findIndex((row, i) => !same(row, f.expected[i]));
      const outcome =
        variant.id === "reference" ? "pass" : f.outcomes[variant.id];
      if (outcome === "pass") {
        if (first !== -1)
          throw new Error(where + " diverged at event " + (first + 1));
      } else if (
        first !== outcome.step - 1 ||
        !same(read(rows[first], outcome.path, where), outcome.value) ||
        same(read(f.expected[first], outcome.path, where), outcome.value)
      ) {
        throw new Error(where + " did not reproduce the declared failure");
      }
      if (f.id === lab.example && variant.id === "original") {
        const visible = rows.findIndex(
          (row, i) => !same(observe(lab, row), observe(lab, f.expected[i])),
        );
        if (
          visible < 0 ||
          f.actions[visible].type !== lab.target.action ||
          !lab.target.fields.some(
            (key) =>
              observe(lab, rows[visible])[key] !==
              observe(lab, f.expected[visible])[key],
          )
        ) {
          throw new Error(where + " misses the target symptom");
        }
      }
    }
  }
}
