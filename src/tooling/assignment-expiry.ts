const claimDurationMs = 72 * 60 * 60 * 1000;
const actionsBot = "github-actions[bot]";

export const expiryNotice =
  "When you claim an issue, open a pull request linked to it within 3 days. If there’s no linked open or merged pull request from you, the bot will release your assignment.";

const normalLogin = (login: string) => login.toLowerCase();
export const claimMarker = (login: string) =>
  `<!-- breaklab-assignment-expiry:v1:${normalLogin(login)} -->`;

type User = { login: string };
export type ClaimIssue = {
  number: number;
  state: string;
  labels: { name: string }[];
  assignees: User[];
  pull_request?: unknown;
};
type ClaimComment = { body: string; user: User | null; created_at: string };
type ClaimEvent = {
  event: string;
  assignee?: User | null;
  created_at: string;
};
export type LinkedPull = {
  repository: { nameWithOwner: string };
  author: User | null;
  state: string;
  createdAt: string;
};

export type ExpiryApi = {
  listClaimableIssues(): Promise<ClaimIssue[]>;
  getIssue(number: number): Promise<ClaimIssue>;
  listComments(number: number): Promise<ClaimComment[]>;
  listEvents(number: number): Promise<ClaimEvent[]>;
  listLinkedPulls(number: number): Promise<LinkedPull[]>;
  unassign(number: number, login: string): Promise<boolean>;
  reply(number: number, body: string): Promise<void>;
};

function claimable(issue: ClaimIssue) {
  return (
    issue.state === "open" &&
    !issue.pull_request &&
    issue.labels.some(({ name }) => name === "self-assign")
  );
}

function noticeTime(comments: ClaimComment[], login: string) {
  const notice = comments
    .slice()
    .reverse()
    .find(
      (comment) =>
        comment.user?.login === actionsBot &&
        comment.body.endsWith(claimMarker(login)),
    );
  return notice ? Date.parse(notice.created_at) : NaN;
}

type ExpiryReads = Omit<ExpiryApi, "unassign" | "reply">;
export type ClaimDecision = {
  issue: number;
  login: string;
  release: boolean;
  reason: string;
};
type Release = (issue: number, login: string) => Promise<void>;

// The only eligibility check. The live sweep and the preview both use it.
async function decide(
  api: ExpiryReads,
  issue: number,
  login: string,
  comments: ClaimComment[],
  now: number,
): Promise<ClaimDecision> {
  const keep = (reason: string) => ({ issue, login, release: false, reason });
  const noticed = noticeTime(comments, login);
  if (!Number.isFinite(noticed))
    return keep("no expiry notice, so it is a manual or older assignment");
  if (now - noticed < claimDurationMs)
    return keep(
      "can't expire before " + new Date(noticed + claimDurationMs).toISOString(),
    );

  const current = await api.getIssue(issue);
  const user = normalLogin(login);
  if (!claimable(current))
    return keep("the issue is no longer open for self-assignment");
  if (!current.assignees.some(({ login }) => normalLogin(login) === user))
    return keep("no longer assigned");

  const events = (await api.listEvents(issue)).filter(
    (event) => event.assignee && normalLogin(event.assignee.login) === user,
  );
  const latest = events
    .slice()
    .reverse()
    .find(({ event }) => event === "assigned" || event === "unassigned");
  // GitHub can attribute a bot assignment event to the assignee itself.
  // The bot-authored confirmation identifies the claim instead.
  const assigned =
    latest?.event === "assigned" ? Date.parse(latest.created_at) : NaN;
  if (
    !Number.isFinite(assigned) ||
    assigned > noticed ||
    events.some(
      ({ event, created_at }) =>
        event === "unassigned" && Date.parse(created_at) >= noticed,
    )
  )
    return keep("the expiry notice does not belong to the current assignment");

  const pulls = await api.listLinkedPulls(issue);
  if (
    pulls.some(
      (pull) =>
        pull.author &&
        normalLogin(pull.author.login) === user &&
        pull.repository.nameWithOwner.toLowerCase() === "d1vyom/breaklab" &&
        (pull.state === "OPEN" ||
          (pull.state === "MERGED" && Date.parse(pull.createdAt) >= assigned)),
    )
  )
    return keep("has a linked open or merged pull request");

  return {
    issue,
    login,
    release: true,
    reason:
      "no linked open or merged pull request since the notice at " +
      new Date(noticed).toISOString(),
  };
}

async function sweepIssue(
  api: ExpiryReads,
  issue: ClaimIssue,
  now: number,
  release?: Release,
) {
  if (!claimable(issue) || !issue.assignees.length) return [];
  const comments = await api.listComments(issue.number);
  const decisions: ClaimDecision[] = [];
  for (const { login } of issue.assignees) {
    const decision = await decide(api, issue.number, login, comments, now);
    if (decision.release) await release?.(issue.number, login);
    decisions.push(decision);
  }
  return decisions;
}

async function sweep(api: ExpiryReads, now: Date, release?: Release) {
  const issues = await api.listClaimableIssues();
  const problems: string[] = [];
  const decisions: ClaimDecision[] = [];
  for (let offset = 0; offset < issues.length; offset += 4) {
    const batch = issues.slice(offset, offset + 4);
    const results = await Promise.allSettled(
      batch.map((issue) => sweepIssue(api, issue, now.getTime(), release)),
    );
    results.forEach((result, index) => {
      if (result.status === "fulfilled") decisions.push(...result.value);
      else problems.push(`#${batch[index].number}: ${String(result.reason)}`);
    });
  }
  return { decisions, problems };
}

/** Makes the same decisions as the live sweep, without any way to act on them. */
export function previewExpirations(api: ExpiryReads, now: Date) {
  return sweep(api, now);
}

export async function expireAssignments(api: ExpiryApi, now: Date) {
  const { decisions, problems } = await sweep(api, now, async (issue, login) => {
    if (!(await api.unassign(issue, login)))
      throw Error("GitHub did not confirm removal of the assignee");
    await api.reply(
      issue,
      `@${login} Your assignment was released after three days without a linked open or merged pull request from you. This issue no longer counts toward your assignment limit.`,
    );
  });
  if (problems.length)
    throw Error("Assignment expiration failed for " + problems.join("\n"));
  return decisions.filter(({ release }) => release).length;
}
