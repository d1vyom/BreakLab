import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

const repositoryRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const workflowPath = join(repositoryRoot, ".github", "workflows", "checks.yml");
const workflow = readFileSync(workflowPath, "utf8");
const targetSha = "target-sha";
const oldSha = "old-sha";

type Context = {
  repository: string;
  event_name: string;
  ref: string;
};

type MockState = {
  mainSha: string;
  liveSha: string;
  patchExitCode?: number;
  curlMode?: "success" | "stale";
  deploymentId?: string;
};

type CommandResult = {
  status: number | null;
  output: string;
  githubOutput: string;
};

let mockRoot: string;
let outputSequence = 0;

function stepScript(name: string): string {
  const lines = workflow.split(/\r?\n/);
  const step = lines.findIndex((line) => line === `      - name: ${name}`);
  if (step < 0) throw new Error(`Workflow step not found: ${name}`);
  const run = lines.findIndex(
    (line, index) => index > step && line === "        run: |",
  );
  if (run < 0) throw new Error(`Shell script not found for: ${name}`);
  const script: string[] = [];
  for (const line of lines.slice(run + 1)) {
    if (line.startsWith("          ")) script.push(line.slice(10));
    else if (line.trim() === "") script.push("");
    else break;
  }
  return script.join("\n");
}

function deployGuard(): string {
  const match = workflow.match(
    /\n {2}deploy:\r?\n[\s\S]*?\n {4}if: >-\r?\n([\s\S]*?)\r?\n {4}runs-on:/,
  );
  if (!match) throw new Error("Deploy job guard not found");
  return match[1]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .join(" ")
    .replace(/\s+/g, " ");
}

function jobSection(name: string): string {
  const start = workflow.indexOf(`\n  ${name}:`);
  if (start < 0) throw new Error(`Job not found: ${name}`);
  const lines = workflow.slice(start + 1).split(/\r?\n/);
  const section = [lines[0]];
  for (const line of lines.slice(1)) {
    if (/^\x20{2}\S[^:]*:/.test(line)) break;
    section.push(line);
  }
  return section.join("\n");
}

function permissions(scope: string, indent: number): Record<string, string> {
  const prefix = " ".repeat(indent);
  const childPrefix = " ".repeat(indent + 2);
  const lines = scope.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `${prefix}permissions:`);
  if (start < 0) return {};

  const result: Record<string, string> = {};
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith(childPrefix)) break;
    const match = line.match(/^\s{2,}([a-z-]+):\s*([^\s#]+)/);
    if (!match) break;
    result[match[1]] = match[2];
  }
  return result;
}

// This interprets the equality terms read from the workflow; it does not copy
// the repository, event, or ref values into a second guard implementation.
function workflowAllows(context: Context): boolean {
  const terms = deployGuard().split("&&").map((term) => term.trim());
  return terms.every((term) => {
    const match = term.match(/^github\.([a-z_]+)\s*==\s*'([^']*)'$/);
    if (!match) throw new Error(`Unsupported deploy guard term: ${term}`);
    return context[match[1] as keyof Context] === match[2];
  });
}

function writeMockCommands(): void {
  const gh = `#!/usr/bin/env bash
set -euo pipefail
printf 'gh' >> "$MOCK_GH_LOG"
printf ' %q' "$@" >> "$MOCK_GH_LOG"
printf '\\n' >> "$MOCK_GH_LOG"
api_root="repos/$GITHUB_REPOSITORY/git"
repo_root="repos/$GITHUB_REPOSITORY"
fail() {
  echo "mock gh: $*" >&2
  exit 2
}
[[ "$#" -ge 2 && "$1" == "api" ]] || fail "unexpected command"

if [[ "$2" == "$api_root/ref/heads/main" ]]; then
  [[ "$#" -eq 4 && "$3" == "--jq" && "$4" == ".object.sha" ]] || \
    fail "main ref lookup must request .object.sha"
  printf '%s\\n' "$MOCK_MAIN_SHA"
  exit 0
fi
if [[ "$2" == "$api_root/ref/heads/production" ]]; then
  [[ "$#" -eq 4 && "$3" == "--jq" && "$4" == ".object.sha" ]] || \
    fail "production ref lookup must request .object.sha"
  if [[ -f "$MOCK_LIVE_FILE" ]]; then cat "$MOCK_LIVE_FILE"; else printf '%s\\n' "$MOCK_LIVE_SHA"; fi
  exit 0
fi
if [[ "$2" == "--method" && "$3" == "PATCH" ]]; then
  [[ "$#" -eq 9 && "$4" == "$api_root/refs/heads/production" && \
    "$5" == "-f" && "$6" == "sha=$GITHUB_SHA" && \
    "$7" == "-F" && "$8" == "force=false" && "$9" == "--silent" ]] || \
    fail "PATCH must target production with sha and force=false"
  if [[ "$MOCK_PATCH_EXIT_CODE" != "0" ]]; then
    echo "mock PATCH rejected" >&2
    exit "$MOCK_PATCH_EXIT_CODE"
  fi
  printf '%s\\n' "$GITHUB_SHA" > "$MOCK_LIVE_FILE"
  exit 0
fi
if [[ "$2" == "--method" && "$3" == "GET" && "$4" == "$repo_root/deployments" ]]; then
  [[ "$#" -eq 12 && "$5" == "-f" && "$6" == "sha=$GITHUB_SHA" && \
    "$7" == "-f" && "$8" == "environment=production" && \
    "$9" == "-f" && "\${10}" == "task=deploy:vercel" && \
    "\${11}" == "--jq" && "\${12}" == ".[0].id // empty" ]] || \
    fail "deployment lookup must filter sha, environment and task"
  if [[ -n "$MOCK_DEPLOYMENT_ID" ]]; then printf '%s\\n' "$MOCK_DEPLOYMENT_ID"; fi
  exit 0
fi
if [[ "$2" == "--method" && "$3" == "POST" && "$4" == "$repo_root/deployments" ]]; then
  [[ "$#" -eq 20 && "$5" == "-f" && "$6" == "ref=$GITHUB_SHA" && \
    "$7" == "-f" && "$8" == "task=deploy:vercel" && \
    "$9" == "-f" && "\${10}" == "environment=production" && \
    "\${11}" == "-f" && "\${12}" == "description=Verified Vercel production deployment" && \
    "\${13}" == "-F" && "\${14}" == "auto_merge=false" && \
    "\${15}" == "-F" && "\${16}" == "required_contexts[]" && \
    "\${17}" == "-F" && "\${18}" == "production_environment=true" && \
    "\${19}" == "--jq" && "\${20}" == ".id" ]] || \
    fail "deployment creation has unexpected arguments"
  if [[ -n "$MOCK_DEPLOYMENT_ID" ]]; then
    printf '%s\\n' "$MOCK_DEPLOYMENT_ID"
  else
    printf '%s\\n' "created-deployment"
  fi
  exit 0
fi
if [[ "$2" == "--method" && "$3" == "POST" && \
      "$4" == "$repo_root/deployments/"*"/statuses" ]]; then
  [[ "$#" -eq 13 && "$5" == "-f" && "$6" == "state=success" && \
    "$7" == "-f" && "$8" == "environment_url=https://breaklab-three.vercel.app/" && \
    "$9" == "-f" && "\${10}" == "log_url=$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID" && \
    "\${11}" == "-f" && "\${12}" == "description=Vercel is serving the verified commit" && \
    "\${13}" == "--silent" ]] || fail "deployment status has unexpected arguments"
  exit 0
fi
fail "unrecognised request"
`;
  const curl = `#!/usr/bin/env bash
set -euo pipefail
printf 'curl' >> "$MOCK_CURL_LOG"
printf ' %q' "$@" >> "$MOCK_CURL_LOG"
printf '\\n' >> "$MOCK_CURL_LOG"
if [[ "$MOCK_CURL_MODE" == "success" ]]; then printf '%s\\n' "$GITHUB_SHA"; else printf '%s\\n' "stale-live-sha"; fi
`;
  const sleep = `#!/usr/bin/env bash
printf 'sleep %s\\n' "$*" >> "$MOCK_SLEEP_LOG"
`;
  for (const [name, contents] of [
    ["gh", gh],
    ["curl", curl],
    ["sleep", sleep],
  ] as const) {
    const path = join(mockRoot, name);
    writeFileSync(path, contents);
    chmodSync(path, 0o755);
  }
  writeFileSync(
    join(mockRoot, "bash-env"),
    'curl() { printf "curl" >> "$MOCK_CURL_LOG"; printf " %q" "$@" >> "$MOCK_CURL_LOG"; printf "\\n" >> "$MOCK_CURL_LOG"; if [[ "$MOCK_CURL_MODE" == "success" ]]; then printf "%s\\n" "$GITHUB_SHA"; else printf "stale-live-sha\\n"; fi; }\n' +
      'sleep() { printf "sleep %s\\n" "$*" >> "$MOCK_SLEEP_LOG"; }\n',
  );
}

function clearMockLogs(): void {
  for (const name of ["gh.log", "curl.log", "sleep.log", "github-output"]) {
    writeFileSync(join(mockRoot, name), "");
  }
  outputSequence = 0;
  rmSync(join(mockRoot, "live-sha"), { force: true });
}

function runShell(script: string, state: MockState): CommandResult {
  const outputPath = join(mockRoot, `github-output-${outputSequence++}`);
  writeFileSync(outputPath, "");
  const delimiter = process.platform === "win32" ? ";" : ":";
  const env = {
    ...process.env,
    PATH: `${mockRoot}${delimiter}${process.env.PATH ?? ""}`,
    GITHUB_REPOSITORY: "d1vyom/BreakLab",
    GITHUB_SHA: targetSha,
    GITHUB_OUTPUT: outputPath,
    GITHUB_SERVER_URL: "https://github.com",
    GITHUB_RUN_ID: "12345",
    BASH_ENV: join(mockRoot, "bash-env"),
    MOCK_GH_LOG: join(mockRoot, "gh.log"),
    MOCK_CURL_LOG: join(mockRoot, "curl.log"),
    MOCK_SLEEP_LOG: join(mockRoot, "sleep.log"),
    MOCK_LIVE_FILE: join(mockRoot, "live-sha"),
    MOCK_MAIN_SHA: state.mainSha,
    MOCK_LIVE_SHA: state.liveSha,
    MOCK_PATCH_EXIT_CODE: String(state.patchExitCode ?? 0),
    MOCK_CURL_MODE: state.curlMode ?? "success",
    MOCK_DEPLOYMENT_ID: state.deploymentId ?? "",
  };
  const result = spawnSync(
    "bash",
    ["-e", "-u", "-o", "pipefail", "-c", script],
    { env, encoding: "utf8" },
  );
  return {
    status: result.status,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}${result.error ?? ""}`,
    githubOutput: readFileSync(outputPath, "utf8"),
  };
}

function mockLog(name: string): string {
  return readFileSync(join(mockRoot, name), "utf8");
}

function mockCalls(): string[] {
  const log = mockLog("gh.log").trim();
  return log ? log.split(/\r?\n/) : [];
}

function runPromotion(context: Context, state: MockState): CommandResult | null {
  if (!workflowAllows(context)) return null;
  return runShell(stepScript("Advance production to the tested commit"), state);
}

beforeAll(() => {
  execFileSync("bash", ["--version"], { stdio: "ignore" });
  mockRoot = mkdtempSync(join(tmpdir(), "breaklab-release-"));
  for (const name of ["gh.log", "curl.log", "sleep.log", "github-output"]) {
    writeFileSync(join(mockRoot, name), "");
  }
  writeMockCommands();
});

beforeEach(clearMockLogs);

afterAll(() => {
  if (mockRoot) rmSync(mockRoot, { recursive: true, force: true });
});

describe("production promotion workflow guards", () => {
  it("keeps deploy checkout-free and scopes permissions to the deploy job", () => {
    const deploy = workflow.slice(workflow.indexOf("\n  deploy:"));
    expect(deploy).not.toMatch(/actions\/checkout|setup-node|npm (ci|install)/);
    const needs = deploy.match(/^\x20{4}needs:\s*\[([^\]]+)\]\s*$/m);
    expect(needs?.[1].split(",").map((dependency) => dependency.trim())).toEqual([
      "validate",
      "browser",
    ]);
    expect(permissions(workflow, 0)).toEqual({ contents: "read" });
    expect(permissions(jobSection("deploy"), 4)).toEqual({
      contents: "write",
      deployments: "write",
    });
    for (const name of ["validate", "browser"]) {
      const effective = {
        ...permissions(workflow, 0),
        ...permissions(jobSection(name), 4),
      };
      expect(Object.values(effective).filter((value) => value === "write")).toEqual([]);
    }
    expect(deploy).toContain("- name: Record verified deployment on GitHub");
    expect(deploy).toContain("if: steps.verify.outcome == 'success'");
  });

  it.each([
    ["a pull request", "pull_request", "refs/heads/main", "d1vyom/BreakLab"],
    ["a feature push", "push", "refs/heads/feature/release-tests", "d1vyom/BreakLab"],
    ["a fork push", "push", "refs/heads/main", "someone-else/BreakLab"],
  ])("does not run promotion for %s", (_name, event_name, ref, repository) => {
    const result = runPromotion(
      { event_name, ref, repository },
      { mainSha: targetSha, liveSha: oldSha },
    );
    expect(result).toBeNull();
    expect(mockLog("gh.log")).toBe("");
  });

  it("fast-forwards current main once without force and requests verification", () => {
    const result = runPromotion(
      {
        event_name: "push",
        ref: "refs/heads/main",
        repository: "d1vyom/BreakLab",
      },
      { mainSha: targetSha, liveSha: oldSha },
    );

    expect(result?.status).toBe(0);
    expect(result?.githubOutput).toBe("verify=true\n");
    const log = mockLog("gh.log");
    expect(log.match(/--method PATCH/g)).toHaveLength(1);
    expect(log).toContain("-f sha=target-sha");
    expect(log).toContain("-F force=false");
  });

  it("leaves production alone when main was superseded", () => {
    const result = runPromotion(
      {
        event_name: "push",
        ref: "refs/heads/main",
        repository: "d1vyom/BreakLab",
      },
      { mainSha: "newer-main-sha", liveSha: oldSha },
    );

    expect(result?.status).toBe(0);
    expect(result?.output).toContain("Skipping superseded commit target-sha");
    expect(result?.githubOutput).toBe("");
    expect(mockLog("gh.log")).toContain("ref/heads/main");
    expect(mockLog("gh.log")).not.toContain("ref/heads/production");
    expect(mockLog("gh.log")).not.toContain("--method PATCH");
  });

  it("skips an already-current production ref on a rerun but still verifies the live SHA", () => {
    const firstRun = runPromotion(
      {
        event_name: "push",
        ref: "refs/heads/main",
        repository: "d1vyom/BreakLab",
      },
      { mainSha: targetSha, liveSha: oldSha },
    );
    const rerun = runPromotion(
      {
        event_name: "push",
        ref: "refs/heads/main",
        repository: "d1vyom/BreakLab",
      },
      { mainSha: targetSha, liveSha: targetSha },
    );
    const verification = runShell(
      stepScript("Verify live deployment"),
      { mainSha: targetSha, liveSha: targetSha, curlMode: "success" },
    );

    expect(firstRun?.status).toBe(0);
    expect(rerun?.status).toBe(0);
    expect(firstRun?.githubOutput).toBe("verify=true\n");
    expect(rerun?.githubOutput).toBe("verify=true\n");
    expect(verification.status).toBe(0);
    expect(mockLog("gh.log").match(/--method PATCH/g)).toHaveLength(1);
    expect(mockLog("curl.log")).toContain("version.txt");
    expect(mockLog("curl.log")).toContain("commit=target-sha");
    expect(mockLog("sleep.log")).toBe("");
  });

  it("fails visibly when GitHub rejects the production update", () => {
    const result = runPromotion(
      {
        event_name: "push",
        ref: "refs/heads/main",
        repository: "d1vyom/BreakLab",
      },
      { mainSha: targetSha, liveSha: oldSha, patchExitCode: 1 },
    );

    expect(result?.status).not.toBe(0);
    expect(result?.githubOutput).toBe("");
    expect(result?.output).toContain("mock PATCH rejected");
  });

  it("fails visibly after mocked Vercel responses stay on a stale SHA", () => {
    const result = runShell(
      stepScript("Verify live deployment"),
      { mainSha: targetSha, liveSha: targetSha, curlMode: "stale" },
    );

    expect(result.status).not.toBe(0);
    expect(result.output).toContain(
      "::error::The public site did not serve target-sha",
    );
    expect(mockLog("curl.log").trim().split(/\r?\n/)).toHaveLength(40);
    expect(mockLog("sleep.log").trim().split(/\r?\n/)).toHaveLength(40);
  });

  it("skips the deployment record when production moved after verification", () => {
    const script = stepScript("Record verified deployment on GitHub");
    const result = runShell(
      script,
      { mainSha: targetSha, liveSha: oldSha },
    );

    expect(result.status).toBe(0);
    expect(result.output).toContain(
      "Skipping deployment record for superseded commit target-sha",
    );
    expect(mockCalls().some((call) => call.includes("/deployments"))).toBe(
      false,
    );
  });

  it("reuses an existing deployment and records its verified success status", () => {
    const script = stepScript("Record verified deployment on GitHub");
    const result = runShell(
      script,
      {
        mainSha: targetSha,
        liveSha: targetSha,
        deploymentId: "existing-deployment",
      },
    );
    const calls = mockCalls();

    expect(result.status).toBe(0);
    expect(
      calls.filter(
        (call) => call.includes("--method GET") && call.includes("/deployments"),
      ),
    ).toHaveLength(1);
    expect(
      calls.filter(
        (call) =>
          call.includes("--method POST") &&
          call.includes("/deployments/existing-deployment/statuses"),
      ),
    ).toHaveLength(1);
    expect(
      calls.filter(
        (call) =>
          call.includes("--method POST") &&
          call.includes("/deployments") &&
          !call.includes("/statuses"),
      ),
    ).toHaveLength(0);
    expect(calls.at(-1)).toContain("-f state=success");
    expect(calls.at(-1)).toContain("environment_url=https://breaklab-three.vercel.app/");
    expect(calls.at(-1)).toContain(
      "log_url=https://github.com/d1vyom/BreakLab/actions/runs/12345",
    );
  });

  it("creates a deployment when no matching record exists before recording success", () => {
    const result = runShell(
      stepScript("Record verified deployment on GitHub"),
      { mainSha: targetSha, liveSha: targetSha },
    );
    const calls = mockCalls();

    expect(result.status).toBe(0);
    expect(
      calls.filter(
        (call) => call.includes("--method GET") && call.includes("/deployments"),
      ),
    ).toHaveLength(1);
    const create = calls.find(
      (call) =>
        call.includes("--method POST") &&
        call.includes("/deployments") &&
        !call.includes("/statuses"),
    );
    expect(create).toBeDefined();
    expect(create).toContain("-f ref=target-sha");
    expect(create).toContain("-F auto_merge=false");
    expect(create).toContain("-F production_environment=true");
    expect(
      calls.filter(
        (call) =>
          call.includes("--method POST") &&
          call.includes("/deployments/created-deployment/statuses"),
      ),
    ).toHaveLength(1);
  });
});

describe("release version build asset", () => {
  const viteBin = join(repositoryRoot, "node_modules", "vite", "bin", "vite.js");
  const syntheticSha = "0123456789abcdef0123456789abcdef01234567";

  function runIsolatedBuild(commitSha?: string) {
    const outDir = mkdtempSync(join(tmpdir(), "breaklab-version-"));
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "production" };
    if (commitSha === undefined) delete env.VERCEL_GIT_COMMIT_SHA;
    else env.VERCEL_GIT_COMMIT_SHA = commitSha;

    try {
      const result = spawnSync(
        process.execPath,
        [viteBin, "build", "--outDir", outDir, "--emptyOutDir"],
        { cwd: repositoryRoot, env, encoding: "utf8", timeout: 30_000 },
      );
      const versionPath = join(outDir, "version.txt");
      return {
        status: result.status,
        output: `${result.stdout ?? ""}${result.stderr ?? ""}${result.error ?? ""}`,
        hasIndex: existsSync(join(outDir, "index.html")),
        version: existsSync(versionPath)
          ? readFileSync(versionPath, "utf8")
          : null,
      };
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }

  it("emits version.txt with the exact VERCEL_GIT_COMMIT_SHA", () => {
    const build = runIsolatedBuild(syntheticSha);
    expect(build.status, build.output).toBe(0);
    expect(build.hasIndex).toBe(true);
    expect(build.version).toBe(syntheticSha);
  }, 30_000);

  it("omits version.txt when VERCEL_GIT_COMMIT_SHA is unset", () => {
    const build = runIsolatedBuild();
    expect(build.status, build.output).toBe(0);
    expect(build.hasIndex).toBe(true);
    expect(build.version).toBeNull();
  }, 30_000);
});
