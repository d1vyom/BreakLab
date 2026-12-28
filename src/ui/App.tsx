import { useLayoutEffect, useSyncExternalStore } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Search,
  CodeXml,
  ListChecks,
  GitPullRequest,
  FlaskConical,
} from "lucide-react";
import { catalog, type Lab } from "../content";
import { load, roles, type Role, type Progress } from "../session";
import { expectation } from "../grading/roles";
import { Art } from "./Art";
import { actionLabel } from "./Simulation";
import { Workbench } from "./Workbench";
import s from "./App.module.css";

const repo = "https://github.com/d1vyom/BreakLab";
const order = ["vanishing-cart", "coupon-boundary", "stale-search"];
const labs = [
  ...order.flatMap((id) => catalog.filter((lab) => lab.id === id)),
  ...catalog.filter((lab) => !order.includes(lab.id)),
];
const icons = {
  detective: Search,
  tester: ListChecks,
  developer: CodeXml,
  reviewer: GitPullRequest,
};
export const title = (role: Role) => role[0].toUpperCase() + role.slice(1);
export const link = (lab: Lab, role: Role | "debrief") =>
  "#/lab/" + lab.id + "/" + role;
const number = (lab: Lab) => String(labs.indexOf(lab) + 1).padStart(2, "0");
export const next = (p: Progress) => roles.find((r) => !p.earned[r]);
export function Count({ p }: { p: Progress }) {
  return (
    <span className={s.count}>
      {roles.filter((r) => p.earned[r]).length} of 4 roles complete
    </span>
  );
}
export function Tabs({
  lab,
  p,
  active,
}: {
  lab: Lab;
  p: Progress;
  active?: Role;
}) {
  return (
    <nav
      aria-label={lab.title + " roles"}
      className={active ? s.tabs : s.paths}
    >
      {roles.map((r) => {
        const Icon = p.earned[r] ? Check : icons[r];
        return (
          <a
            key={r}
            href={link(lab, r)}
            aria-current={r === active ? "page" : undefined}
          >
            <Icon />
            {title(r)}
            {p.earned[r] && <span className={s.sr}> completed</span>}
          </a>
        );
      })}
    </nav>
  );
}
function Author({ lab }: { lab: Lab }) {
  return (
    <>
      by <a href={lab.author.url}>{lab.author.name}</a>
    </>
  );
}
function Credits({ lab }: { lab: Lab }) {
  return (
    <section className={s.credits} aria-label="Credits">
      <p>
        Lab <Author lab={lab} />
      </p>
      {lab.credits && lab.credits.length > 0 && (
        <ul aria-label="Additional credits">
          {lab.credits.map((credit) => (
            <li key={credit.url}>
              {credit.role}: <a href={credit.url}>{credit.name}</a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
function Library() {
  const entries = labs.map((lab) => ({ lab, p: load(lab) }));
  const recent = [...entries].sort((a, b) => b.p.visited - a.p.visited);
  const first = recent.find((e) => next(e.p)) ?? recent[0];
  return (
    <>
      <div className={s.intro}>
        <h1>Debugging labs</h1>
        <p>
          One bug, four roles. Reproduce it, write a test, fix the code and
          review a patch.
        </p>
      </div>
      {[first, ...entries.filter((e) => e !== first)].map(({ lab, p }, i) => {
        const featured = i === 0;
        const target = !next(p)
          ? "debrief"
          : p.visited
            ? p.lastRole
            : "detective";
        return (
          <article className={featured ? s.feature : s.row} key={lab.id}>
            <div className={s.art}>
              <Art kind={lab.view.kind} />
            </div>
            <div className={s.summary}>
              <div className={s.meta}>
                <b>Lab {number(lab)}</b>
                {lab.concept}
                <span>{lab.difficulty}</span>
              </div>
              <h2>
                <a href={link(lab, target)}>
                  {featured ? lab.report : lab.title}
                </a>
              </h2>
              <div className={s.byline}>
                {featured && <>{lab.title} </>}
                <Author lab={lab} />
              </div>
              {featured && (
                <div className={s.actions}>
                  <a
                    className={s.primary}
                    href={link(lab, target)}
                    aria-label={
                      target === "debrief"
                        ? "View debrief: " + lab.title
                        : (p.visited ? "Resume " : "Start investigating: ") +
                          title(target) +
                          ": " +
                          lab.title
                    }
                  >
                    {target === "debrief"
                      ? "View debrief"
                      : p.visited
                        ? "Resume " + title(target)
                        : "Start investigating"}
                    <ArrowRight />
                  </a>
                  <Count p={p} />
                </div>
              )}
            </div>
            {!featured && (
              <div className={s.edge}>
                <Count p={p} />
                <a
                  href={link(lab, target)}
                  aria-label={
                    target === "debrief"
                      ? "Debrief: " + lab.title
                      : (p.visited ? "Resume " : "Open lab: ") +
                        title(target) +
                        ": " +
                        lab.title
                  }
                >
                  {target === "debrief"
                    ? "Debrief"
                    : p.visited
                      ? "Resume"
                      : "Open lab"}
                  <ArrowRight />
                </a>
              </div>
            )}
            <Tabs lab={lab} p={p} />
          </article>
        );
      })}
    </>
  );
}
export function Diff({ lab, source }: { lab: Lab; source: string }) {
  const old = lab.original.trimEnd().split("\n"),
    updated = source.trimEnd().split("\n");
  while (old.length && old[0] === updated[0]) {
    old.shift();
    updated.shift();
  }
  while (old.length && old.at(-1) === updated.at(-1)) {
    old.pop();
    updated.pop();
  }
  return (
    <div className={s.diff}>
      <div>
        <span>Removed</span>
        <pre>{old.join("\n") || "—"}</pre>
      </div>
      <div>
        <span>Added</span>
        <pre>{updated.join("\n") || "—"}</pre>
      </div>
    </div>
  );
}
function Debrief({ lab }: { lab: Lab }) {
  const p = load(lab),
    remaining = next(p),
    other = labs.find((l) => l !== lab && next(load(l))),
    accepted = p.accepted,
    field = accepted && lab.view.fields.find((f) => f.path === accepted.field),
    expected = accepted && expectation(lab, accepted);
  return (
    <article className={s.paper}>
      <Count p={p} />
      <h1 tabIndex={-1}>{lab.title} · Debrief</h1>
      <div>
        <small>Revision {lab.revision}</small>
      </div>
      {remaining ? (
        <>
          <a className={s.primary} href={link(lab, remaining)}>
            Resume {title(remaining)}
          </a>
          <Credits lab={lab} />
        </>
      ) : (
        <>
          <p>{lab.debrief}</p>
          {accepted && (
            <>
              <h2>Accepted regression test</h2>
              <ol
                className={s.steps}
                aria-label="Accepted regression test steps"
              >
                {accepted.actions.map((_, i) => (
                  <li key={i}>
                    <span>
                      {i + 1}. {actionLabel(lab, accepted.actions, i)}
                    </span>
                  </li>
                ))}
              </ol>
              <p>
                <strong>Selected field:</strong>{" "}
                {field?.label ?? accepted.field}
              </p>
              <p>
                <strong>Expected value:</strong>{" "}
                <code>
                  {field?.format === "rupees" && expected !== undefined
                    ? "₹" + String(expected)
                    : field?.format === "first" && expected === ""
                      ? "No results"
                      : String(expected ?? "")}
                </code>
              </p>
            </>
          )}
          <Diff lab={lab} source={lab.reference} />
          <h2>Patch review</h2>
          {lab.candidates.map((c) => (
            <p key={c.id}>
              <strong>{c.title}</strong> · {c.pitfall}
            </p>
          ))}
          <Credits lab={lab} />
          <div className={s.actions}>
            {other ? (
              <a className={s.primary} href={link(other, next(load(other))!)}>
                Next lab · {other.title}
                <ArrowRight />
              </a>
            ) : (
              <a href="#/contribute">Contribute</a>
            )}
            <a href="#/">Library</a>
            <a href={link(lab, "detective")}>Replay</a>
          </div>
        </>
      )}
      <Tabs lab={lab} p={p} />
    </article>
  );
}
function Contribute() {
  return (
    <article className={s.paper}>
      <span className={s.meta}>Open source</span>
      <h1>Contribute a lab</h1>
      <p>
        Bring a bug you wish someone had explained. Start with a short report
        and the smallest sequence that reproduces it.
      </p>
      <div className={s.actions}>
        <a className={s.primary} href={repo + "/issues/new?template=lab.yml"}>
          Propose a lab <ArrowUpRight />
        </a>
        <a href={repo + "/issues"}>Browse issues</a>
      </div>
      <h2>Inside a lab folder</h2>
      <p>
        Copy the{" "}
        <a href={repo + "/tree/main/labs/vanishing-cart"}>
          Vanishing cart example
        </a>{" "}
        into a new folder under <code>labs/</code>. Set the report, hints and
        author credit in <code>manifest.json</code> and choose controls in{" "}
        <code>view.json</code>.
      </p>
      <p>
        Pair a broken <code>original.js</code> with a working{" "}
        <code>reference.js</code>. Include review patches, their verdicts in{" "}
        <code>candidates.json</code> and expected states for every event in{" "}
        <code>fixtures.json</code>.
      </p>
      <a href={repo + "/blob/main/CONTRIBUTING.md"}>
        Read the author guide <ArrowUpRight />
      </a>
    </article>
  );
}
// The page and its title both come from the hash, so they cannot disagree.
function resolve(hash: string) {
  if (hash === "#/") return { heading: "Debugging labs", page: <Library /> };
  if (hash === "#/contribute")
    return { heading: "Contribute a lab", page: <Contribute /> };
  const match = /^#\/lab\/([^/]+)\/([^/]+)$/.exec(hash);
  const lab = catalog.find((l) => l.id === match?.[1]),
    role = roles.find((r) => r === match?.[2]);
  if (lab && role)
    return {
      heading: title(role) + " · " + lab.title,
      page: <Workbench lab={lab} role={role} number={number(lab)} />,
    };
  if (lab && match?.[2] === "debrief")
    return {
      heading: lab.title + " · Debrief",
      page: <Debrief lab={lab} />,
    };
  return {
    heading: "Lab or role unavailable",
    page: (
      <article className={s.paper}>
        <h1>Lab or role unavailable</h1>
        <a href="#/">All labs</a>
      </article>
    ),
  };
}
const currentHash = () => {
  const hash = location.hash || "#/";
  return hash.length > 2 && hash.endsWith("/") ? hash.slice(0, -1) : hash;
};
function onHashChange(change: () => void) {
  window.addEventListener("hashchange", change);
  return () => window.removeEventListener("hashchange", change);
}
export function App() {
  // This rechecks the hash after subscribing, so an early change is not lost.
  const hash = useSyncExternalStore(onHashChange, currentHash);
  const { heading, page } = resolve(hash);
  useLayoutEffect(() => {
    const h = document.querySelector("h1");
    if (h) {
      h.tabIndex = -1;
      h.focus({ preventScroll: true });
    }
    document.title = heading + " · BreakLab";
    window.scrollTo(0, 0);
  }, [hash, heading]);
  return (
    <>
      <header className={s.header}>
        <nav aria-label="Main">
          <a className={s.logo} href="#/">
            <FlaskConical />
            BreakLab
          </a>
          <a href="#/" aria-current={hash === "#/" ? "page" : undefined}>
            Labs
          </a>
          <a
            href="#/contribute"
            aria-current={hash === "#/contribute" ? "page" : undefined}
          >
            Contribute
          </a>
          <a href={repo}>
            GitHub
            <ArrowUpRight />
          </a>
        </nav>
      </header>
      <main key={hash}>{page}</main>
      <footer>
        BreakLab · JavaScript practice{" "}
        <span>Progress stays in this browser</span>
      </footer>
    </>
  );
}
