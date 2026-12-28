import { getQuickJS } from "quickjs-emscripten";

export type Json = string | number | boolean | null | Json[] | State;
export type State = { [key: string]: Json };
export type Action = State;
export type FailureKind =
  "syntax" | "runtime" | "invalid-state" | "resource" | "load";

const messages = {
  syntax: "Check the JavaScript syntax.",
  runtime: "Check that step(state, action) runs without throwing.",
  "invalid-state": "Return a plain JSON object with finite values.",
  resource: "Execution exceeded a size, memory or time limit.",
  load: "The JavaScript interpreter could not start.",
};

export class EngineError extends Error {
  constructor(
    public readonly kind: FailureKind,
    public readonly step: number,
    message?: string,
  ) {
    super(message ?? messages[kind]);
  }
}

export async function warmup(): Promise<void> {
  try {
    await getQuickJS();
  } catch {
    throw new EngineError("load", 1);
  }
}

// Runs entirely inside QuickJS. Compile in the guest global scope so learner
// code cannot access the serializer closure. Capture intrinsics before use.
const guest = String.raw`(source, state, action, limit) => {
  delete globalThis.Date
  delete Math.random
  delete globalThis.Proxy
  const { stringify } = JSON,
    { isArray } = Array,
    { isFinite } = Number
  const { getPrototypeOf, getOwnPropertyDescriptor, hasOwn, prototype } = Object
  const { ownKeys } = Reflect
  const internal = InternalError.prototype
  const isResource = (e) =>
    e && typeof e === "object" && getPrototypeOf(e) === internal
  const syntax = SyntaxError.prototype
  let result
  try {
    const run = (0, eval)('"use strict";\n' + source + "\n;step")
    result = run(state, action)
  } catch (e) {
    if (isResource(e)) return "resource"
    return e && typeof e === "object" && getPrototypeOf(e) === syntax
      ? "syntax"
      : "runtime"
  }

  // Validate each property before encoding. Don't invoke getters, toJSON,
  // or inherited methods on learner-controlled objects.
  let out = ""
  function write(s) {
    if (out.length + s.length > limit) throw "resource"
    out += s
  }
  function encode(v, depth) {
    if (depth > 24) throw "invalid-state"
    if (
      v === null ||
      typeof v === "boolean" ||
      isFinite(v) ||
      typeof v === "string"
    ) {
      if (typeof v === "string" && v.length > limit) throw "resource"
      write(stringify(v))
      return
    }
    if (typeof v !== "object") throw "invalid-state"
    const array = isArray(v)
    if (!array && getPrototypeOf(v) !== prototype && getPrototypeOf(v) !== null)
      throw "invalid-state"
    const keys = ownKeys(v)
    if (array && keys.length !== v.length + 1) throw "invalid-state"
    write(array ? "[" : "{")
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]
      if (array && key === "length") continue
      if (
        typeof key !== "string" ||
        key === "__proto__" ||
        key === "prototype" ||
        key === "constructor" ||
        (array && key !== "" + i)
      )
        throw "invalid-state"
      const prop = getOwnPropertyDescriptor(v, key)
      if (!prop.enumerable || !hasOwn(prop, "value")) throw "invalid-state"
      if (i) write(",")
      if (!array) {
        write(stringify(key))
        write(":")
      }
      encode(prop.value, depth + 1)
    }
    write(array ? "]" : "}")
  }
  try {
    if (!result || typeof result !== "object" || isArray(result))
      return "invalid-state"
    encode(result, 0)
    return out
  } catch (e) {
    return e === "resource" || isResource(e) ? "resource" : "invalid-state"
  }
}
`;

const bytes = (s: string) => new TextEncoder().encode(s).length;

export async function execute(
  source: string,
  initial: State,
  actions: Action[],
): Promise<State[]> {
  if (
    typeof source !== "string" ||
    source.length > 16384 ||
    bytes(source) > 16384 ||
    actions.length > 20
  )
    throw new EngineError("resource", 1);
  await warmup();
  const module = await getQuickJS();
  const deadline = performance.now() + 250;
  const expired = () => performance.now() >= deadline;
  const trace: State[] = [];
  let remaining = 65536 - 2; // Opening and closing trace brackets.
  let state = initial;
  for (const [index, action] of actions.entries()) {
    if (index > 0) remaining -= 1; // Comma before this snapshot.
    const step = index + 1;
    const vm = module.newContext();
    try {
      vm.runtime.setMemoryLimit(16 * 1024 * 1024);
      vm.runtime.setMaxStackSize(512 * 1024);
      vm.runtime.setInterruptHandler(expired);
      const args = [source, state, action, remaining].map(
        (v) => "JSON.parse(" + JSON.stringify(JSON.stringify(v)) + ")",
      );
      const result = vm.evalCode(
        "(" + guest + ")(" + args.join(",") + ")",
        "lab.js",
        { type: "global" },
      );
      if (result.error) {
        result.error.dispose();
        throw new EngineError("resource", step);
      }
      const output = result.value.consume((handle) => vm.getString(handle));
      remaining -= bytes(output);
      if (expired() || remaining < 0 || output === "resource")
        throw new EngineError("resource", step);
      if (output === "runtime" || output === "syntax")
        throw new EngineError(output, step);
      if (!output.startsWith("{")) throw new EngineError("invalid-state", step);
      state = JSON.parse(output);
      trace.push(state);
    } finally {
      vm.dispose();
    }
  }
  return trace;
}
