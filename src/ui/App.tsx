import { Guide, Header, Hero } from "./Home";
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  Search,
  CodeXml,
  ListChecks,
  GitPullRequest,
} from "lucide-react";
import { actionLabel, catalog, type Lab } from "../content";
import {
  libraryOrders,
  orderLabels,
  orderLabs,
  type LibraryOrder,
} from "./libraryOrder";
import {
  load,
  onWrite,
  roles,
  useSavedProgress,
  type Role,
  type Progress,
} from "../session";
import { toggleBookmark, useBookmarks } from "../session/bookmarks";
import { expectation } from "../grading/roles";
import { Art } from "./Art";
import { Backup, BookmarkBackup } from "./Backup";
import { ExportTest } from "./ExportTest";
import { Workbench } from "./Workbench";
import { resultCountText } from "./resultCount";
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
export const roleUrl = (lab: Lab, role: Role) =>
  location.href.split("#")[0].split("?")[0] + link(lab, role);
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
function recentLab() {
  const entries = labs
    .map((lab) => ({ lab, p: load(lab) }))
    .sort((a, b) => b.p.visited - a.p.visited);
  return entries.find((e) => next(e.p)) ?? entries[0];
}

const difficulties = ["All", ...new Set(labs.map((l) => l.difficulty))];
const completions = ["All", "Not started", "In progress", "Completed"];
function completion(lab: Lab) {
  const p = load(lab);
  const earned = roles.filter((role) => p.earned[role]).length;
  return earned === 0
    ? "Not started"
    : earned === roles.length
      ? "Completed"
      : "In progress";
}
// Share portable filters in the URL; keep personal preferences in history.
const maxSearchLength = 256;

function invalidSearchCharacter(character: string) {
  const code = character.charCodeAt(0);
  return code < 32 || code === 127 || character === "\uFFFD";
}

function validSearch(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length > maxSearchLength ||
    Array.from(value).some(invalidSearchCharacter)
  )
    return "";
  return value;
}

function normalizeSearch(value: string): string {
  return Array.from(value, (character) =>
    invalidSearchCharacter(character) ? " " : character,
  ).join("");
}

function directoryHash(filters: {
  difficulty: string;
  search: string;
  completion: string;
}) {
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.difficulty !== "All")
    params.set("difficulty", filters.difficulty);
  if (filters.completion !== "All")
    params.set("completion", filters.completion);
  const query = params.toString();
  return query ? "#/labs?" + query : "#/labs";
}

function savedFilters() {
  let { difficulty, search, completion } = history.state ?? {};
  const { order, bookmarks } = history.state ?? {};
  const queryStart = location.hash.indexOf("?");
  if (queryStart !== -1) {
    const params = new URLSearchParams(location.hash.slice(queryStart + 1));
    const single = (key: string) =>
      params.getAll(key).length === 1 ? params.get(key) : null;

    difficulty = single("difficulty");
    search = single("search");
    completion = single("completion");
  }
  return {
    difficulty: difficulties.includes(difficulty) ? difficulty : "All",
    search: validSearch(search),
    completion: completions.includes(completion) ? completion : "All",
    order: libraryOrders.includes(order)
      ? (order as LibraryOrder)
      : "recommended",
    bookmarks: bookmarks === true,
  };
}

function Library({ directory = false }: { directory?: boolean }) {
  useSavedProgress(labs);
  const saved = directory ? savedFilters() : undefined;
  const [difficulty, setDifficulty] = useState(saved?.difficulty ?? "All");
  const [search, setSearch] = useState(saved?.search ?? "");
  const [completionFilter, setCompletionFilter] = useState(
    saved?.completion ?? "All",
  );
  const [order, setOrder] = useState<LibraryOrder>(
    saved?.order ?? "recommended",
  );
  const [bookmarksOnly, setBookmarksOnly] = useState(saved?.bookmarks ?? false);
  const bookmarks = useBookmarks();
  // Count saved IDs in the whole catalog, not just the filtered cards.
  const bookmarkedCount = labs.filter((lab) =>
    bookmarks.includes(lab.id),
  ).length;
  const pendingSave = useRef<{
    difficulty: string;
    search: string;
    completion: string;
    order: LibraryOrder;
    bookmarks: boolean;
  } | null>(null);
  const flushSave = () => {
    if (!directory || !pendingSave.current) return;
    const filters = pendingSave.current;
    pendingSave.current = null;
    if (currentHash() !== "#/labs") return;
    history.replaceState(filters, "", directoryHash(filters));
  };
  const saveFilters = (
    nextDifficulty: string,
    nextSearch: string,
    nextCompletion: string,
    nextOrder: LibraryOrder = order,
    nextBookmarks: boolean = bookmarksOnly,
  ) => {
    if (!directory) return;
    pendingSave.current = {
      difficulty: nextDifficulty,
      search: nextSearch,
      completion: nextCompletion,
      order: nextOrder,
      bookmarks: nextBookmarks,
    };
    queueMicrotask(flushSave);
  };
  useEffect(() => {
    if (!directory) return;
    const follow = ({ target }: MouseEvent) => {
      if (target instanceof Element && target.closest("a")) flushSave();
    };
    const restore = () => {
      if (currentHash() !== "#/labs") return;
      pendingSave.current = null;
      const saved = savedFilters();
      // Older directory entries stored portable filters only in history.state.
      if (!location.hash.includes("?")) {
        const hash = directoryHash(saved);
        if (hash !== "#/labs") history.replaceState(history.state, "", hash);
      }
      setDifficulty(saved.difficulty);
      setSearch(saved.search);
      setCompletionFilter(saved.completion);
      setOrder(saved.order);
      setBookmarksOnly(saved.bookmarks);
    };
    restore();
    window.addEventListener("hashchange", restore);
    window.addEventListener("popstate", restore);
    window.addEventListener("click", follow, true);
    window.addEventListener("beforeunload", flushSave);
    return () => {
      flushSave();
      window.removeEventListener("hashchange", restore);
      window.removeEventListener("popstate", restore);
      window.removeEventListener("click", follow, true);
      window.removeEventListener("beforeunload", flushSave);
    };
  }, [directory]);
  const searchRef = useRef<HTMLInputElement>(null);
  const watchCard = useCallback((card: HTMLElement | null) => {
    if (!card) return;
    // Ref cleanup runs before a removed card loses its focused link.
    return () => {
      if (card.contains(document.activeElement)) searchRef.current?.focus();
    };
  }, []);
  const recommended = recentLab();
  const first = recommended.lab;
  const allCompleted = !next(recommended.p);
  const filtered = [first, ...labs.filter((l) => l !== first)].filter(
    (l) =>
      (difficulty === "All" || difficulty === l.difficulty) &&
      (completionFilter === "All" || completionFilter === completion(l)) &&
      [
        l.title,
        l.concept,
        l.author.name,
        l.report,
        ...(l.credits ?? []).map((person) => person.name),
      ].some((v) =>
        v.toLowerCase().includes(search.trim().toLowerCase()),
      ) &&
      (!directory || !bookmarksOnly || bookmarks.includes(l.id)),
  );
  const resetFilters = () => {
    setSearch("");
    setDifficulty("All");
    setCompletionFilter("All");
    setBookmarksOnly(false);
    saveFilters("All", "", "All", order, false);
    searchRef.current?.focus();
  };
  const hasActiveFilters =
    search.trim() !== "" ||
    difficulty !== "All" ||
    completionFilter !== "All" ||
    bookmarksOnly;

  // The catalog order is the default; the title order sorts the filtered list.
  const ordered = orderLabs(filtered, order);
  const resultSummary =
    bookmarksOnly && bookmarkedCount === 0
      ? "You have no bookmarked labs yet."
      : resultCountText(filtered.length);
  // The progress totals describe the catalog, independently of the visible cards.
  const catalogCompletions = directory ? labs.map(completion) : [];
  const completed = catalogCompletions.filter(
    (state) => state === "Completed",
  ).length;
  const inProgress = catalogCompletions.filter(
    (state) => state === "In progress",
  ).length;
  const CardHeading = directory ? "h2" : "h3";
  return (
    <section
      className={directory ? s.directory : s.gallery}
      aria-label="Lab library"
    >
      <div className={s.catalogHead} data-reveal={!directory || undefined}>
        {directory ? (
          <h1>Debugging labs</h1>
        ) : (
          <>
            <h2>
              Choose your next <em>lab.</em>
            </h2>
            <a href="#/labs">
              Explore all labs <ArrowRight />
            </a>
          </>
        )}
      </div>
      {!directory && allCompleted && (
        <nav className={s.catalogProgress} aria-label="Next steps">
          <span>All labs completed.</span>{" "}
          <a href={link(first, "debrief")}>Review {first.title} debrief</a>{" "}
          <a href="#/contribute">Contribute a lab</a>
        </nav>
      )}
      {directory && (
        <section className={s.catalogProgress} aria-label="Catalog progress">
          <span>All labs</span>
          <span>
            <strong>{completed}</strong> completed
          </span>
          <span>
            <strong>{inProgress}</strong> in progress
          </span>
        </section>
      )}
      <div className={s.filters}>
        {difficulties.map((d) => (
          <button
            key={d}
            aria-pressed={d === difficulty}
            onClick={() => {
              setDifficulty(d);
              saveFilters(d, search, completionFilter);
            }}
          >
            {d}
          </button>
        ))}
        {directory && (
          <button
            aria-pressed={bookmarksOnly}
            aria-label="Bookmarks"
            aria-describedby="bookmark-count"
            onClick={() => {
              setBookmarksOnly(!bookmarksOnly);
              saveFilters(
                difficulty,
                search,
                completionFilter,
                order,
                !bookmarksOnly,
              );
            }}
          >
            <Bookmark aria-hidden="true" />
            Bookmarks <span id="bookmark-count">({bookmarkedCount})</span>
          </button>
        )}
        {directory && (
          <label>
            Completion{" "}
            <select
              value={completionFilter}
              onChange={(e) => {
                setCompletionFilter(e.target.value);
                saveFilters(difficulty, search, e.target.value);
              }}
              aria-describedby="completion-help"
            >
              {completions.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
        )}
        {directory && (
          <label>
            Order{" "}
            <select
              value={order}
              onChange={(e) => {
                const next = e.target.value as LibraryOrder;
                setOrder(next);
                saveFilters(difficulty, search, completionFilter, next);
              }}
            >
              {libraryOrders.map((value) => (
                <option key={value} value={value}>
                  {orderLabels[value]}
                </option>
              ))}
            </select>
          </label>
        )}
        {directory && (
          <input
            ref={searchRef}
            type="search"
            maxLength={maxSearchLength}
            placeholder="Search labs, topics or authors"
            aria-label="Search labs"
            aria-describedby="lab-search-help"
            value={search}
            onChange={(e) => {
              const next = normalizeSearch(e.target.value);
              setSearch(next);
              saveFilters(difficulty, next, completionFilter);
            }}
          />
        )}
      </div>
      {directory && (
        <p id="completion-help">
          Not started: no earned roles, including visited labs. In progress: 1–3
          roles. Completed: all 4 roles.
        </p>
      )}
      {directory && <p id="lab-search-help">Search by lab, topic or author.</p>}
      {directory ? (
        <div role="status" aria-live="polite" className={s.resultStatus}>
          {resultSummary}
          {hasActiveFilters && (
            <>
              {" "}
              <button onClick={resetFilters}>Reset filters</button>
            </>
          )}
        </div>
      ) : (
        !filtered.length && (
          <div role="status">
            No labs match these filters.{" "}
            <button onClick={resetFilters}>Reset filters</button>
          </div>
        )
      )}
      <div className={s.cards}>
        {ordered.map((lab) => {
          const p = load(lab);
          const target = !next(p)
            ? "debrief"
            : p.visited
              ? p.lastRole
              : "detective";
          const verb =
            target === "debrief"
              ? lab === first
                ? "View debrief"
                : "Debrief"
              : p.visited
                ? "Resume"
                : "Open lab";
          return (
            <article
              className={s.card}
              key={lab.id}
              ref={directory ? watchCard : undefined}
            >
              <div className={s.art}>
                <Art kind={lab.view.kind} />
              </div>
              <div className={s.meta}>
                {lab.concept}
                <span>{lab.difficulty}</span>
              </div>
              <CardHeading>
                <a href={link(lab, target)}>{lab.title}</a>
              </CardHeading>
              <div className={s.byline}>
                <Author lab={lab} />
                {lab.credits && lab.credits.length > 0 && (
                  <>
                    {" · "}
                    <a
                      href={link(lab, "debrief")}
                      aria-label={"Credits: " + lab.title}
                    >
                      Credits
                    </a>
                  </>
                )}
              </div>
              <p>{lab.report}</p>
              <div className={s.cardAction}>
                <Count p={p} />
                {directory && (
                  <button
                    className={s.bookmark}
                    aria-pressed={bookmarks.includes(lab.id)}
                    aria-label={"Bookmark: " + lab.title}
                    onClick={() => toggleBookmark(lab.id)}
                  >
                    <Bookmark
                      aria-hidden="true"
                      fill={
                        bookmarks.includes(lab.id) ? "currentColor" : "none"
                      }
                    />
                  </button>
                )}
                <a
                  href={link(lab, target)}
                  aria-label={
                    target === "debrief"
                      ? verb + ": " + lab.title
                      : (p.visited ? "Resume " : "Open lab: ") +
                        title(target) +
                        ": " +
                        lab.title
                  }
                >
                  {verb}
                  <ArrowRight />
                </a>
              </div>
              <Tabs lab={lab} p={p} />
            </article>
          );
        })}
      </div>
      {directory && (
        <>
          <Backup labs={labs} />
          <BookmarkBackup labs={labs} />
        </>
      )}
    </section>
  );
}
export function Diff({
  lab,
  source,
  labels = ["Removed", "Added"],
}: {
  lab: Lab;
  source: string;
  labels?: [string, string];
}) {
  const old = lab.original.replace(/\r?\n$/, "").split(/\r?\n/),
    updated = source.replace(/\r?\n$/, "").split(/\r?\n/);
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
        <span>{labels[0]}</span>
        <pre>{old.join("\n") || "—"}</pre>
      </div>
      <div>
        <span>{labels[1]}</span>
        <pre>{updated.join("\n") || "—"}</pre>
      </div>
    </div>
  );
}
export function Debrief({ lab }: { lab: Lab }) {
  useSavedProgress(labs);
  const bookmarked = useBookmarks().includes(lab.id);
  const p = load(lab),
    remaining = next(p),
    other = labs.find((l) => l !== lab && next(load(l))),
    otherRole = other && next(load(other)),
    nextLabHintId = useId(),
    accepted = p.accepted,
    field = accepted && lab.view.fields.find((f) => f.path === accepted.field),
    expected = accepted && expectation(lab, accepted);
  return (
    <article className={`${s.paper} ${s.debrief}`}>
      <Count p={p} />
      <h1 tabIndex={-1}>{lab.title} · Debrief</h1>
      {remaining ? (
        <>
          <a
            className={`${s.primary} ${s.printHidden}`}
            href={link(lab, remaining)}
          >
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
                    : field?.format === "percent" && expected !== undefined
                      ? String(expected) + "%"
                      : field?.format === "text" && expected === ""
                        ? "Empty"
                        : field?.format === "first" && expected === ""
                          ? "No results"
                          : String(expected ?? "")}
                </code>
              </p>
              <ExportTest key={lab.id} lab={lab} accepted={accepted} />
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
          <div className={`${s.actions} ${s.printHidden}`}>
            {other && otherRole ? (
              <>
                <a
                  className={s.primary}
                  href={link(other, otherRole)}
                  aria-describedby={nextLabHintId}
                >
                  Next lab · {other.title}
                  <ArrowRight />
                </a>
                <span id={nextLabHintId} className={s.sr}>
                  Opens {title(otherRole)}
                </span>
              </>
            ) : (
              <a href="#/contribute">Contribute</a>
            )}
            <a href="#/">Library</a>
            <a href={link(lab, "detective")}>Return to Detective</a>
            <button
              type="button"
              className={s.bookmark}
              aria-label={"Bookmark: " + lab.title}
              aria-pressed={bookmarked}
              onClick={() => toggleBookmark(lab.id)}
            >
              <Bookmark
                aria-hidden="true"
                fill={bookmarked ? "currentColor" : "none"}
              />
              Bookmark
            </button>
          </div>
          <p className={s.printHidden}>
            Detective keeps your saved evidence. Choose Restart simulation there
            to start a new trace.
          </p>
        </>
      )}
      <Tabs lab={lab} p={p} />
    </article>
  );
}
function Contribute() {
  const people = new Map<
    string,
    { url: string; name: string; credits: Map<string, Lab[]> }
  >();
  for (const lab of labs) {
    for (const { url, name, role } of [
      { ...lab.author, role: "Author" },
      ...(lab.credits ?? []),
    ]) {
      const key = url.toLowerCase();
      const person = people.get(key) ?? { url, name, credits: new Map() };
      person.credits.set(role, [...(person.credits.get(role) ?? []), lab]);
      people.set(key, person);
    }
  }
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
      <h2>Join an existing issue</h2>
      <p>
        Explore <a href={repo + "/labels/SWoC27"}>SWoC27</a> or{" "}
        <a href={repo + "/labels/woc-2027"}>woc-2027</a>. Post{" "}
        <code>/assign</code> on its own on an unassigned issue labeled{" "}
        <a href={repo + "/labels/self-assign"}>self-assign</a>. Wait for
        confirmation before starting. You can hold five open issues across both
        programs. Open a linked pull request within five days or post a
        progress update if you need more time. Post <code>/unassign</code> to
        free a slot.
      </p>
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
      <h2 id="people">Lab authors and contributors</h2>
      <ul className={s.people} aria-labelledby="people">
        {Array.from(people.values(), ({ url, name, credits }) => (
          <li key={url}>
            <a className={s.person} href={url}>
              {name}
              <ArrowUpRight />
            </a>
            <ul aria-label={"Labs credited to " + name}>
              {Array.from(credits, ([role, credited]) => (
                <li key={role}>
                  {role}:{" "}
                  {credited.map((lab, i) => (
                    <Fragment key={lab.id}>
                      {i > 0 && ", "}
                      <a href={link(lab, "detective")}>{lab.title}</a>
                    </Fragment>
                  ))}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </article>
  );
}
// The page and its title both come from the hash, so they cannot disagree.
function resolve(hash: string) {
  if (hash === "#/labs")
    return { heading: "Debugging labs", page: <Library directory /> };
  if (["#/", "#/how", "#/faq"].includes(hash))
    return {
      heading: hash === "#/how" ? "How it works" : hash === "#/faq" ? "FAQ" : "Debugging labs",
      page: (
        <>
          <Hero />
          <Library />
          <Guide />
        </>
      ),
    };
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
// Which header section a route belongs to. Only valid lab routes count as
// Labs, so an unavailable lab or role marks nothing current.
function currentSection(hash: string) {
  if (["#/", "#/labs", "#/how", "#/contribute", "#/faq"].includes(hash))
    return hash;
  const match = /^#\/lab\/([^/]+)\/([^/]+)$/.exec(hash);
  const lab = catalog.find((l) => l.id === match?.[1]);
  if (lab && (roles.some((r) => r === match?.[2]) || match?.[2] === "debrief"))
    return "#/labs";
  return undefined;
}
const currentHash = () => {
  const hash = location.hash || "#/";
  // Filter parameters do not change the directory's route identity.
  if (/^#\/labs\/?\?/.test(hash)) return "#/labs";
  return hash.length > 2 && hash.endsWith("/") ? hash.slice(0, -1) : hash;
};
function onHashChange(change: () => void) {
  window.addEventListener("hashchange", change);
  return () => window.removeEventListener("hashchange", change);
}
function focusDestination(hash: string, animate: boolean) {
  const section =
    hash === "#/how" || hash === "#/faq"
      ? document.getElementById(hash.slice(2))
      : null;
  const heading = section ?? document.querySelector("h1");
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
  const smooth =
    animate &&
    window.matchMedia("(prefers-reduced-motion: no-preference)").matches;
  const behavior = smooth ? "smooth" : "instant";
  if (section) section.scrollIntoView({ behavior });
  else window.scrollTo({ top: 0, left: 0, behavior });
}

function resumeTarget() {
  const { lab, p } = recentLab();
  return p.visited ? link(lab, next(p) ? p.lastRole : "debrief") : undefined;
}

function onProgress(listener: () => void) {
  const stop = onWrite(listener);
  window.addEventListener("storage", listener);
  return () => {
    stop();
    window.removeEventListener("storage", listener);
  };
}

function parseRevision(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 64 || /[\s<>]/.test(trimmed)) return null;
  return trimmed;
}

export function App() {
  // This rechecks the hash after subscribing, so an early change is not lost.
  const hash = useSyncExternalStore(onHashChange, currentHash);
  const { heading, page } = resolve(hash);
  const resume = useSyncExternalStore(onProgress, resumeTarget);
  const [revision, setRevision] = useState<string | null>(null);
  const home = ["#/", "#/how", "#/faq"].includes(hash);
  const wasHome = useRef(false);
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    const url = new URL(
      "version.txt",
      window.location.origin + import.meta.env.BASE_URL,
    );
    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) return;
        const type = res.headers.get("content-type") ?? "";
        if (type.includes("text/html")) return;
        const parsed = parseRevision(await res.text());
        if (parsed) setRevision(parsed);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  useLayoutEffect(() => {
    document.title = heading + " · BreakLab";
    focusDestination(hash, wasHome.current && home);
    wasHome.current = home;
  }, [hash, heading, home]);
  useEffect(() => {
    if (!home || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute("data-entered", "");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -24px" },
    );
    main.current
      ?.querySelectorAll("[data-reveal]:not([data-entered])")
      .forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [home]);
  return (
    <>
      <Header
        hash={hash}
        current={currentSection(hash)}
        onCurrentLink={() => focusDestination(hash, true)}
        resume={resume}
      />
      <main
        ref={main}
        className={home ? s.home : s.page}
        key={home ? "home" : hash}
      >
        {page}
      </main>
      <footer>
        <a href="#/">BreakLab</a>
        <a href={repo + "/issues"}>Issues</a>
        <a href={repo + "/blob/main/LICENSE"}>MIT license</a>
        <span style={{ overflowWrap: "anywhere" }}>
          Revision: {revision ?? "local"}
        </span>
        <span>Progress stays in this browser</span>
      </footer>
    </>
  );
}
