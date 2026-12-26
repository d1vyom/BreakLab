import { describe, expect, it, vi } from "vitest";
import { handleAssignment, type AssignmentEvent } from "./assign-issue";

const event: AssignmentEvent = {
  action: "created",
  issue: { number: 23 },
  comment: { body: "/assign", user: { login: "learner", type: "User" } },
};
const open = {
  state: "open",
  labels: [{ name: "self-assign" }],
  assignees: [],
};

function setup() {
  return {
    getIssue: vi.fn().mockResolvedValue(open),
    listAssigned: vi.fn().mockResolvedValue([]),
    assign: vi.fn().mockResolvedValue(true),
    reply: vi.fn().mockResolvedValue(undefined),
  };
}

describe("/assign", () => {
  it.each(["/assign @other", "Please /assign", "/Assign", "/assign\nthanks"])(
    "ignores %s",
    async (body) => {
      const api = setup();
      await handleAssignment(
        { ...event, comment: { ...event.comment, body } },
        api,
      );
      expect(api.getIssue).not.toHaveBeenCalled();
    },
  );

  it("ignores edited comments, pull requests and bots", async () => {
    const api = setup();
    await handleAssignment({ ...event, action: "edited" }, api);
    await handleAssignment(
      { ...event, issue: { ...event.issue, pull_request: {} } },
      api,
    );
    await handleAssignment(
      {
        ...event,
        comment: { ...event.comment, user: { login: "app[bot]", type: "Bot" } },
      },
      api,
    );
    expect(api.getIssue).not.toHaveBeenCalled();
  });

  it.each([
    { ...open, state: "closed" },
    { ...open, labels: [{ name: "SWoC 2027" }] },
    { ...open, assignees: [{ login: "another" }] },
  ])("rejects an unavailable issue", async (issue) => {
    const api = setup();
    api.getIssue.mockResolvedValue(issue);
    await handleAssignment(event, api);
    expect(api.assign).not.toHaveBeenCalled();
    expect(api.reply).toHaveBeenCalledOnce();
  });

  it("allows a second issue and assigns only the commenter", async () => {
    const api = setup();
    api.listAssigned.mockResolvedValue([
      { number: 10 },
      { number: 20, pull_request: {} },
    ]);
    await handleAssignment(event, api);
    expect(api.listAssigned).toHaveBeenCalledWith("learner", 1);
    expect(api.assign).toHaveBeenCalledWith(23, "learner");
    expect(api.reply).toHaveBeenCalledWith(
      23,
      expect.stringContaining("Assigned"),
    );
  });

  it("counts all open issues without depending on program labels", async () => {
    const api = setup();
    api.listAssigned.mockResolvedValue([
      { number: 10, labels: [{ name: "ECWoC 2027" }] },
      { number: 20, labels: [{ name: "SWoC 2027" }] },
    ]);
    await handleAssignment(event, api);
    expect(api.assign).not.toHaveBeenCalled();
    expect(api.reply).toHaveBeenCalledWith(
      23,
      expect.stringContaining("#10, #20"),
    );
  });

  it("counts issues beyond a page of assigned pull requests", async () => {
    const api = setup();
    api.listAssigned
      .mockResolvedValueOnce(
        Array.from({ length: 100 }, (_, i) => ({
          number: i + 100,
          pull_request: {},
        })),
      )
      .mockResolvedValueOnce([{ number: 10 }, { number: 20 }]);
    await handleAssignment(event, api);
    expect(api.listAssigned).toHaveBeenCalledWith("learner", 2);
    expect(api.assign).not.toHaveBeenCalled();
  });

  it("does not claim success when GitHub refuses the assignment", async () => {
    const api = setup();
    api.assign.mockResolvedValue(false);
    await handleAssignment(event, api);
    expect(api.reply).toHaveBeenCalledWith(
      23,
      expect.stringContaining("could not"),
    );
  });
});
