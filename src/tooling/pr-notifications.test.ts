import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { githubApi, notify, type GitHub } from "./pr-notifications";

const head = {
  sha: "head-1",
  ref: "patch",
  repo: { id: 123, owner: { login: "learner" } },
};
const pr = {
  number: 42,
  state: "open",
  user: { login: "learner" },
  head,
  base: { sha: "base-1", ref: "main" },
  mergeable: true,
};
const run = {
  id: 100,
  workflow_id: 10,
  event: "pull_request",
  conclusion: "failure",
  status: "completed",
  run_attempt: 1,
  head_sha: head.sha,
  head_branch: head.ref,
  head_repository: head.repo,
  pull_requests: [{ number: pr.number }],
};
const merged = vi.fn(async () => {});

function setup() {
  const get = vi.fn(async (path: string): Promise<unknown> => {
    if (path.startsWith("actions/workflows/10/runs?"))
      return { workflow_runs: [run] };
    if (path.startsWith("pulls?")) return [pr];
    if (path === "pulls/42") return pr;
    if (path.startsWith("issues/42/comments?")) return [];
    throw Error("Unexpected read: " + path);
  });
  const comment = vi.fn<GitHub["comment"]>().mockResolvedValue(undefined);
  const editComment = vi
    .fn<GitHub["editComment"]>()
    .mockResolvedValue(undefined);
  return {
    api: { get, comment, editComment } as GitHub,
    get,
    comment,
    editComment,
  };
}

describe("failed pull request checks", () => {
  it.each(["failure", "timed_out"])(
    "mentions the author with the requested message for %s",
    async (conclusion) => {
      const { api, get, comment } = setup();
      const current = { ...run, conclusion };
      get.mockResolvedValueOnce({ workflow_runs: [current] });
      await notify("workflow_run", { workflow_run: current }, api, merged);
      expect(comment).toHaveBeenCalledOnce();
      expect(comment.mock.calls[0][0]).toBe(42);
      expect(comment.mock.calls[0][1]).toBe(
        "@learner CI checks are failing, please fix them!\n\n" +
          "[See the failed Checks run](https://github.com/d1vyom/BreakLab/actions/runs/100/attempts/1).\n\n" +
          "<!-- breaklab-pr-notification:ci:head-1 -->",
      );
    },
  );

  it("links the failed attempt after a rerun", async () => {
    const { api, get, comment } = setup();
    const rerun = { ...run, run_attempt: 3 };
    get.mockResolvedValueOnce({ workflow_runs: [rerun] });
    await notify("workflow_run", { workflow_run: rerun }, api, merged);
    expect(comment.mock.calls[0][1]).toContain("/actions/runs/100/attempts/3)");
  });

  it("does not repeat a notification posted before it had a link", async () => {
    const { api, get, comment } = setup();
    get
      .mockResolvedValueOnce({ workflow_runs: [run] })
      .mockResolvedValueOnce(pr)
      .mockResolvedValueOnce([
        {
          body: "@learner CI checks are failing, please fix them!\n\n<!-- breaklab-pr-notification:ci:head-1 -->",
          user: { login: "github-actions[bot]" },
        },
      ]);
    await notify("workflow_run", { workflow_run: run }, api, merged);
    expect(comment).not.toHaveBeenCalled();
  });

  it("finds a fork PR by head repository, branch and commit when the run has no links", async () => {
    const { api, comment } = setup();
    await notify(
      "workflow_run",
      { workflow_run: { ...run, pull_requests: [] } },
      api,
      merged,
    );
    expect(comment).toHaveBeenCalledWith(
      42,
      expect.stringContaining("@learner CI checks"),
    );
  });

  it("ignores an unlinked stale fork run when the PR branch moved to a newer commit", async () => {
    const staleRun = {
      ...run,
      pull_requests: [],
      head_sha: "old-head",
    };
    const { api, get, comment } = setup();
    get.mockImplementation(async (path: string) => {
      if (path.startsWith("actions/workflows/10/runs?")) {
        return { workflow_runs: [staleRun] };
      }
      if (path.startsWith("pulls?")) {
        return [pr];
      }
      if (path === "pulls/42") {
        return pr;
      }
      if (path.startsWith("issues/42/comments?")) return [];
      throw Error("Unexpected read: " + path);
    });
    await notify("workflow_run", { workflow_run: staleRun }, api, merged);
    expect(comment).not.toHaveBeenCalled();

    // Even if the branch list still held the old SHA, re-fetching pulls/42 rejects the moved head.
    const movedRun = { ...run, pull_requests: [], head_sha: "old-head" };
    get.mockImplementation(async (path: string) => {
      if (path.startsWith("actions/workflows/10/runs?")) {
        return { workflow_runs: [movedRun] };
      }
      if (path.startsWith("pulls?")) {
        return [{ ...pr, head: { ...head, sha: "old-head" } }];
      }
      if (path === "pulls/42") {
        return pr;
      }
      if (path.startsWith("issues/42/comments?")) return [];
      throw Error("Unexpected read: " + path);
    });
    await notify("workflow_run", { workflow_run: movedRun }, api, merged);
    expect(comment).not.toHaveBeenCalled();

    // Control: a run matching the current head on the same fork branch notifies the author.
    const fresh = setup();
    await notify(
      "workflow_run",
      { workflow_run: { ...run, pull_requests: [] } },
      fresh.api,
      merged,
    );
    expect(fresh.comment).toHaveBeenCalledOnce();
    expect(fresh.comment).toHaveBeenCalledWith(
      42,
      expect.stringContaining("@learner CI checks"),
    );
  });

  it.each(["success", "cancelled", "action_required"])(
    "ignores a %s run",
    async (conclusion) => {
      const { api, get, comment } = setup();
      await notify(
        "workflow_run",
        { workflow_run: { ...run, conclusion } },
        api,
        merged,
      );
      expect(get).not.toHaveBeenCalled();
      expect(comment).not.toHaveBeenCalled();
    },
  );

  it("ignores failed pushes and superseded attempts", async () => {
    const { api, get, comment } = setup();
    await notify(
      "workflow_run",
      { workflow_run: { ...run, event: "push" } },
      api,
      merged,
    );
    get.mockResolvedValueOnce({
      workflow_runs: [{ ...run, run_attempt: 2, conclusion: "success" }],
    });
    await notify("workflow_run", { workflow_run: run }, api, merged);
    expect(comment).not.toHaveBeenCalled();
  });

  it("ignores an old head, a closed PR, and ambiguous fork matches", async () => {
    for (const result of [
      { ...pr, head: { ...head, sha: "head-2" } },
      { ...pr, state: "closed" },
    ]) {
      const { api, get, comment } = setup();
      get
        .mockResolvedValueOnce({ workflow_runs: [run] })
        .mockResolvedValueOnce(result);
      await notify("workflow_run", { workflow_run: run }, api, merged);
      expect(comment).not.toHaveBeenCalled();
    }
    const { api, get, comment } = setup();
    get
      .mockResolvedValueOnce({ workflow_runs: [run] })
      .mockResolvedValueOnce([pr, { ...pr, number: 43 }]);
    await notify(
      "workflow_run",
      { workflow_run: { ...run, pull_requests: [] } },
      api,
      merged,
    );
    expect(comment).not.toHaveBeenCalled();
  });

  it("finds an existing bot notification on the second comment page", async () => {
    const { api, get, comment } = setup();
    const firstPage = Array.from({ length: 100 }, (_, i) => ({
      body: `Review comment ${i}`,
      user: { login: "learner" },
    }));
    get
      .mockResolvedValueOnce({ workflow_runs: [run] })
      .mockResolvedValueOnce(pr)
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce([
        {
          body: "<!-- breaklab-pr-notification:ci:head-1 -->",
          user: { login: "github-actions[bot]" },
        },
      ]);

    await notify("workflow_run", { workflow_run: run }, api, merged);

    expect(
      get.mock.calls.filter(([path]) => path.startsWith("issues/42/comments")),
    ).toEqual([
      ["issues/42/comments?per_page=100&page=1"],
      ["issues/42/comments?per_page=100&page=2"],
    ]);
    expect(comment).not.toHaveBeenCalled();
  });

  it("deduplicates bot comments and ignores markers posted by contributors", async () => {
    const { api, comment } = setup();
    await notify("workflow_run", { workflow_run: run }, api, merged);
    const body = comment.mock.calls[0][1];
    for (const login of ["learner", "github-actions[bot]"]) {
      const { api, get, comment } = setup();
      get
        .mockResolvedValueOnce({ workflow_runs: [run] })
        .mockResolvedValueOnce(pr)
        .mockResolvedValueOnce([{ body, user: { login } }]);
      await notify("workflow_run", { workflow_run: run }, api, merged);
      expect(comment).toHaveBeenCalledTimes(login === "learner" ? 1 : 0);
    }
  });

  it("skips a failed check notification when the PR author account is null", async () => {
    const { api, get, comment } = setup();
    get
      .mockResolvedValueOnce({ workflow_runs: [run] })
      .mockResolvedValueOnce({ ...pr, user: null });
    await notify("workflow_run", { workflow_run: run }, api, merged);
    expect(comment).not.toHaveBeenCalled();
  });
});

describe("pull request conflicts", () => {
  it("checks conflicts against current main even when the queued push is older", async () => {
    const { api, get, comment } = setup();
    get.mockImplementation(async (path) => {
      if (path === "git/ref/heads/main") return { object: { sha: "base-1" } };
      if (path.startsWith("pulls?")) return [pr];
      if (path === "pulls/42") return { ...pr, mergeable: false };
      if (path.startsWith("issues/42/comments?")) return [];
      throw Error("Unexpected read: " + path);
    });
    const olderPush = { ref: "refs/heads/main", after: "old-base" };
    await notify("push", olderPush, api, merged);
    expect(comment).toHaveBeenCalledExactlyOnceWith(
      42,
      expect.stringContaining("<!-- breaklab-pr-notification:conflict:head-1 -->"),
    );
  });

  it("notifies once per unresolved head and again after a resolution", async () => {
    const { api, get, comment, editComment } = setup();
    let current: Omit<typeof pr, "mergeable"> & {
      mergeable: boolean | null;
    } = { ...pr, mergeable: false };

    const history: {
      id: number;
      body: string;
      user: { login: string };
    }[] = [];

    get.mockImplementation(async (path) => {
      if (path.startsWith("pulls?")) return [current];
      if (path === "pulls/42") return current;
      if (path.startsWith("issues/42/comments?")) return [...history];
      throw Error("Unexpected read: " + path);
    });

    comment.mockImplementation(async (_number, body) => {
      history.push({
        id: history.length + 1,
        body,
        user: { login: "github-actions[bot]" },
      });
    });

    editComment.mockImplementation(async (id, body) => {
      const entry = history.find((item) => item.id === id);
      if (!entry) throw Error("Unknown comment");
      entry.body = body;
    });

    const check = () => notify("push", { ref: "refs/heads/main" }, api, merged);

    await check();
    expect(comment).toHaveBeenCalledTimes(1);

    current = { ...current, base: { ...pr.base, sha: "base-2" } };
    await check();
    current = { ...current, base: { ...pr.base, sha: "base-3" } };
    await check();
    expect(comment).toHaveBeenCalledTimes(1);

    current = { ...current, head: { ...head, sha: "head-2" } };
    await check();
    expect(comment).toHaveBeenCalledTimes(2);

    current = { ...current, mergeable: null };
    await check();
    expect(editComment).not.toHaveBeenCalled();

    current = { ...current, mergeable: true };
    await check();
    await check();
    expect(editComment).toHaveBeenCalledTimes(1);
    expect(history[1].body).toContain("conflict-resolved:head-2");

    current = { ...current, mergeable: false };
    await check();
    await check();
    expect(comment).toHaveBeenCalledTimes(3);
  });

  it("recognizes older bot markers but ignores contributor markers", async () => {
    for (const login of ["github-actions[bot]", "learner"]) {
      const { api, get, comment } = setup();

      get
        .mockResolvedValueOnce({
          ...pr,
          mergeable: false,
          base: { ...pr.base, sha: "base-2" },
        })
        .mockResolvedValueOnce([
          {
            id: 1,
            body: "<!-- breaklab-pr-notification:conflict:head-1:base-1 -->",
            user: { login },
          },
        ]);

      await notify("pull_request_target", { number: 42 }, api, merged);
      expect(comment).toHaveBeenCalledTimes(
        login === "github-actions[bot]" ? 0 : 1,
      );
    }
  });

  it("waits for mergeability and mentions the author only on a confirmed conflict", async () => {
    const { api, get, comment } = setup();
    get
      .mockResolvedValueOnce({ ...pr, mergeable: null })
      .mockResolvedValueOnce({ ...pr, mergeable: false });
    await notify("pull_request_target", { number: 42 }, api, merged);
    expect(comment).toHaveBeenCalledOnce();
    expect(comment).toHaveBeenCalledWith(
      42,
      "@learner Please resolve the merge conflicts!\n\n" +
        "[Update your fork and resolve conflicts locally](https://github.com/d1vyom/BreakLab/blob/main/CONTRIBUTING.md#update-your-fork-and-resolve-conflicts).\n\n" +
        "<!-- breaklab-pr-notification:conflict:head-1 -->",
    );
  });

  it("stops when the PR closes while mergeability is pending", async () => {
    const { api, get, comment } = setup();
    get
      .mockResolvedValueOnce({ ...pr, mergeable: null })
      .mockResolvedValueOnce({ ...pr, state: "closed", mergeable: false });

    await notify("pull_request_target", { number: 42 }, api, merged);

    expect(get.mock.calls).toEqual([["pulls/42"], ["pulls/42"]]);
    expect(comment).not.toHaveBeenCalled();
  });

  it.each([
    { author: "learner", notices: 1 },
    { author: "github-actions[bot]", notices: 0 },
  ])(
    "posts $notices notice(s) when page two has a marker from $author",
    async ({ author, notices }) => {
      const { api, get, comment } = setup();
      // A full first page, so the marker is only found by reading on.
      const firstPage = Array.from({ length: 100 }, () => ({
        body: "Looks good to me",
        user: { login: "reviewer" },
      }));
      const marked = {
        body: "<!-- breaklab-pr-notification:conflict:head-1:base-1 -->",
        user: { login: author },
      };
      get.mockImplementation(async (path) => {
        if (path === "pulls/42") return { ...pr, mergeable: false };
        if (path === "issues/42/comments?per_page=100&page=1") return firstPage;
        if (path === "issues/42/comments?per_page=100&page=2") return [marked];
        throw Error("Unexpected read: " + path);
      });

      await notify("pull_request_target", { number: 42 }, api, merged);

      expect(get).toHaveBeenCalledWith(
        "issues/42/comments?per_page=100&page=2",
      );
      expect(comment).toHaveBeenCalledTimes(notices);
    },
  );

  it("does not post on an unknown or positive mergeability result", async () => {
    const { api, get, comment } = setup();
    get.mockResolvedValue({ ...pr, mergeable: null });
    await notify("pull_request_target", { number: 42 }, api, merged);
    expect(comment).not.toHaveBeenCalled();
    get.mockResolvedValueOnce(pr).mockResolvedValueOnce([]);
    await notify("pull_request_target", { number: 42 }, api, merged);
    expect(comment).not.toHaveBeenCalled();
  });

  it("skips a conflicted open PR when the author account is null", async () => {
    const { api, get, comment } = setup();
    get.mockResolvedValueOnce({ ...pr, user: null, mergeable: false });
    await notify("pull_request_target", { number: 42 }, api, merged);
    expect(comment).not.toHaveBeenCalled();
  });
});

it("checks out the trusted workflow commit with narrow permissions and no PR artifacts", () => {
  const workflow = readFileSync(
    ".github/workflows/pr-notifications.yml",
    "utf8",
  );
  expect(workflow).toContain("pull_request_target:");
  expect(workflow).toContain(
    "types: [opened, reopened, synchronize, edited, ready_for_review]",
  );
  expect(workflow).toContain("workflows: [Checks]");
  expect(workflow).toContain("pull-requests: write");
  expect(workflow).toContain("ref: ${{ github.workflow_sha }}");
  expect(workflow).toContain("persist-credentials: false");
  expect(workflow).not.toMatch(
    /download-artifact|actions\/cache|npm |contents: write|head_sha|head\.ref/,
  );
});

it("allows only the notification workflow and the events it uses", () => {
  const policy = JSON.parse(
    readFileSync(".github/policies/pr-notifications.json", "utf8"),
  );
  expect(policy).toEqual({
    name: "Allow PR notifications events",
    enforcement: "active",
    conditions: {
      workflow_path: {
        include: [".github/workflows/pr-notifications.yml"],
        exclude: [],
      },
    },
    rules: [
      {
        type: "restrict_action_events",
        parameters: {
          allowed_events: ["pull_request_target", "workflow_run", "push"],
        },
      },
    ],
  });
});

function findWorkflowScopeViolations(
  workflows: Record<string, string>,
  allowedPath = ".github/workflows/pr-notifications.yml",
): string[] {
  const violations: string[] = [];
  const allowedName = allowedPath.split("/").pop()!;
  const scopedScripts = [
    "src/tooling/pr-notifications.ts",
    "src/tooling/pr-labels.ts",
  ];
  const privilegedTriggers = /\b(pull_request_target|workflow_run)\s*:/;

  for (const [name, content] of Object.entries(workflows)) {
    if (name === allowedName) {
      if (!content.includes("ref: ${{ github.workflow_sha }}")) {
        violations.push(`${name}: missing trusted ref: \${{ github.workflow_sha }}`);
      }
      if (!content.includes("persist-credentials: false")) {
        violations.push(`${name}: missing persist-credentials: false`);
      }
      continue;
    }
    for (const script of scopedScripts) {
      if (content.includes(script)) {
        violations.push(`${name}: unexpectedly references ${script}`);
      }
    }
    if (privilegedTriggers.test(content)) {
      violations.push(`${name}: unexpectedly uses a scoped notification trigger`);
    }
  }
  return violations;
}

describe("scoped PR notification workflow boundary", () => {
  it("passes for all repository workflows and keeps policy scope aligned", () => {
    const policy = JSON.parse(
      readFileSync(".github/policies/pr-notifications.json", "utf8"),
    );
    expect(policy.conditions.workflow_path.include).toEqual([
      ".github/workflows/pr-notifications.yml",
    ]);
    const dir = ".github/workflows";
    const workflows: Record<string, string> = {};
    for (const file of readdirSync(dir)) {
      if (file.endsWith(".yml") || file.endsWith(".yaml")) {
        workflows[file] = readFileSync(join(dir, file), "utf8");
      }
    }
    expect(findWorkflowScopeViolations(workflows)).toEqual([]);
  });

  it("allows an ordinary workflow and rejects wrongly wired synthetic references", () => {
    const ordinary = {
      "pr-notifications.yml":
        "ref: ${{ github.workflow_sha }}\npersist-credentials: false\n",
      "checks.yml": "on:\n  pull_request:\nrun: npm test\n",
    };
    expect(findWorkflowScopeViolations(ordinary)).toEqual([]);

    const wronglyWired = {
      "pr-notifications.yml": "run: node src/tooling/pr-notifications.ts\n",
      "copied.yml":
        "on:\n  pull_request_target:\nrun: node src/tooling/pr-notifications.ts\n",
      "other-labeler.yml": "run: node src/tooling/pr-labels.ts\n",
    };
    expect(findWorkflowScopeViolations(wronglyWired)).toEqual([
      "pr-notifications.yml: missing trusted ref: ${{ github.workflow_sha }}",
      "pr-notifications.yml: missing persist-credentials: false",
      "copied.yml: unexpectedly references src/tooling/pr-notifications.ts",
      "copied.yml: unexpectedly uses a scoped notification trigger",
      "other-labeler.yml: unexpectedly references src/tooling/pr-labels.ts",
    ]);
  });
});

describe("GitHub notification API throttling", () => {
  it("honors Retry-After and retries a throttled read", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(null, {
        status: 403,
        headers: { "retry-after": "2" },
      }))
      .mockResolvedValueOnce(Response.json([pr]));
    const wait = vi.fn(async () => {});
    vi.stubGlobal("fetch", fetch);
    try {
      await expect(githubApi("d1vyom/BreakLab", "test-token", wait).get("pulls"))
        .resolves.toEqual([pr]);
      expect(wait).toHaveBeenCalledExactlyOnceWith(2000);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ["a forbidden read", (api: GitHub) => api.get("pulls"), {}],
    ["a throttled comment", (api: GitHub) => api.comment(42, "notice"), { "retry-after": "2" }],
    ["a rate limit beyond the retry window", (api: GitHub) => api.get("pulls"), { "retry-after": "120" }],
  ] as const)("surfaces %s without replaying the request", async (_, request, headers) => {
    const fetch = vi.fn(async () => new Response(null, { status: 403, headers }));
    const wait = vi.fn(async () => {});
    vi.stubGlobal("fetch", fetch);
    try {
      await expect(request(githubApi("d1vyom/BreakLab", "test-token", wait)))
        .rejects.toThrow("GitHub API returned HTTP 403");
      expect(fetch).toHaveBeenCalledOnce();
      expect(wait).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
