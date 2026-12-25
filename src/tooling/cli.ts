import { resolve } from "node:path";
import { runnerImport } from "vite";

try {
  if (process.argv.length !== 3)
    throw new Error("Usage: npm run report -- <lab-id>");

  // Let Vite expand the catalog's raw file glob just as it does in the audit tests.
  const { module } = await runnerImport<typeof import("./fixture-report")>(
    resolve(import.meta.dirname, "fixture-report.ts"),
  );
  const { status, output } = await module.report(process.argv[2]);
  if (status) console.error(output);
  else console.log(output);
  process.exitCode = status;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
