import { describe, expect, it, vi } from "vitest";
import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ExpirySweepError,
  expireAssignments,
  formatSweepSummary,
  writeStepSummary,
  type ExpiryApi,
} from "./assignment-expiry";

const now = new Date("2027-01-04T10:00:00Z");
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
  it("releases only the original assignee at 72 hours and explains the freed slot", async () => {
    const api = setup();
    await expect(expireAssignments(api, now)).resolves.toMatchObject({
      released: 1,
    });
    expect(api.unassign).toHaveBeenCalledExactlyOnceWith(42, "Learner");
    expect(api.reply).toHaveBeenCalledExactlyOnceWith(
      42,
      "@Learner Your assignment was released after three days without a linked open or merged pull request from you. This issue no longer counts toward your assignment limit.",
    );
  });

  it("keeps the claim until the contributor has had a full 72 hours", async () => {
    const api = setup();
    await expireAssignments(api, new Date(now.getTime() - 1));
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
    expect(markdown).toContain("| Still inside the 3-day window | 1 |");
    expect(markdown).toContain("| Kept as unverifiable | 1 |");
    expect(markdown).toContain("Examined 3 claim(s) past the 3-day window.");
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
});
