import { resolve } from "node:path";
import { runnerImport } from "vite";

function parseArgs(args: string[]): {
  target: string;
  folder: boolean;
  format: "text" | "json";
} {
  const usage = "Usage: npm run report -- <lab-id> [--json] | --folder <path> [--json]";
  let format: "text" | "json" = "text";
  let folder = false;
  const positional: string[] = [];

  for (const arg of args) {
    if (arg === "--json") format = "json";
    else if (arg === "--folder") folder = true;
    else if (arg.startsWith("-")) throw new Error(`Unknown flag "${arg}". ${usage}`);
    else positional.push(arg);
  }

  if (positional.length !== 1) throw new Error(usage);
  return { target: positional[0], folder, format };
}

try {
  const { target, folder, format } = parseArgs(process.argv.slice(2));

  // Let Vite expand the catalog's raw file glob just as it does in the audit tests.
  const { module } = await runnerImport<typeof import("./fixture-report")>(
    resolve(import.meta.dirname, "fixture-report.ts"),
  );
  const { status, output } = folder
    ? await module.reportFolder(target, { format })
    : await module.report(target, undefined, { format });
  if (status) console.error(output);
  else console.log(output);
  process.exitCode = status;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
