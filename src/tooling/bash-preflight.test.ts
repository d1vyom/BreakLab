import { describe, expect, it } from "vitest";
import { bashPreflight, type BashSpawnResult } from "./bash-preflight";

describe("Bash preflight diagnostics", () => {
  it("accepts a working Bash executable", () => {
    expect(() =>
      bashPreflight("linux", (command, args) => {
        expect(command).toBe("bash");
        expect(args).toEqual(["--version"]);
        return { status: 0, stdout: "GNU bash, version 5.2\n" };
      }),
    ).not.toThrow();
  });

  it("reports a missing Bash executable and the commands to inspect it", () => {
    const runner = (command: string): BashSpawnResult => {
      if (command === "bash") {
        return {
          error: Object.assign(new Error("spawn bash ENOENT"), {
            code: "ENOENT",
            path: "bash",
          }),
        };
      }
      if (command === "where.exe") return { status: 1, stdout: "" };
      return { status: 0 };
    };

    expect(() => bashPreflight("win32", runner)).toThrow(
      /Bash executable was not found on PATH[\s\S]*where\.exe bash[\s\S]*Git for Windows/,
    );
  });

  it("identifies a resolved but unusable Bash executable", () => {
    const runner = (command: string): BashSpawnResult => {
      if (command === "bash") {
        return { status: 1, stderr: "WSL executable is unavailable" };
      }
      if (command === "where.exe") {
        return {
          status: 0,
          stdout:
            "C:\\Windows\\System32\\bash.exe\r\nC:\\Program Files\\Git\\bin\\bash.exe\r\n",
        };
      }
      return { status: 0 };
    };

    expect(() => bashPreflight("win32", runner)).toThrow(
      /could not run successfully[\s\S]*C:\\Windows\\System32\\bash\.exe[\s\S]*C:\\Program Files\\Git\\bin\\bash\.exe[\s\S]*exit status 1: WSL executable is unavailable/,
    );
  });

  it("provides a Unix PATH check for an unusable Bash", () => {
    const runner = (command: string): BashSpawnResult => {
      if (command === "bash") return { status: 127, stderr: "bash: not found" };
      if (command === "sh") return { status: 0, stdout: "/usr/bin/bash\n" };
      return { status: 0 };
    };

    expect(() => bashPreflight("linux", runner)).toThrow(
      /could not run successfully[\s\S]*\/usr\/bin\/bash[\s\S]*command -v bash && bash --version/,
    );
  });
});
