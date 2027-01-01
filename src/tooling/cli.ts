import { resolve } from "node:path";
import { runnerImport } from "vite";

function parseArgs(args: string[]): {
  id: string;
  format: "text" | "json";
  details: boolean;
} {
  const usage = "Usage: npm run report -- <lab-id> [--json] [--details]";
  let format: "text" | "json" = "text";
  let details = false;
  const positional: string[] = [];

  for (const arg of args) {
    if (arg === "--json") format = "json";
    else if (arg === "--details") details = true;
    else if (arg.startsWith("-")) throw new Error(`Unknown flag "${arg}". ${usage}`);
    else positional.push(arg);
  }

  if (positional.length !== 1) throw new Error(usage);
  return { id: positional[0], format, details };
}

try {
  const { id, format, details } = parseArgs(process.argv.slice(2));

  // Let Vite expand the catalog's raw file glob just as it does in the audit tests.
  const { module } = await runnerImport<typeof import("./fixture-report")>(
    resolve(import.meta.dirname, "fixture-report.ts"),
  );
  const { status, output } = await module.report(id, undefined, {
    format,
    details,
  });
  if (status) console.error(output);
  else console.log(output);
  process.exitCode = status;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
