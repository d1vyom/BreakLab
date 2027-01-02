import { describe, expect, it, vi } from "vitest";
import { expireAssignments, type ExpiryApi } from "./assignment-expiry";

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
    await expect(expireAssignments(api, now)).resolves.toBe(1);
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

  const earlierMerge = {
    ...pr,
    state: "MERGED",
    createdAt: "2027-01-01T09:59:58Z", // One second before the current assignment.
  };

  it("releases a claim when the assignee's only merged PR predates it", async () => {
    const api = setup();
    api.listLinkedPulls.mockResolvedValue([earlierMerge]);

    await expect(expireAssignments(api, now)).resolves.toBe(1);
    expect(api.unassign).toHaveBeenCalledExactlyOnceWith(42, "Learner");
    expect(api.reply).toHaveBeenCalledOnce();
  });

  it("keeps a claim with an open PR alongside an earlier merge", async () => {
    const api = setup();
    api.listLinkedPulls.mockResolvedValue([earlierMerge, pr]);

    await expect(expireAssignments(api, now)).resolves.toBe(0);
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

  it("leaves assignments alone if the linked PR lookup fails", async () => {
    const api = setup();
    api.listLinkedPulls.mockRejectedValue(
      new Error("GitHub API request failed"),
    );
    await expect(expireAssignments(api, now)).rejects.toThrow(/expiration/);
    expect(api.unassign).not.toHaveBeenCalled();
  });

  it("does not announce a release GitHub did not confirm", async () => {
    const api = setup();
    api.unassign.mockResolvedValue(false);
    await expect(expireAssignments(api, now)).rejects.toThrow(/expiration/);
    expect(api.reply).not.toHaveBeenCalled();
  });
});
