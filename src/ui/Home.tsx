import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  CodeXml,
  FlaskConical,
  GitPullRequest,
  ListChecks,
  Menu,
  Search,
  X,
} from "lucide-react";
import { roles } from "../session";
import h from "./Home.module.css";

const profiles = {
  detective: {
    name: "Detective",
    icon: Search,
    subtitle: "Trace the bug",
    text: "Two notebooks disappeared when the shop reloaded. Can you find the first wrong turn?",
    task: "Find the event that emptied the cart.",
    action: "Start investigating",
  },
  tester: {
    name: "Tester",
    icon: ListChecks,
    subtitle: "Build a regression test",
    text: "The cart works until the page reloads. Which steps would catch the bug every time?",
    task: "Build a test that expects two notebooks.",
    action: "Build a test",
  },
  developer: {
    name: "Developer",
    icon: CodeXml,
    subtitle: "Fix the logic",
    text: "The shop saves each item, but the cart comes back empty. Can you repair the reload function?",
    task: "Edit the JavaScript and run the checks.",
    action: "Open the editor",
  },
  reviewer: {
    name: "Reviewer",
    icon: GitPullRequest,
    subtitle: "Check a patch",
    text: "A proposed fix brings one notebook back. What happens when a customer saved two?",
    task: "Run the patch and justify your verdict.",
    action: "Review a patch",
  },
};

const links = [
  ["Home", "#/"],
  ["Labs", "#/labs"],
  ["How it works", "#/how"],
  ["Contribute", "#/contribute"],
  ["FAQ", "#/faq"],
];

export function Header({
  hash,
  current,
  resume,
  onCurrentLink,
}: {
  hash: string;
  /** Nav url for the current section; lab pages belong to Labs. */
  current?: string;
  resume?: string;
  onCurrentLink: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    const syncScroll = () => setScrolled(window.scrollY > 32);
    syncScroll();
    window.addEventListener("scroll", syncScroll, { passive: true });
    return () => window.removeEventListener("scroll", syncScroll);
  }, []);
  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: Event) {
      if (
        event.target instanceof Node &&
        !header.current?.contains(event.target)
      )
        setOpen(false);
    }
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
    };
  }, [open]);
  return (
    <header
      ref={header}
      className={h.header}
      data-scrolled={scrolled}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          setOpen(false);
          menu.current?.focus();
        }
      }}
    >
      <nav
        aria-label="Main"
        onClick={(e) => {
          const link = (e.target as Element).closest("a");
          if (
            !link ||
            e.button !== 0 ||
            e.metaKey ||
            e.ctrlKey ||
            e.shiftKey ||
            e.altKey
          )
            return;
          setOpen(false);
          if (link.getAttribute("href") === hash) {
            e.preventDefault();
            onCurrentLink();
          }
        }}
      >
        <a className={h.brand} href="#/" tabIndex={0}>
          <FlaskConical />
          BreakLab
        </a>
        <button
          ref={menu}
          className={h.toggle}
          aria-label="Menu"
          aria-expanded={open}
          aria-controls="site-links"
          onClick={(event) => {
            event.currentTarget.focus();
            setOpen((isOpen) => !isOpen);
          }}
        >
          {open ? <X /> : <Menu />}
        </button>
        <div id="site-links" className={h.links} data-open={open}>
          {links.map(([name, url]) => (
            <a
              key={url}
              href={url}
              tabIndex={0}
              aria-current={url === (current ?? hash) ? "page" : undefined}
            >
              {name}
            </a>
          ))}
          <a href="https://github.com/d1vyom/BreakLab" tabIndex={0}>
            GitHub <ArrowUpRight />
          </a>
        </div>
        <a
          className={h.start}
          href={resume ?? "#/lab/vanishing-cart/detective"}
          tabIndex={0}
        >
          {resume ? "Resume" : "Start a lab"}
        </a>
      </nav>
    </header>
  );
}

export function Guide() {
  return (
    <>
      <section className={h.guide} aria-labelledby="how">
        <h2 id="how" tabIndex={-1} data-reveal>
          How it <em>works.</em>
        </h2>
        <div className={h.journey} data-reveal>
          <svg
            aria-hidden="true"
            viewBox="0 0 1000 120"
            preserveAspectRatio="none"
          >
            <path
              d="M0 25 Q125 -10 250 60 T500 60 T750 60 Q875 130 1000 95"
              pathLength="1"
            />
          </svg>
          {roles.map((role, i) => {
            const { icon: Icon, name } = profiles[role];
            return (
              <a key={role} href={"#/lab/vanishing-cart/" + role} tabIndex={0}>
                <span className={h.icon} data-role={role}>
                  <Icon />
                </span>
                <strong>{name}</strong>
                {
                  [
                    "Add two notebooks. Reload the shop and trace where they disappeared.",
                    "Turn those steps into a test that expects two notebooks after reload.",
                    "Repair the cart and check that empty carts still stay empty.",
                    "A patch puts one notebook back. Would you approve it?",
                  ][i]
                }
              </a>
            );
          })}
        </div>
      </section>
      <section className={h.community} data-reveal>
        <div>
          <h2>
            Bring a bug to <em>BreakLab.</em>
          </h2>
          <p>Turn a tricky bug into someone’s first debugging lesson.</p>
          <a href="#/contribute">
            Contribute a lab <ArrowRight />
          </a>
        </div>
        <img
          loading="lazy"
          src="/roles/tester.webp"
          alt=""
          width="1040"
          height="892"
        />
      </section>
      <section className={h.questions} aria-labelledby="faq">
        <h2 id="faq" tabIndex={-1} data-reveal>
          Frequently <em>asked.</em>
        </h2>
        <details data-reveal>
          <summary>Do I need to know JavaScript?</summary>
          <p>
            Start with Detective to reproduce a bug, or build a test from a list
            of actions in Tester. Only Developer asks you to write JavaScript.
          </p>
        </details>
        <details data-reveal>
          <summary>Where is my progress saved?</summary>
          <p>
            Your drafts and progress live in your current browser profile on
            this device. If storage is blocked, copy your work before leaving
            the tab.
          </p>
        </details>
        <details data-reveal>
          <summary>How do I unlock the debrief?</summary>
          <p>
            Complete all four roles in any order. If you change your code or
            accept a new test, run Developer checks again.
          </p>
        </details>
        <details data-reveal>
          <summary>Can I create my own lab?</summary>
          <p>
            Yes. Start with an example of a failure and a nearby case that
            works. <a href="#/contribute">Read the contribution steps</a>.
          </p>
        </details>
        <a className={h.browse} href="#/labs">
          Find a lab <ArrowRight />
        </a>
      </section>
    </>
  );
}

// The selected role belongs to its history entry, so Back can restore it.
const savedRole = () =>
  roles.findIndex((role) => role === history.state?.explorerRole);
function saveRole(index: number) {
  history.replaceState(
    { ...history.state, explorerRole: roles[index] },
    "",
  );
}

function wrapRoleIndex(index: number) {
  return (index + roles.length) % roles.length;
}

export function Hero() {
  const [index, setIndex] = useState(() => Math.max(savedRole(), 0));
  const select = (next: number) => {
    setIndex(next);
    saveRole(next);
  };
  useEffect(() => {
    // Home sections share this explorer but have their own history entries.
    const follow = () => {
      if (!["", "#/", "#/how", "#/faq"].includes(location.hash)) return;
      const saved = savedRole();
      if (saved === -1) saveRole(index);
      else setIndex(saved);
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [index]);
  const touch = useRef<{ x: number; y: number; id: number } | null>(null);
  const role = roles[index];
  const profile = profiles[role];
  const picture = "/roles/" + role + ".webp";
  const move = (delta: number) => select(wrapRoleIndex(index + delta));
  return (
    <section className={h.hero}>
      <div className={h.intro}>
        <h1>
          Learn to debug <br />
          <em>by fixing</em> <span>broken apps.</span>
        </h1>
        <p>Pick a role and follow a bug from report to repair.</p>
        <svg className={h.swoop} viewBox="0 0 155 155" aria-hidden="true">
          <path
            d="M150 8C60 -1 5 100 48 86C91 70 -13 42 19 148M5 132L20 149L25 127"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        </svg>
        <i aria-hidden="true" />
      </div>
      <div className={h.explorer}>
        <div>
          <h2 id="explore">
            Explore roles <ChevronDown />
          </h2>
          <div className={h.options} role="tablist" aria-labelledby="explore">
            {roles.map((key, i) => {
              const { icon: Icon, name, subtitle } = profiles[key];
              return (
                <button
                  key={key}
                  id={"tab-" + key}
                  role="tab"
                  aria-controls="role-panel"
                  aria-selected={i === index}
                  tabIndex={i === index ? 0 : -1}
                  onClick={() => select(i)}
                  onKeyDown={(e) => {
                    const dest = (
                      {
                        ArrowRight: i + 1,
                        ArrowLeft: i - 1,
                        ArrowUp: i - 1,
                        ArrowDown: i + 1,
                        Home: 0,
                        End: roles.length - 1,
                      } as Record<string, number>
                    )[e.key];
                    if (dest === undefined) return;
                    e.preventDefault();
                    const target = wrapRoleIndex(dest);
                    select(target);
                    document.getElementById("tab-" + roles[target])?.focus();
                  }}
                >
                  <span className={h.icon} data-role={key}>
                    <Icon />
                  </span>
                  <span>
                    <span id={"role-name-" + key}>{name}</span>
                    <small>{subtitle}</small>
                  </span>
                  {i === index && <ChevronRight className={h.chevron} />}
                </button>
              );
            })}
          </div>
        </div>
        <div className={h.art}>
          <img
            key={role}
            src={picture}
            draggable={false}
            onPointerDown={(event) => {
              if (event.pointerType === "touch")
                touch.current = {
                  x: event.clientX,
                  y: event.clientY,
                  id: event.pointerId,
                };
            }}
            onPointerCancel={() => {
              touch.current = null;
            }}
            onPointerUp={(event) => {
              const start = touch.current;
              touch.current = null;
              if (!start || start.id !== event.pointerId) return;
              const dx = event.clientX - start.x;
              if (
                Math.abs(dx) > Math.max(45, Math.abs(event.clientY - start.y))
              )
                move(dx < 0 ? 1 : -1);
            }}
            alt={
              "Illustration of the " + profile.name + " investigating the cart"
            }
            fetchPriority="high"
          />
          <div>
            <button
              aria-label="Previous role"
              aria-describedby={"role-name-" + roles[wrapRoleIndex(index - 1)]}
              onClick={() => move(-1)}
            >
              <ArrowLeft />
            </button>
            <button
              aria-label="Next role"
              aria-describedby={"role-name-" + roles[wrapRoleIndex(index + 1)]}
              onClick={() => move(1)}
            >
              <ArrowRight />
            </button>
          </div>
        </div>
        <div
          role="tabpanel"
          id="role-panel"
          aria-labelledby={"tab-" + role}
          className={h.panel}
          aria-live="polite"
        >
          <div key={role}>
            <div className={h.bio}>
              <div data-role={role} className={h.avatar}>
                <img src={picture} alt="" />
              </div>
              <div>
                <h2>{profile.name}</h2>
                <p>{profile.text}</p>
              </div>
            </div>
            <div className={h.task}>
              <strong>Your first task</strong>
              {profile.task}
            </div>
            <a className={h.cta} href={"#/lab/vanishing-cart/" + role}>
              <span className={h.icon} data-role={role}>
                <profile.icon />
              </span>
              {profile.action}
              <ChevronRight className={h.chevron} />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
