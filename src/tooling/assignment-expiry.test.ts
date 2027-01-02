import { describe, expect, it, vi } from "vitest";
import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ExpirySweepError,
  claimableQueueUrl,
  expireAssignments,
  formatSweepSummary,
  maxReleasesPerRun,
  writeStepSummary,
  type ClaimIssue,
  type ExpiryApi,
} from "./assignment-expiry";
import { handleAssignment } from "./assign-issue";

const now = new Date("2027-01-06T10:00:00Z");
const assigned = "2027-01-01T09:59:59Z";
const notified = "2027-01-01T10:00:00Z";
const bot = { login: "github-actions[bot]" };
const issue = {
  number: 42,
  state: "open",
  labels: [{ name: "self-assign" }],
  assignees: [{ login: "Learner" }, { login: "maintainer" }],
};
const claim = {
  body: "Assigned to @Learner.\n\n<!-- breaklab-assignment-expiry:v1:learner -->",
  user: bot,
  created_at: notified,
};
const event = {
  event: "assigned",
  actor: { login: "Learner" },
  assignee: { login: "Learner" },
  created_at: assigned,
};
const pr = {
  author: { login: "learner" },
  repository: { nameWithOwner: "d1vyom/BreakLab" },
  state: "OPEN",
  createdAt: "2027-01-02T10:00:00Z",
};

function setup() {
  return {
    listClaimableIssues: vi
      .fn<ExpiryApi["listClaimableIssues"]>()
      .mockResolvedValue([issue]),
    getIssue: vi.fn<ExpiryApi["getIssue"]>().mockResolvedValue(issue),
    listComments: vi.fn<ExpiryApi["listComments"]>().mockResolvedValue([claim]),
    listEvents: vi.fn<ExpiryApi["listEvents"]>().mockResolvedValue([event]),
    listLinkedPulls: vi
      .fn<ExpiryApi["listLinkedPulls"]>()
      .mockResolvedValue([]),
    unassign: vi.fn<ExpiryApi["unassign"]>().mockResolvedValue(true),
    reply: vi.fn<ExpiryApi["reply"]>().mockResolvedValue(undefined),
  };
}

describe("expiring idle self-assign claims", () => {
  it("releases only the original assignee at five days and explains the freed slot", async () => {
    const api = setup();
    await expect(expireAssignments(api, now)).resolves.toMatchObject({
      released: 1,
    });
    expect(api.unassign).toHaveBeenCalledExactlyOnceWith(42, "Learner");
    expect(api.reply).toHaveBeenCalledExactlyOnceWith(
      42,
      "@Learner Your assignment was released after five days without an issue update or a linked open or merged pull request from you. This issue no longer counts toward your assignment limit. [Pick another open issue](" +
        claimableQueueUrl +
        ").",
    );
  });

  it("links to the open, unassigned self-assign issues", () => {
    const url = new URL(claimableQueueUrl);
    expect(url.origin + url.pathname).toBe("https://github.com/d1vyom/BreakLab/issues");
    expect([...url.searchParams.keys()]).toEqual(["q"]);
    expect(url.searchParams.get("q")?.split(" ").sort()).toEqual([
      "is:issue",
      "is:open",
      "label:self-assign",
      "no:assignee",
    ]);
    // Markdown would end the link at a bracket or a space.
    expect(claimableQueueUrl).not.toMatch(/[\s()<>]/);
  });

  it("keeps the claim until the contributor has had a full five days", async () => {
    const api = setup();
    await expireAssignments(api, new Date(now.getTime() - 1));
    expect(api.unassign).not.toHaveBeenCalled();
  });

  it("restarts the inactivity window when the assignee posts an update", async () => {
    const api = setup();
    api.listComments.mockResolvedValue([
      claim,
      { body: "I reproduced the problem.", user: { login: "LEARNER" }, created_at: "2027-01-03T10:00:00Z" },
    ]);
    const deadline = Date.parse("2027-01-08T10:00:00Z");
    await expect(expireAssignments(api, new Date(deadline - 1))).resolves.toMatchObject({ insideWindow: 1, released: 0 });
    expect(api.unassign).not.toHaveBeenCalled();
    await expect(expireAssignments(api, new Date(deadline))).resolves.toMatchObject({ released: 1 });
  });

  it("ignores other commenters, standalone commands and activity before the claim", async () => {
    const api = setup();
    api.listComments.mockResolvedValue([
      { body: "An earlier update", user: { login: "learner" }, created_at: assigned },
      claim,
      { body: "/assign", user: { login: "learner" }, created_at: "2027-01-05T10:00:00Z" },
      { body: " /unassign ", user: { login: "learner" }, created_at: "2027-01-05T11:00:00Z" },
      { body: "Any update?", user: { login: "maintainer" }, created_at: "2027-01-05T12:00:00Z" },
    ]);
    await expect(expireAssignments(api, now)).resolves.toMatchObject({ released: 1 });
  });

  it("keeps a claim if the assignee posts an update during the sweep", async () => {
    const api = setup();
    api.listComments.mockResolvedValueOnce([claim]).mockResolvedValue([
      claim,
      { body: "The new test is ready.", user: { login: "learner" }, created_at: now.toISOString() },
    ]);
    await expect(expireAssignments(api, now)).resolves.toMatchObject({ insideWindow: 1, released: 0 });
    expect(api.unassign).not.toHaveBeenCalled();
  });

  it.each(["OPEN", "MERGED"])(
    "keeps a claim with a linked %s PR by its assignee",
    async (state) => {
      const api = setup();
      api.listLinkedPulls.mockResolvedValue([{ ...pr, state }]);
      await expireAssignments(api, now);
      expect(api.unassign).not.toHaveBeenCalled();
    },
  );

  const earlierMerge = {
    ...pr,
    state: "MERGED",
    createdAt: "2027-01-01T09:59:58Z", // One second before the current assignment.
  };

  it("releases a claim when the assignee's only merged PR predates it", async () => {
    const api = setup();
    api.listLinkedPulls.mockResolvedValue([earlierMerge]);

    await expect(expireAssignments(api, now)).resolves.toMatchObject({
      released: 1,
    });
    expect(api.unassign).toHaveBeenCalledExactlyOnceWith(42, "Learner");
    expect(api.reply).toHaveBeenCalledOnce();
  });

  it("keeps a claim with an open PR alongside an earlier merge", async () => {
    const api = setup();
    api.listLinkedPulls.mockResolvedValue([earlierMerge, pr]);

    await expect(expireAssignments(api, now)).resolves.toMatchObject({
      released: 0,
      protected: 1,
    });
    expect(api.unassign).not.toHaveBeenCalled();
    expect(api.reply).not.toHaveBeenCalled();
  });

  it("does not treat an unrelated author, repository, or closed PR as progress", async () => {
    const api = setup();
    api.listLinkedPulls.mockResolvedValue([
      { ...pr, author: { login: "other" } },
      { ...pr, repository: { nameWithOwner: "other/BreakLab" } },
      { ...pr, state: "CLOSED" },
    ]);
    await expireAssignments(api, now);
    expect(api.unassign).toHaveBeenCalledExactlyOnceWith(42, "Learner");
  });

  it.each([
    { ...claim, user: { login: "learner" } },
    { ...claim, body: "An older bot confirmation without an expiry notice" },
  ])("keeps claims without a trusted expiry confirmation", async (comment) => {
    const api = setup();
    api.listComments.mockResolvedValue([comment]);
    await expireAssignments(api, now);
    expect(api.unassign).not.toHaveBeenCalled();
  });

  it("ignores a claim that was later manually reassigned", async () => {
    const api = setup();
    api.listEvents.mockResolvedValue([
      event,
      {
        ...event,
        actor: { login: "maintainer" },
        created_at: "2027-01-02T10:00:00Z",
      },
    ]);
    await expireAssignments(api, now);
    expect(api.unassign).not.toHaveBeenCalled();
  });

  it("does not use an expired confirmation for a newer claim", async () => {
    const api = setup();
    api.listEvents.mockResolvedValue([
      event,
      { ...event, event: "unassigned", created_at: "2027-01-02T10:00:00Z" },
      { ...event, created_at: "2027-01-02T11:00:00Z" },
    ]);
    api.listComments.mockResolvedValue([
      claim,
      { ...claim, created_at: "2027-01-02T11:00:01Z" },
    ]);
    await expireAssignments(api, now);
    expect(api.unassign).not.toHaveBeenCalled();
  });

  it("can still release another idle claim when an issue lookup fails", async () => {
    const api = setup();
    const other = { ...issue, number: 43 };
    api.listClaimableIssues.mockResolvedValue([issue, other]);
    api.getIssue.mockImplementation(async (number) => {
      if (number === 42) throw Error("GitHub lookup failed");
      return other;
    });
    await expect(expireAssignments(api, now)).rejects.toThrow("#42");
    expect(api.unassign).toHaveBeenCalledExactlyOnceWith(43, "Learner");
  });

  it("checks that the issue is still open and self-assignable before releasing it", async () => {
    for (const latest of [
      { ...issue, labels: [] },
      { ...issue, state: "closed" },
    ]) {
      const api = setup();
      api.getIssue.mockResolvedValue(latest);
      await expireAssignments(api, now);
      expect(api.unassign).not.toHaveBeenCalled();
    }
  });

  it("skips a pull request in the issue list even with the self-assign label", async () => {
    const api = setup();
    const pullRequest = { ...issue, number: 43, pull_request: {} };
    api.listClaimableIssues.mockResolvedValue([pullRequest, issue]);
    api.getIssue.mockImplementation(async (number) =>
      number === 43 ? pullRequest : issue,
    );
    await expect(expireAssignments(api, now)).resolves.toMatchObject({
      inspected: 1,
      released: 1,
    });
    // Comments are read twice for the issue: once before and once after the PR lookup.
    expect(api.listComments.mock.calls).toEqual([[42], [42]]);
    expect(api.getIssue).toHaveBeenCalledExactlyOnceWith(42);
    expect(api.listEvents).toHaveBeenCalledExactlyOnceWith(42);
    expect(api.listLinkedPulls).toHaveBeenCalledExactlyOnceWith(42);
    expect(api.unassign).toHaveBeenCalledExactlyOnceWith(42, "Learner");
    expect(api.reply).toHaveBeenCalledExactlyOnceWith(42, expect.any(String));
  });

  it("leaves assignments alone if the linked PR lookup fails", async () => {
    const api = setup();
    api.listLinkedPulls.mockRejectedValue(
      new Error("GitHub API request failed"),
    );
    await expect(expireAssignments(api, now)).rejects.toThrow(/expiration/);
    expect(api.unassign).not.toHaveBeenCalled();
  });

  it("summarizes inspected, protected, in-window and unverifiable claims", async () => {
    const api = setup();
    api.listClaimableIssues.mockResolvedValue([
      { ...issue, number: 42 },
      { ...issue, number: 43 },
      { ...issue, number: 44 },
      { ...issue, number: 45 },
    ]);
    api.getIssue.mockImplementation(async (number) => ({ ...issue, number }));
    api.listComments.mockImplementation(async (number) =>
      number === 44
        ? [{ ...claim, created_at: "2027-01-04T09:00:00Z" }]
        : [claim],
    );
    api.listEvents.mockImplementation(async (number) =>
      number === 45
        ? [{ ...event, event: "unassigned", created_at: notified }]
        : [event],
    );
    api.listLinkedPulls.mockImplementation(async (number) =>
      number === 43 ? [{ ...pr, state: "OPEN" }] : [],
    );

    const summary = await expireAssignments(api, now);
    expect(summary).toMatchObject({
      inspected: 3,
      insideWindow: 1,
      protected: 1,
      unverifiable: 1,
      released: 1,
      failed: [],
    });
    expect(api.unassign).toHaveBeenCalledExactlyOnceWith(42, "Learner");

    const markdown = formatSweepSummary(summary);
    expect(markdown).toContain("| Released now | 1 |");
    expect(markdown).toContain("| Protected by a linked pull request | 1 |");
    expect(markdown).toContain("| Still inside the 5-day inactivity window | 1 |");
    expect(markdown).toContain("| Kept as unverifiable | 1 |");
    expect(markdown).toContain("Examined 3 claim(s) past the 5-day inactivity window.");
    // Counts only: no comment body, no login, no source.
    expect(markdown).not.toContain("Assigned to");
    expect(markdown).not.toContain("Learner");
  });

  it("appends the summary to the job summary file the runner provides", () => {
    const path = join(tmpdir(), "breaklab-expiry-summary.md");
    rmSync(path, { force: true });
    const markdown = formatSweepSummary({
      inspected: 2,
      insideWindow: 1,
      protected: 1,
      unverifiable: 0,
      released: 0,
      deferred: 0,
      failed: [],
    });
    writeStepSummary(markdown, path);
    writeStepSummary("appended once more\n", path);
    const written = readFileSync(path, "utf8");
    expect(written).toContain("### Assignment expiry sweep");
    expect(written).toContain("| Protected by a linked pull request | 1 |");
    expect(written.trimEnd().endsWith("appended once more")).toBe(true);
    rmSync(path, { force: true });
  });

  it("keeps the release it already made when the notice comment fails", async () => {
    const api = setup();
    api.reply.mockRejectedValue(Error("comment failed"));
    const failure = await expireAssignments(api, now).catch((error) => error);
    expect(failure).toBeInstanceOf(ExpirySweepError);
    const summary = (failure as ExpirySweepError).summary;
    expect(summary.released).toBe(1);
    expect(summary.inspected).toBe(1);
    expect(summary.failed).toEqual(["#42: Error: comment failed"]);
  });

  it("carries the tally when the sweep fails on a read error", async () => {
    const api = setup();
    api.getIssue.mockRejectedValue(Error("GitHub lookup failed"));
    await expect(expireAssignments(api, now)).rejects.toBeInstanceOf(
      ExpirySweepError,
    );
    const failure = await expireAssignments(api, now).catch((error) => error);
    const summary = (failure as ExpirySweepError).summary;
    expect(summary.failed).toEqual(["#42: Error: GitHub lookup failed"]);
    expect(formatSweepSummary(summary)).toContain(
      "The sweep failed on 1 issue(s): #42",
    );
  });

  it("keeps a claim whose unassign shares the confirmation's second", async () => {
    const api = setup();
    api.listEvents.mockResolvedValue([
      { ...event, created_at: notified },
      { ...event, event: "unassigned", created_at: notified },
    ]);
    await expireAssignments(api, now);
    expect(api.unassign).not.toHaveBeenCalled();
  });

  it("keeps a claim reassigned inside the confirmation's second", async () => {
    const api = setup();
    api.listEvents.mockResolvedValue([
      { ...event, created_at: notified },
      { ...event, event: "unassigned", created_at: notified },
      { ...event, event: "assigned", created_at: notified },
    ]);
    await expireAssignments(api, now);
    expect(api.unassign).not.toHaveBeenCalled();
  });

  it("still releases a claim whose events are uniquely dated", async () => {
    const api = setup();
    api.listEvents.mockResolvedValue([
      { ...event, created_at: "2027-01-01T09:59:00Z" },
    ]);
    await expireAssignments(api, now);
    expect(api.unassign).toHaveBeenCalledExactlyOnceWith(42, "Learner");
  });

  it("does not announce a release GitHub did not confirm", async () => {
    const api = setup();
    api.unassign.mockResolvedValue(false);
    await expect(expireAssignments(api, now)).rejects.toThrow(/expiration/);
    expect(api.reply).not.toHaveBeenCalled();
  });

  it("links the release message to a trusted confirmation comment URL", async () => {
    const api = setup();
    const url = "https://github.com/d1vyom/BreakLab/issues/42#issuecomment-123456";
    api.listComments.mockResolvedValue([{ ...claim, html_url: url }]);
    await expect(expireAssignments(api, now)).resolves.toMatchObject({
      released: 1,
    });
    expect(api.reply).toHaveBeenCalledExactlyOnceWith(
      42,
      "@Learner Your assignment was released after five days without an issue update or a linked open or merged pull request from you. This issue no longer counts toward your assignment limit. " +
        `[Original assignment confirmation](${url}) identifies the recorded claim. [Pick another open issue](${claimableQueueUrl}).`,
    );
  });

  it.each([
    null,
    "https://evil.example/d1vyom/BreakLab/issues/42#issuecomment-123456",
    "https://github.com/d1vyom/BreakLab/issues/99#issuecomment-123456",
    "javascript:alert(1)",
  ])("falls back cleanly when confirmation URL is missing or untrusted (%s)", async (badUrl) => {
    const api = setup();
    api.listComments.mockResolvedValue([{ ...claim, html_url: badUrl }]);
    await expect(expireAssignments(api, now)).resolves.toMatchObject({
      released: 1,
    });
    const message = api.reply.mock.calls[0][1];
    expect(message).toBe(
      "@Learner Your assignment was released after five days without an issue update or a linked open or merged pull request from you. This issue no longer counts toward your assignment limit. " +
        `[Pick another open issue](${claimableQueueUrl}).`,
    );
  });

  it("uses only the latest confirmation marker after release and reclaim while preserving slot count", async () => {
    let clock = Date.parse("2027-01-01T10:00:00Z");
    const repoIssue: ClaimIssue = {
      number: 77,
      state: "open",
      labels: [{ name: "self-assign" }],
      assignees: [],
    };
    const comments: { body: string; user: { login: string }; created_at: string }[] = [];
    const events: { event: string; assignee: { login: string }; created_at: string }[] = [];

    const hasAssignee = (login: string) =>
      repoIssue.assignees.some((a) => a.login.toLowerCase() === login.toLowerCase());

    const assignApi: Parameters<typeof handleAssignment>[1] = {
      async getIssue() {
        return { ...repoIssue, assignees: [...repoIssue.assignees] };
      },
      async listAssigned(login) {
        return hasAssignee(login) ? [{ number: repoIssue.number }] : [];
      },
      async assign(_number, login) {
        if (!hasAssignee(login)) {
          repoIssue.assignees.push({ login });
          events.push({
            event: "assigned",
            assignee: { login },
            created_at: new Date(clock).toISOString(),
          });
        }
        return true;
      },
      async unassign(_number, login) {
        repoIssue.assignees = repoIssue.assignees.filter(
          (a) => a.login.toLowerCase() !== login.toLowerCase(),
        );
        events.push({
          event: "unassigned",
          assignee: { login },
          created_at: new Date(clock).toISOString(),
        });
        return true;
      },
      async reply(_number, body) {
        comments.push({
          body,
          user: bot,
          created_at: new Date(clock + 1000).toISOString(),
        });
      },
    };

    const expiryApi: ExpiryApi = {
      async listClaimableIssues() {
        return [{ ...repoIssue, assignees: [...repoIssue.assignees] }];
      },
      async getIssue() {
        return { ...repoIssue, assignees: [...repoIssue.assignees] };
      },
      async listComments() {
        return [...comments];
      },
      async listEvents() {
        return [...events];
      },
      async listLinkedPulls() {
        return [];
      },
      unassign: assignApi.unassign,
      reply: assignApi.reply,
    };

    const claimEvent = {
      action: "created" as const,
      issue: { number: 77 },
      comment: { body: "/assign", user: { login: "Learner", type: "User" } },
    };

    // First claim at day 0 (slot count -> 1).
    await handleAssignment(claimEvent, assignApi);
    expect(await assignApi.listAssigned("Learner", 1)).toEqual([{ number: 77 }]);

    // Release after the full 5-day inactivity window (slot count -> 0).
    clock = Date.parse("2027-01-06T10:00:01Z");
    await expect(expireAssignments(expiryApi, new Date(clock))).resolves.toMatchObject({
      released: 1,
    });
    expect(await assignApi.listAssigned("Learner", 1)).toEqual([]);

    // Reclaim the released issue on day 6 (slot count -> 1 again).
    clock = Date.parse("2027-01-07T10:00:00Z");
    await handleAssignment(claimEvent, assignApi);
    expect(await assignApi.listAssigned("Learner", 1)).toEqual([{ number: 77 }]);

    // Old confirmation marker must not trigger release before the new 5-day window elapses.
    const reclaimNotified = Date.parse("2027-01-07T10:00:01Z");
    const fiveDaysMs = 5 * 24 * 60 * 60 * 1000;
    await expect(
      expireAssignments(expiryApi, new Date(reclaimNotified + fiveDaysMs - 1)),
    ).resolves.toMatchObject({ insideWindow: 1, released: 0 });
    expect(await assignApi.listAssigned("Learner", 1)).toEqual([{ number: 77 }]);

    // Exactly five days after the second confirmation, the reclaim expires cleanly.
    await expect(
      expireAssignments(expiryApi, new Date(reclaimNotified + fiveDaysMs)),
    ).resolves.toMatchObject({ released: 1 });
    expect(await assignApi.listAssigned("Learner", 1)).toEqual([]);
  });
});

describe("sweeps with no candidate work", () => {
  it("reports that nothing was found and changes nothing", async () => {
    const api = setup();
    api.listClaimableIssues.mockResolvedValue([]);

    const summary = await expireAssignments(api, now);

    expect(summary).toEqual({
      inspected: 0,
      insideWindow: 0,
      protected: 0,
      unverifiable: 0,
      released: 0,
      deferred: 0,
      failed: [],
    });
    expect(api.unassign).not.toHaveBeenCalled();
    expect(api.reply).not.toHaveBeenCalled();

    const text = formatSweepSummary(summary);
    expect(text).toContain("No candidate work found");
    expect(text).not.toContain("The sweep failed");
    expect(text).not.toContain("| Outcome | Count |");
  });

  it("keeps the in-window count when every claim is still inside the window", () => {
    const text = formatSweepSummary({
      inspected: 0,
      insideWindow: 3,
      protected: 0,
      unverifiable: 0,
      released: 0,
      deferred: 0,
      failed: [],
    });

    expect(text).toContain("No claim is past the 5-day inactivity window");
    expect(text).toContain("3 claim(s) are still inside it");
    expect(text).toContain("Still inside the 5-day inactivity window");
    expect(text).not.toContain("No candidate work found");
  });

  it("still reports a failure when the sweep could not run", () => {
    const text = formatSweepSummary({
      inspected: 0,
      insideWindow: 0,
      protected: 0,
      unverifiable: 0,
      released: 0,
      deferred: 0,
      failed: ["42: 500 Server Error"],
    });

    expect(text).toContain("The sweep failed on 1 issue(s)");
    expect(text).not.toContain("No candidate work found");
  });
});

/** Fake repository whose claims really go away when they are released. Issues
 * come in reverse, as GitHub lists the newest first. */
function backlog(numbers: number[]) {
  const api = setup();
  const open = new Map(
    numbers.map((number) => [
      number,
      { ...issue, number, assignees: [{ login: "Learner" }] },
    ]),
  );
  api.listClaimableIssues.mockImplementation(async () =>
    [...open.values()].filter((i) => i.assignees.length).reverse(),
  );
  api.getIssue.mockImplementation(async (number) => open.get(number)!);
  api.unassign.mockImplementation(async (number) => {
    open.set(number, { ...open.get(number)!, assignees: [] });
    return true;
  });
  return api;
}
const range = (length: number, from = 1) =>
  Array.from({ length }, (_, i) => from + i);
const releasedIssues = (api: ReturnType<typeof setup>) =>
  api.unassign.mock.calls.map(([number]) => number);

describe("limiting the releases of one run", () => {
  it("releases a mixed backlog over several sweeps and keeps the other claims", async () => {
    // 1 is manual, 2 has a pull request and 3 is still inside the window.
    const api = backlog(range(maxReleasesPerRun + 7));
    api.listComments.mockImplementation(async (number) => {
      if (number === 1) return [];
      if (number === 3) return [{ ...claim, created_at: "2027-01-04T09:00:00Z" }];
      return [claim];
    });
    api.listLinkedPulls.mockImplementation(async (number) =>
      number === 2 ? [pr] : [],
    );

    const first = await expireAssignments(api, now);
    expect(first).toMatchObject({
      released: maxReleasesPerRun,
      deferred: 4,
      protected: 1,
      insideWindow: 1,
      failed: [],
    });
    expect(releasedIssues(api)).toEqual(range(maxReleasesPerRun, 4));
    expect(api.reply).toHaveBeenCalledTimes(maxReleasesPerRun);
    const markdown = formatSweepSummary(first);
    expect(markdown).toContain("| Left for a later sweep | 4 |");
    expect(markdown).toContain("The 4 claim(s) left are checked again");

    const second = await expireAssignments(api, now);
    expect(second).toMatchObject({ released: 4, deferred: 0, protected: 1 });
    expect(releasedIssues(api)).toEqual(range(maxReleasesPerRun + 4, 4));
    expect(formatSweepSummary(second)).not.toContain("reached its limit");

    expect(await expireAssignments(api, now)).toMatchObject({ released: 0 });
  });

  it("does not release a claim that got a pull request after it was left", async () => {
    const api = backlog([1, 2]);
    expect(await expireAssignments(api, now, 1)).toMatchObject({ deferred: 1 });
    api.listLinkedPulls.mockResolvedValue([pr]);
    expect(await expireAssignments(api, now, 1)).toMatchObject({
      released: 0,
      protected: 1,
    });
    expect(releasedIssues(api)).toEqual([1]);
  });

  it("leaves nothing when the backlog is exactly the limit", async () => {
    const api = backlog([1, 2, 3]);
    expect(await expireAssignments(api, now, 3)).toMatchObject({
      released: 3,
      deferred: 0,
    });
  });

  it("splits the assignees of one issue when the limit falls between them", async () => {
    const api = setup();
    const both = {
      ...issue,
      assignees: [{ login: "Learner" }, { login: "Second" }],
    };
    api.listClaimableIssues.mockResolvedValue([both]);
    api.getIssue.mockResolvedValue(both);
    api.listComments.mockResolvedValue([
      claim,
      { ...claim, body: claim.body.replace(":learner", ":second") },
    ]);
    api.listEvents.mockResolvedValue([
      event,
      { ...event, assignee: { login: "Second" } },
    ]);
    expect(await expireAssignments(api, now, 1)).toMatchObject({
      released: 1,
      deferred: 1,
    });
    expect(api.unassign).toHaveBeenCalledExactlyOnceWith(42, "Learner");
  });

  it("gives the place to the next claim when an assignee posts at the last moment", async () => {
    const api = backlog([1, 2]);
    const update = {
      body: "Still working on this",
      user: { login: "Learner" },
      created_at: "2027-01-06T09:59:00Z",
    };
    let reads = 0;
    api.listComments.mockImplementation(async (number) =>
      number === 1 && ++reads > 1 ? [claim, update] : [claim],
    );
    expect(await expireAssignments(api, now, 1)).toMatchObject({
      inspected: 1,
      insideWindow: 1,
      released: 1,
      deferred: 0,
    });
    expect(releasedIssues(api)).toEqual([2]);
  });

  it("counts failed releases, so an outage cannot try every claim", async () => {
    const api = backlog(range(9));
    api.unassign.mockRejectedValue(Error("GitHub is down"));
    const failure = await expireAssignments(api, now, 3).catch((error) => error);
    expect(failure).toBeInstanceOf(ExpirySweepError);
    expect(api.unassign).toHaveBeenCalledTimes(3);
    expect((failure as ExpirySweepError).summary).toMatchObject({
      released: 0,
      deferred: 6,
      failed: [1, 2, 3].map((n) => `#${n}: Error: GitHub is down`),
    });
  });
});
