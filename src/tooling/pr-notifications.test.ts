import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { notify, type GitHub } from "./pr-notifications";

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
  return { api: { get, comment } as GitHub, get, comment };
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
        "<!-- breaklab-pr-notification:conflict:head-1:base-1 -->",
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

  it("also checks open PRs when the base branch changes", async () => {
    const { api, get, comment } = setup();
    get
      .mockResolvedValueOnce([pr])
      .mockResolvedValueOnce({ ...pr, mergeable: false });
    await notify("push", { ref: "refs/heads/main" }, api, merged);
    expect(comment).toHaveBeenCalledWith(
      42,
      expect.stringContaining("resolve the merge conflicts"),
    );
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
    get.mockResolvedValue(pr);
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
