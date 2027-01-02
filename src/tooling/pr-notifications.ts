import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

type HeadRepo = { id: number; owner: { login: string } };
type Pull = {
  number: number;
  state: string;
  user: { login: string } | null;
  head: { sha: string; ref: string; repo: HeadRepo | null };
  base: { sha: string; ref: string };
  mergeable: boolean | null;
};
type Run = {
  id: number;
  workflow_id: number;
  event: string;
  status: string;
  conclusion: string | null;
  run_attempt: number;
  head_sha: string;
  head_branch: string;
  head_repository: HeadRepo | null;
  pull_requests: { number: number }[];
};
type Event = { number?: number; ref?: string; workflow_run?: Run };
type Comment = { id: number; body: string; user: { login: string } | null };
export type GitHub = {
  get(path: string): Promise<unknown>;
  comment(number: number, body: string): Promise<void>;
  editComment(id: number, body: string): Promise<void>;
};

async function pages<T>(api: GitHub, path: string) {
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const join = path.includes("?") ? "&" : "?";
    const batch = (await api.get(
      `${path}${join}per_page=100&page=${page}`,
    )) as T[];
    rows.push(...batch);
    if (batch.length < 100) return rows;
  }
}

async function commentOnce(
  api: GitHub,
  pr: Pull,
  message: string,
  key: string,
) {
  const login = pr.user?.login;
  if (!login || !/^[a-z\d-]+(?:\[bot\])?$/i.test(login)) return;
  const marker = `<!-- breaklab-pr-notification:${key} -->`;
  const comments = await pages<Comment>(api, `issues/${pr.number}/comments`);
  if (
    comments.some(
      (c) =>
        c.user?.login === "github-actions[bot]" && c.body?.endsWith(marker),
    )
  )
    return;
  await api.comment(pr.number, `@${login} ${message}\n\n${marker}`);
}

const failed = (run: Run) =>
  run.conclusion === "failure" || run.conclusion === "timed_out";

function matchesHead(pr: Pull, run: Run) {
  return (
    pr.state === "open" &&
    pr.head.sha === run.head_sha &&
    pr.head.ref === run.head_branch &&
    pr.head.repo?.id === run.head_repository?.id
  );
}

async function checkFailure(api: GitHub, run?: Run) {
  if (
    !run ||
    run.event !== "pull_request" ||
    !failed(run) ||
    !run.head_repository
  )
    return;
  const params = new URLSearchParams({
    event: "pull_request",
    head_sha: run.head_sha,
    per_page: "1",
  });
  const {
    workflow_runs: [latest],
  } = (await api.get(
    `actions/workflows/${run.workflow_id}/runs?${params}`,
  )) as { workflow_runs: Run[] };
  if (
    latest?.id !== run.id ||
    latest.run_attempt !== run.run_attempt ||
    latest.status !== "completed" ||
    !failed(latest)
  )
    return;

  let numbers = run.pull_requests.map(({ number }) => number);
  if (!numbers.length) {
    const head = `${run.head_repository.owner.login}:${run.head_branch}`;
    const matches = (
      await pages<Pull>(
        api,
        `pulls?state=open&head=${encodeURIComponent(head)}`,
      )
    ).filter((pr) => matchesHead(pr, run));
    if (matches.length !== 1) return;
    numbers = [matches[0].number];
  }
  // Built from the IDs the API confirmed above, and never from text in the PR.
  const link = `https://github.com/d1vyom/BreakLab/actions/runs/${latest.id}/attempts/${latest.run_attempt}`;
  for (const number of new Set(numbers)) {
    const pr = (await api.get(`pulls/${number}`)) as Pull;
    if (matchesHead(pr, run))
      await commentOnce(
        api,
        pr,
        `CI checks are failing, please fix them!\n\n[See the failed Checks run](${link}).`,
        `ci:${pr.head.sha}`,
      );
  }
}

async function updateConflictNotice(api: GitHub, pr: Pull) {
  const login = pr.user?.login;
  if (!login || !/^[a-z\d-]+(?:\[bot\])?$/i.test(login)) return;

  const comments = await pages<Comment>(api, `issues/${pr.number}/comments`);
  const markerPattern =
    /<!-- breaklab-pr-notification:(conflict|conflict-resolved):([^:\s]+)(?::[^:\s]+)? -->$/;
  const latest = comments
    .filter(
      (c) =>
        c.user?.login === "github-actions[bot]" &&
        typeof c.body === "string" &&
        markerPattern.test(c.body),
    )
    .sort((a, b) => b.id - a.id)[0];
  const previous = latest?.body.match(markerPattern);

  if (pr.mergeable === true) {
    if (latest && previous?.[1] === "conflict") {
      const history = latest.body.slice(0, -previous[0].length).trimEnd();
      await api.editComment(
        latest.id,
        `${history}\n\nUpdate: This conflict was resolved when last checked.\n\n` +
          `<!-- breaklab-pr-notification:conflict-resolved:${previous[2]} -->`,
      );
    }
    return;
  }

  if (previous?.[1] === "conflict" && previous[2] === pr.head.sha) return;

  await api.comment(
    pr.number,
    `@${login} Please resolve the merge conflicts!\n\n` +
      "[Update your fork and resolve conflicts locally](https://github.com/d1vyom/BreakLab/blob/main/CONTRIBUTING.md#update-your-fork-and-resolve-conflicts).\n\n" +
      `<!-- breaklab-pr-notification:conflict:${pr.head.sha} -->`,
  );
}

async function checkConflict(
  api: GitHub,
  number: number,
  wait: (ms: number) => Promise<void>,
) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const pr = (await api.get(`pulls/${number}`)) as Pull;
    if (pr.state !== "open") return;
    if (pr.mergeable === true || pr.mergeable === false) {
      await updateConflictNotice(api, pr);
      return;
    }
    if (attempt < 3) await wait(2000);
  }
}

export async function notify(
  name: string,
  event: Event,
  api: GitHub,
  wait: (ms: number) => Promise<void> = delay,
) {
  if (name === "workflow_run") return checkFailure(api, event.workflow_run);
  if (name === "pull_request_target" && event.number)
    return checkConflict(api, event.number, wait);
  if (name === "push" && event.ref === "refs/heads/main") {
    const open = await pages<Pull>(api, "pulls?state=open&base=main");
    for (let i = 0; i < open.length; i += 5) {
      await Promise.all(
        open
          .slice(i, i + 5)
          .map(({ number }) => checkConflict(api, number, wait)),
      );
    }
  }
}

function rateLimitDelay(response: Response) {
  if (response.status !== 403 && response.status !== 429) return;
  const retryAfter = response.headers.get("retry-after");
  const exhausted = response.headers.get("x-ratelimit-remaining") === "0";
  if (!retryAfter && !exhausted && response.status !== 429) return;

  const reset = response.headers.get("x-ratelimit-reset");
  if (exhausted && !retryAfter && !reset) return Infinity;
  const retryDelay = retryAfter ? Number(retryAfter) * 1000 : 0;
  const resetDelay = exhausted && reset ? Number(reset) * 1000 - Date.now() : 0;
  return retryDelay || resetDelay ? Math.max(retryDelay, resetDelay, 1000) : 60_000;
}

export function githubApi(
  repository: string,
  token: string,
  wait: (ms: number) => Promise<void> = delay,
): GitHub {
  async function request(
    path: string,
    body?: object,
    method = body ? "POST" : "GET",
  ) {
    const send = () => fetch(
      `https://api.github.com/repos/${repository}/${path}`,
      {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      },
    );
    let response = await send();
    const retryDelay = rateLimitDelay(response);
    if (!body && retryDelay !== undefined && retryDelay <= 60_000) {
      await response.body?.cancel();
      await wait(retryDelay);
      response = await send();
    }
    if (!response.ok) {
      const rateLimited = rateLimitDelay(response) !== undefined ? " (rate limited)" : "";
      const requestId = response.headers.get("x-github-request-id");
      throw Error(
        `GitHub API returned HTTP ${response.status}${rateLimited} for ${path}` +
          (requestId ? ` (request ${requestId})` : ""),
      );
    }
    return response.json();
  }
  return {
    get: request,
    async comment(number, body) {
      await request(`issues/${number}/comments`, { body });
    },
    async editComment(id, body) {
      await request(`issues/comments/${id}`, { body }, "PATCH");
    },
  };
}

if (import.meta.main) {
  const { GH_TOKEN, GITHUB_REPOSITORY, GITHUB_EVENT_NAME, GITHUB_EVENT_PATH } =
    process.env;
  if (
    GITHUB_REPOSITORY !== "d1vyom/BreakLab" ||
    !GH_TOKEN ||
    !GITHUB_EVENT_NAME ||
    !GITHUB_EVENT_PATH
  )
    throw Error("The BreakLab GitHub Actions context and token are required.");
  const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, "utf8")) as Event;
  await notify(
    GITHUB_EVENT_NAME,
    event,
    githubApi(GITHUB_REPOSITORY, GH_TOKEN),
  );
}
