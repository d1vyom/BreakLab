import { resolve } from "node:path";
import { runnerImport } from "vite";

try {
  const args = process.argv.slice(2);
  const list = args.length === 1 && args[0] === "--list";
  if (!list && (args.length !== 1 || args[0].startsWith("-")))
    throw new Error("Usage: npm run report -- <lab-id> | --list");

  // Let Vite expand the catalog's raw file glob just as it does in the audit tests.
  const { module } = await runnerImport<typeof import("./fixture-report")>(
    resolve(import.meta.dirname, "fixture-report.ts"),
  );
  if (list) {
    console.log(module.listLabs());
  } else {
    const { status, output } = await module.report(args[0]);
    if (status) console.error(output);
    else console.log(output);
    process.exitCode = status;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
