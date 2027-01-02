import { resolve } from "node:path";
import { runnerImport } from "vite";

try {
  // Vite expands the raw file glob of the catalog, as it does for the report.
  const { module } = await runnerImport<typeof import("./compare-labs")>(
    resolve(import.meta.dirname, "compare-labs.ts"),
  );
  console.log(module.compareFolders(process.argv.slice(2)));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
