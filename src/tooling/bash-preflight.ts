import { spawnSync } from "node:child_process";

export type BashPreflightPlatform = NodeJS.Platform;

export type BashSpawnResult = {
  error?: Error & { code?: string; path?: string };
  status?: number | null;
  signal?: NodeJS.Signals | null;
  stdout?: string | null;
  stderr?: string | null;
};

export type BashSpawn = (
  command: string,
  args: string[],
  options: { encoding: "utf8"; timeout: number },
) => BashSpawnResult;

function detail(result: BashSpawnResult): string {
  if (result.error) {
    const code = result.error.code ? ` (${result.error.code})` : "";
    return `${result.error.message}${code}`;
  }
  if (result.signal) return `terminated by signal ${result.signal}`;
  if (result.status !== 0) {
    const stderr = result.stderr?.trim();
    return stderr
      ? `exit status ${result.status ?? "unknown"}: ${stderr}`
      : `exit status ${result.status ?? "unknown"}`;
  }
  return "";
}

function resolvedBash(
  platform: BashPreflightPlatform,
  spawn: BashSpawn,
): string {
  const result =
    platform === "win32"
      ? spawn("where.exe", ["bash"], { encoding: "utf8", timeout: 5_000 })
      : spawn("sh", ["-c", "command -v bash"], {
          encoding: "utf8",
          timeout: 5_000,
        });
  const lines = `${result.stdout ?? ""}${result.stderr ?? ""}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length ? lines.join(", ") : "unresolved";
}

export function bashPreflight(
  platform: BashPreflightPlatform = process.platform,
  spawn: BashSpawn = spawnSync,
): void {
  const result = spawn("bash", ["--version"], {
    encoding: "utf8",
    timeout: 5_000,
  });
  if (!result.error && result.status === 0) return;

  const check =
    platform === "win32"
      ? "where.exe bash"
      : "command -v bash && bash --version";
  const fix =
    platform === "win32"
      ? "Install Git for Windows or enable WSL, add the working Bash executable to PATH, open a new terminal, and run bash --version."
      : "Install Bash or add it to PATH, open a new terminal, and run bash --version.";
  const requirement =
    result.error?.code === "ENOENT"
      ? "Bash executable was not found on PATH"
      : "Bash executable was found but could not run successfully";

  throw new Error(
    [
      "Release-guard preflight failed.",
      `Requirement: ${requirement}; \`bash --version\` must exit successfully.`,
      `Resolved executable(s): ${resolvedBash(platform, spawn)}.`,
      `Node result: ${detail(result) || "unknown failure"}.`,
      `Check: \`${check}\`.`,
      `Fix: ${fix}`,
    ].join("\n"),
  );
}
