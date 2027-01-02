import { readFileSync } from "node:fs";
import {
  claimDurationMs,
  claimMarker,
  ExpirySweepError,
  expireAssignments,
  expiryNotice,
  formatSweepSummary,
  writeStepSummary,
  type ClaimIssue,
  type ExpiryApi,
  type LinkedPull,
} from "./assignment-expiry.ts";

const pageSize = 100;
const maxOpenIssues = 5;
const whatsAppLine =
  "Please join the [BreakLab WhatsApp discussion group](https://chat.whatsapp.com/J1kCN1IrLVi64zhe4EKOyc) for project updates and support.";
const starLine = "Also, A star on this repository would be appreciated!";

export type AssignmentEvent = {
  action: string;
  issue: { number: number; pull_request?: unknown };
  comment: { body: string; user: { login: string; type: string } };
};

type Assignee = { login: string };
type Issue = {
  state: string;
  labels: { name: string }[];
  assignees: Assignee[];
};
type AssignedItem = { number: number; pull_request?: unknown };

type AssignmentApi = {
  getIssue(number: number): Promise<Issue>;
  listAssigned(login: string, page: number): Promise<AssignedItem[]>;
  assign(number: number, login: string): Promise<boolean>;
  unassign(number: number, login: string): Promise<boolean>;
  reply(number: number, body: string): Promise<void>;
};

function hasAssignee(issue: Issue, login: string) {
  return issue.assignees.some(
    (user) => user.login.toLowerCase() === login.toLowerCase(),
  );
}

function unavailable(issue: Issue, login: string) {
  if (issue.state !== "open") return "This issue is closed.";
  if (hasAssignee(issue, login))
    return "You’re already assigned to this issue.";
  if (issue.assignees.length) return "This issue already has an assignee.";
  if (!issue.labels.some((label) => label.name === "self-assign"))
    return "A maintainer needs to assign this issue. Look for the `self-assign` label to claim another issue.";
}

/** The exact five-day mark in the reader's own timezone, plus the reason the
 * release can arrive later than it: the sweep runs hourly. */
function deadlineNotice(now: Date) {
  const due = Math.floor((now.getTime() + claimDurationMs) / 1000);
  return `The linked pull request is due by <t:${due}:f> (<t:${due}:R>). The sweep runs hourly, so the assignment is released at the first sweep after that unless a linked open or merged pull request exists.`;
}

export async function handleAssignment(
  event: AssignmentEvent,
  api: AssignmentApi,
  now = new Date(),
) {
  const { issue, action, comment } = event;
  const command = comment.body.trim();
  if (
    action !== "created" ||
    issue.pull_request ||
    comment.user.type !== "User" ||
    (command !== "/assign" && command !== "/unassign")
  )
    return;

  const { number } = issue;
  const { login } = comment.user;
  const reply = (body: string, claimed = false) =>
    api.reply(
      number,
      [
        body,
        ...(command === "/assign" ? [expiryNotice] : []),
        whatsAppLine,
        starLine,
        ...(claimed ? [claimMarker(login)] : []),
      ].join("\n\n"),
    );
  const current = await api.getIssue(number);
  if (command === "/unassign") {
    if (current.state !== "open") return reply("This issue is closed.");
    if (!hasAssignee(current, login))
      return reply("You aren’t assigned to this issue.");

    const removed = await api.unassign(number, login);
    return reply(
      removed
        ? "You’re no longer assigned to this issue. Your assignment slot is now free."
        : "GitHub could not unassign you from this issue. Please ask a maintainer for help.",
    );
  }

  const reason = unavailable(current, login);
  if (reason) return reply(reason);

  const numbers: number[] = [];
  for (let page = 1; ; page++) {
    const items = await api.listAssigned(login, page);
    numbers.push(
      ...items.filter((item) => !item.pull_request).map((item) => item.number),
    );
    if (numbers.length >= maxOpenIssues) {
      const examples = numbers
        .slice(0, maxOpenIssues)
        .map((id) => "#" + id)
        .join(", ");
      return reply(
        `You’ve reached the limit of ${maxOpenIssues} open issues per person. Your assigned issues include ${examples}. ` +
          "Wait for a completed issue to close or use `/unassign` to free a slot before claiming another.",
      );
    }
    if (items.length < pageSize) break;
  }

  // Recheck in case a maintainer changed the issue while we counted assignments.
  const latest = unavailable(await api.getIssue(number), login);
  if (latest) return reply(latest);

  const confirmed = await api.assign(number, login);
  await reply(
    confirmed
      ? "Assigned to @" +
          login +
          ". Please share your approach here before opening a PR.\n\n" +
          deadlineNotice(now)
      : "GitHub could not assign you to this issue. Please ask a maintainer for help.",
    confirmed,
  );
}

type LinkedResponse = {
  errors?: unknown[];
  data?: {
    repository: {
      issue: {
        timelineItems: {
          nodes: ({ source?: LinkedPull; subject?: LinkedPull } | null)[];
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
        };
      } | null;
    } | null;
  };
};

const linkedQuery = `query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      timelineItems(first: 100, after: $after, itemTypes: [CROSS_REFERENCED_EVENT, CONNECTED_EVENT]) {
        nodes {
          ... on CrossReferencedEvent { source { ...LinkedPull } }
          ... on ConnectedEvent { subject { ...LinkedPull } }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}
fragment LinkedPull on PullRequest {
  author { login }
  repository { nameWithOwner }
  state
  createdAt
}`;

export function githubApi(
  repository: string,
  token: string,
): AssignmentApi & ExpiryApi {
  async function request<T>(
    path: string,
    body?: object,
    method = body ? "POST" : "GET",
  ): Promise<T> {
    const response = await fetch(
      path === "/graphql"
        ? "https://api.github.com/graphql"
        : "https://api.github.com/repos/" + repository + path,
      {
        method,
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok)
      throw new Error(
        "GitHub API returned HTTP " + response.status + " for " + path,
      );
    return (await response.json()) as T;
  }

  async function pages<T>(path: string) {
    const separator = path.includes("?") ? "&" : "?";
    const records: T[] = [];
    for (let page = 1; ; page++) {
      const items = await request<T[]>(
        `${path}${separator}per_page=${pageSize}&page=${page}`,
      );
      records.push(...items);
      if (items.length < pageSize) return records;
    }
  }

  return {
    getIssue: (number) => request<ClaimIssue>("/issues/" + number),
    listClaimableIssues: () =>
      pages<ClaimIssue>("/issues?state=open&labels=self-assign&assignee=%2A"),
    listComments: (number) => pages(`/issues/${number}/comments`),
    listEvents: (number) => pages(`/issues/${number}/events`),
    async listLinkedPulls(number) {
      const [owner, name] = repository.split("/");
      const pulls: LinkedPull[] = [];
      let after: string | null = null;
      for (;;) {
        const result: LinkedResponse = await request<LinkedResponse>(
          "/graphql",
          {
            query: linkedQuery,
            variables: { owner, name, number, after },
          },
        );
        const timeline = result.data?.repository?.issue?.timelineItems;
        if (result.errors?.length || !timeline)
          throw Error(`Could not verify linked pull requests for #${number}`);
        for (const node of timeline.nodes) {
          const pull = node?.source ?? node?.subject;
          if (pull?.repository && pull.state) pulls.push(pull);
        }
        if (!timeline.pageInfo.hasNextPage) return pulls;
        after = timeline.pageInfo.endCursor;
        if (!after) throw Error(`Missing timeline cursor for #${number}`);
      }
    },
    listAssigned: (login, page) => {
      const params = new URLSearchParams({
        state: "open",
        assignee: login,
        page: String(page),
        per_page: String(pageSize),
      });
      return request<AssignedItem[]>("/issues?" + params);
    },
    assign: async (number, login) => {
      const result = await request<Issue>("/issues/" + number + "/assignees", {
        assignees: [login],
      });
      return hasAssignee(result, login);
    },
    unassign: async (number, login) => {
      const result = await request<Issue>(
        "/issues/" + number + "/assignees",
        { assignees: [login] },
        "DELETE",
      );
      return !hasAssignee(result, login);
    },
    reply: async (number, body) => {
      await request("/issues/" + number + "/comments", { body });
    },
  };
}

if (import.meta.main) {
  const { GH_TOKEN, GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_REPOSITORY } =
    process.env;
  if (
    !GH_TOKEN ||
    !GITHUB_EVENT_PATH ||
    GITHUB_REPOSITORY !== "d1vyom/BreakLab"
  ) {
    throw new Error(
      "GitHub Actions context and repository token are required.",
    );
  }
  const api = githubApi(GITHUB_REPOSITORY, GH_TOKEN);
  if (GITHUB_EVENT_NAME === "schedule") {
    // The summary goes to the run page, so a maintainer can tell protected
    // claims from idle ones without reading the log.
    const writeSummary = (markdown: string) =>
      console.log(writeStepSummary(markdown));
    try {
      const summary = await expireAssignments(api, new Date());
      writeSummary(formatSweepSummary(summary));
      console.log(`Released ${summary.released} expired assignment(s).`);
      if (summary.deferred)
        console.log(`Left ${summary.deferred} for a later sweep.`);
    } catch (error) {
      if (error instanceof ExpirySweepError) writeSummary(formatSweepSummary(error.summary));
      throw error;
    }
  } else {
    const event = JSON.parse(
      readFileSync(GITHUB_EVENT_PATH, "utf8"),
    ) as AssignmentEvent;
    await handleAssignment(event, api);
  }
}
