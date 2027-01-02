import { readFileSync } from "node:fs";

const repository = "d1vyom/BreakLab";
const program = "SWoC27";
const difficultyLabels = new Set(["Easy", "Medium", "Hard"]);
const local = (repo: string) => repo.toLowerCase() === repository.toLowerCase();

type Issue = { number: number; labels: string[]; repo: string };
type Pull = {
  state: string;
  title: string;
  body: string;
  labels: string[];
  linked: Issue[];
};
export type LabelApi = {
  readPull(number: number): Promise<Pull>;
  readIssue(number: number): Promise<Issue | null>;
  add(number: number, labels: string[]): Promise<void>;
  remove(number: number, label: string): Promise<void>;
};

export function references(title: string, body: string) {
  const text = (title + "\n" + body)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(
      /^[ \t]*(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?(?:^[ \t]*\1[ \t]*$|(?![\s\S]))/gm,
      "",
    )
    .replace(/`+[^`\r\n]*`+/g, "")
    .replace(/\[[^\]\r\n]*\]\((https?:\/\/[^\s)]+)\)/gi, "$1");
  const numbers = new Set<number>();
  const pattern =
    /https?:\/\/[^\s<>()\]]+|([\w.-]+\/[\w.-]+)#([1-9]\d*)\b|(?<![\w/#])#([1-9]\d*)\b/gi;
  for (const [match, qualified, qualifiedNumber, bareNumber] of text.matchAll(
    pattern,
  )) {
    let number: string | undefined = bareNumber;
    if (qualified) {
      if (local(qualified)) number = qualifiedNumber;
    } else if (/^https?:\/\/github\.com\//i.test(match)) {
      const path = new URL(match).pathname.replace(/[.,;:!?]+$/, "");
      number = /^\/d1vyom\/breaklab\/issues\/([1-9]\d*)\/?$/i.exec(path)?.[1];
    }
    if (number && Number.isSafeInteger(Number(number)))
      numbers.add(Number(number));
  }
  return [...numbers];
}

export async function labelPull(api: LabelApi, number: number, dryRun = false) {
  const pull = await api.readPull(number);
  if (pull.state !== "OPEN") return null;
  const issues = pull.linked.filter(({ repo }) => local(repo));
  let reason = "";
  if (!issues.length) {
    const mentioned = references(pull.title, pull.body);
    if (mentioned.length > 20) {
      reason = "too many issue references";
    } else {
      for (const issueNumber of mentioned) {
        const issue = await api.readIssue(issueNumber);
        if (issue && local(issue.repo)) issues.push(issue);
      }
    }
  }
  const candidates = new Set(
    issues.flatMap(({ labels }) =>
      labels.filter((name) => difficultyLabels.has(name)),
    ),
  );
  const difficulty = candidates.size === 1 ? [...candidates][0] : null;
  if (!reason && !difficulty) {
    reason =
      candidates.size > 1
        ? "conflicting issue difficulties"
        : issues.length
          ? "no difficulty on the referenced issues"
          : "no local issue reference";
  }
  const added = [program, ...(difficulty ? [difficulty] : [])].filter(
    (name) => !pull.labels.includes(name),
  );
  const removed = difficulty
    ? pull.labels.filter(
        (name) => difficultyLabels.has(name) && name !== difficulty,
      )
    : [];
  if (!dryRun) {
    if (added.length) await api.add(number, added);
    for (const name of removed) await api.remove(number, name);
  }
  return {
    number,
    issues: issues.map((issue) => issue.number),
    difficulty,
    reason,
    added,
    removed,
  };
}

function githubApi(token: string) {
  async function request(
    path: string,
    method = "GET",
    body?: object,
    missingIsNull = false,
  ) {
    const url =
      path === "graphql"
        ? "https://api.github.com/graphql"
        : `https://api.github.com/repos/${repository}/${path}`;
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (missingIsNull && response.status === 404) return null;
    if (!response.ok)
      throw Error(`GitHub API returned HTTP ${response.status} for ${path}`);
    return response.json();
  }
  type Names = { nodes: { name: string }[] };
  const names = (labels: Names) => labels.nodes.map(({ name }) => name);
  return {
    async readPull(number: number): Promise<Pull> {
      const result = await request("graphql", "POST", {
        query: `query($number: Int!) {
          repository(owner: "d1vyom", name: "BreakLab") {
            pullRequest(number: $number) {
              state title body labels(first: 100) { nodes { name } }
              closingIssuesReferences(first: 20) {
                pageInfo { hasNextPage }
                nodes { number repository { nameWithOwner } labels(first: 100) { nodes { name } } }
              }
            }
          }
        }`,
        variables: { number },
      });
      const pull = result.data?.repository?.pullRequest;
      if (
        result.errors?.length ||
        !pull ||
        pull.closingIssuesReferences.pageInfo.hasNextPage
      )
        throw Error(`Could not verify closing issues for PR #${number}`);
      return {
        state: pull.state,
        title: pull.title,
        body: pull.body,
        labels: names(pull.labels),
        linked: pull.closingIssuesReferences.nodes.map(
          (item: {
            number: number;
            repository: { nameWithOwner: string };
            labels: Names;
          }) => ({
            number: item.number,
            repo: item.repository.nameWithOwner,
            labels: names(item.labels),
          }),
        ),
      };
    },
    async readIssue(number: number): Promise<Issue | null> {
      const issue = await request(`issues/${number}`, "GET", undefined, true);
      return issue && !issue.pull_request
        ? {
            number,
            repo: repository,
            labels: issue.labels.map(({ name }: { name: string }) => name),
          }
        : null;
    },
    async add(number: number, labels: string[]) {
      await request(`issues/${number}/labels`, "POST", { labels });
    },
    async remove(number: number, label: string) {
      await request(
        `issues/${number}/labels/${encodeURIComponent(label)}`,
        "DELETE",
        undefined,
        true,
      );
    },
    async openPulls() {
      const numbers: number[] = [];
      for (let page = 1; ; page++) {
        const rows = await request(
          `pulls?state=open&per_page=100&page=${page}`,
        );
        numbers.push(...rows.map(({ number }: { number: number }) => number));
        if (rows.length < 100) return [...new Set(numbers)];
      }
    },
  };
}

if (import.meta.main) {
  const { GH_TOKEN, GITHUB_REPOSITORY, GITHUB_EVENT_PATH } = process.env;
  if (GITHUB_REPOSITORY !== repository || !GH_TOKEN)
    throw Error("BreakLab repository context and token are required.");
  const api = githubApi(GH_TOKEN);
  const mode = process.argv[2];
  if (mode === "--preview-open" || mode === "--label-open") {
    const numbers = await api.openPulls();
    let failures = 0;
    for (const number of numbers) {
      try {
        console.log(
          JSON.stringify(
            await labelPull(api, number, mode === "--preview-open"),
          ),
        );
      } catch (error) {
        failures++;
        console.error(`PR #${number}: ${String(error)}`);
      }
    }
    if (failures) process.exitCode = 1;
  } else {
    if (!GITHUB_EVENT_PATH) throw Error("Missing pull request event payload.");
    const { number } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, "utf8"));
    if (!Number.isSafeInteger(number) || number <= 0)
      throw Error("Invalid pull request number.");
    console.log(JSON.stringify(await labelPull(api, number)));
  }
}
