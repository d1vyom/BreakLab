<h1 align="center">BreakLab</h1>

<p align="center"><strong>Practice debugging JavaScript in apps you can actually break, test and fix.</strong></p>

<p align="center">
  <a href="https://github.com/d1vyom/BreakLab/actions/workflows/checks.yml"><img alt="GitHub Actions checks on main" src="https://github.com/d1vyom/BreakLab/actions/workflows/checks.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/d1vyom/BreakLab/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/d1vyom/BreakLab?color=00695c"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-00695c"></a>
</p>

<p align="center">
  <a href="https://breaklab-three.vercel.app/"><strong>Open the workshop</strong></a>
  · <a href="#run-locally">Run locally</a>
  · <a href="#contribute">Contribute</a>
  · <a href="https://github.com/d1vyom/BreakLab/issues">Browse issues</a>
  · <a href="https://chat.whatsapp.com/J1kCN1IrLVi64zhe4EKOyc">WhatsApp Group</a>
</p>

[![BreakLab role explorer with Detective selected](docs/assets/role-explorer.png)](https://breaklab-three.vercel.app/)

<details>
<summary>Mobile role explorer</summary>

[![BreakLab on a phone with all four role choices and the Start investigating button visible](docs/assets/role-explorer-mobile.png)](https://breaklab-three.vercel.app/)

</details>

## One bug, four roles

You add two notebooks to a shopping cart. After reloading the shop, both disappear. Where did the state go wrong, and what test would prove it?

BreakLab lets you investigate realistic bugs in small, interactive apps. Start in any role. Each lab is free to try in your browser and requires no account or API key. Complete all four roles to unlock the debrief.

| Role | What you'll do |
| --- | --- |
| **Detective** | Reproduce the bug, inspect the event history and identify the first incorrect state change. |
| **Tester** | Build a regression case that fails on the original function and passes on the reference. |
| **Developer** | Edit real JavaScript and run the fixtures alongside your accepted regression case. |
| **Reviewer** | Inspect a proposed patch and use test evidence to justify your verdict. |

[![Vanishing cart in Detective mode, with the event history showing two notebooks dropping to zero after Reload shop](docs/assets/vanishing-cart.png)](https://breaklab-three.vercel.app/#/lab/vanishing-cart/detective)

## Try a lab

[Search the directory](https://breaklab-three.vercel.app/#/labs) by title, topic or author, or filter by difficulty. On the homepage, use the role buttons, arrow keys or a horizontal swipe on the artwork to choose your starting point.

[![BreakLab lab directory with the Tester icon raised on the Coupon boundary card](docs/assets/lab-directory.png)](https://breaklab-three.vercel.app/#/labs)

| Lab | The report | What you'll practice |
| --- | --- | --- |
| [Vanishing cart](https://breaklab-three.vercel.app/#/lab/vanishing-cart/detective) | Items disappear after a simulated reload. | State persistence and reproducible steps |
| [Coupon boundary](https://breaklab-three.vercel.app/#/lab/coupon-boundary/tester) | SAVE10 fails on a basket worth exactly ₹500. | Boundary cases and rupees-to-paise conversion |
| [Stale search](https://breaklab-three.vercel.app/#/lab/stale-search/reviewer) | An older response replaces results from a newer search. | Event ordering and request identity |
| [The half-restored order](https://breaklab-three.vercel.app/#/lab/mixed-cart/detective) | A mixed cart loses one product after reload. | Testing combinations of products |
| [The returning notebook](https://breaklab-three.vercel.app/#/lab/remove-cart/detective) | A notebook removed from the cart returns after a simulated reload. | Saving item removals and testing quantity changes |
| [Cart at capacity](https://breaklab-three.vercel.app/#/lab/cart-capacity/detective) | Adding one more notebook at the limit wraps the count to zero. | Quantity limits and boundary checks |
| [Invalid coupon discount](https://breaklab-three.vercel.app/#/lab/invalid-coupon/detective) | The code INVALID gives a 10% discount on a ₹501 order. | Exact coupon matching and testing the validity of applied coupons |
| [The replaced cart](https://breaklab-three.vercel.app/#/lab/replace-cart-item/detective) | Adding a pencil drops the notebook count to zero before reload. | Updating one cart item without replacing other quantities |
| [Apply resets the basket](https://breaklab-three.vercel.app/#/lab/receipt-reset-basket/detective) | Applying SAVE10 at ₹501 gives ₹0 off after resetting the subtotal to the default. | Preserving input state when computing derived state |
| [The result arrived early](https://breaklab-three.vercel.app/#/lab/premature-search-result/detective) | Searching for `ca` shows `ca #1` before the response is delivered. | Keeping search results empty while a request is pending |
| [Lingering search results](https://breaklab-three.vercel.app/#/lab/stale-results-on-search/detective) | Starting a new search for `cat` leaves the old `ca` result visible while pending. | Resetting derived search results when starting a new query |
| [The misplaced removal](https://breaklab-three.vercel.app/#/lab/pencil-removal/detective) | Pressing Remove pencil in a mixed cart removes a notebook instead. | Mapping removal actions to the requested product key |
| [Twenty notebooks from zero](https://breaklab-three.vercel.app/#/lab/remove-underflow/detective) | Clicking Remove notebook on an empty cart shows 20 notebooks. | Lower boundary checks when decrementing from zero |
| [Duplicate search result](https://breaklab-three.vercel.app/#/lab/search-count-duplicate/detective) | A search returns two identical results while the first result looks correct. | Counting results to catch duplicates after the first item |

**Try the cart first.** Add a notebook twice, choose **Reload shop**, then read the last event in Evidence. Progress and drafts stay in your current browser profile so you can pick up where you left off.

## Move progress to another browser

Open [Labs](https://breaklab-three.vercel.app/#/labs), choose the labs under **Move your progress** and download the backup. In the other browser, open that file in the same place. BreakLab checks the whole file and shows each lab before it writes anything. Labs with different progress in that browser stay as they are unless you choose to replace them. A lab saved for another revision cannot be restored.

To move bookmarks without moving progress, use **Move your bookmarks** on Labs. Download the separate bookmark list, open it in another browser, and review the new, existing and unavailable labs before adding them. Existing bookmarks, drafts and grades stay in place.

## Which reset should I use?

| Action | When to use it | What stays |
| --- | --- | --- |
| Restart simulation | Clear the current role’s events and evidence to replay from scratch. Restarting Detective also clears its credit and event selection. | Your draft and other roles’ traces and credit. |
| Restore original | In Developer, confirm replacing your draft with the original function. Copy any edits you need first. | Saved action sequences and other roles. Restoring a changed draft clears Developer credit. |
| Clear lab data | Confirm a fresh start for this lab. This removes drafts, traces and progress across its revisions and roles. | Other labs. |

All three actions keep your bookmarks and **Plain text** editor setting in this browser profile. When you [move progress to another browser](#move-progress-to-another-browser), the backup can carry your drafts, but it leaves out bookmarks and editor settings. Even if you replace a lab’s progress, the receiving browser keeps its own preferences.

## Run locally

Use Git, Node.js **24.18.1** (see [.nvmrc](.nvmrc)) and npm **12.2.2**. With Node active, use `npm install -g npm@12.2.2` if your npm version differs.

```sh
git clone https://github.com/d1vyom/BreakLab.git
cd BreakLab
npm ci
npm run dev
```

Open the local URL printed by Vite. There are no environment variables or database migrations.

## Check your changes

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install
npm run test:e2e -- --workers=2
```

Vitest checks the catalog, runs the lesson code against expected snapshots and tests grading and progress. To run just the cart audit, use `npm test -- src/content/catalog.test.ts -t "audit lab vanishing-cart$"`. All manifests must parse even when selecting one test.

Playwright starts a development server on port `5317` and a fresh production preview on port `5318`. User-facing specs (cart, labs, Contribute, layout, accessibility, and release checks) run against the built preview on `5318` across Chromium, Firefox, and WebKit. Source-module specs (`tests/worker.spec.ts` and `tests/catalog.dev.spec.ts`) run against the Vite dev server on `5317` because they import `/src/...` directly. Use `npm run preview` after a build to inspect the static site yourself.

### Troubleshooting

- **The release-guard preflight cannot run Bash.** Run `bash --version` in the same terminal as `npm test`. On Windows, run `where.exe bash` or `Get-Command bash -All | Format-Table Name,Source,CommandType` to identify the resolved executable. Install Git for Windows or enable WSL, add the working Bash executable to `PATH`, open a new terminal and repeat the check.
- **A browser executable is missing.** Run `npx playwright install` again after dependency updates. On Linux use `npx playwright install --with-deps` for required system libraries.
- **A test sees old content.** Stop other servers on 5317 and 5318 before running the browser suite.
- **The JavaScript engine won't load.** Serve the app over HTTP locally or HTTPS in production. Check that the worker and WASM files load from the same origin. Opening `dist/index.html` directly will fail.
- **Progress is session-only.** Check whether browser storage is blocked or full. Save a copy of the draft before leaving.

## How it works

| Layer | What it does |
| --- | --- |
| [Labs](labs) and [content validation](src/content) | JSON describes the controls, fixtures and lesson text. Zod validates each lab before it enters the catalog. |
| [Workbench](src/ui) | React, TypeScript and Vite provide the interface. CodeMirror edits the learner's JavaScript. |
| [Runner](src/runner) | QuickJS WebAssembly runs lesson functions in a browser worker with time, memory and output limits. |
| [Grading](src/grading) and [progress](src/session) | The app compares results outside the interpreter and saves evidence and drafts in the current browser profile. |

Reference answers ship with the site. BreakLab is designed for practice.

## Production deployments

The [Checks workflow](.github/workflows/checks.yml) runs on pull requests and pushes to main. Only a push to main that passes validation and all three browser jobs can advance the production branch. Vercel tracks that branch. Keep it reserved for the workflow. No Vercel access token is stored in GitHub.

The deploy job checks [the live commit](https://breaklab-three.vercel.app/version.txt) before it reports success. If CI fails, fix the failing check and rerun it. If production has already advanced but the version is missing, check the Vercel build logs, redeploy that commit in Vercel if needed, then rerun the failed job. To roll back, revert the change on main through the same checks.

After Vercel serves the verified commit, the workflow records it in [GitHub Deployments](https://github.com/d1vyom/BreakLab/deployments) with links to the live site and CI run.

## Contribute

Add a regression case, improve keyboard navigation or turn a bug into a new lab. Lesson authors can reuse the existing controls and keep their work in a single folder. The contribution guide walks through a working example.

- **First contribution** — Find a scoped task and comment with how you would verify it. [Good first issues](https://github.com/d1vyom/BreakLab/labels/good%20first%20issue)
- **New lab** — Describe the bug, a working control case and what a learner will discover. [Lab proposal form](https://github.com/d1vyom/BreakLab/issues/new?template=lab.yml)
- **Event contributions** — Find tasks with acceptance criteria and verification steps. [SWoC27 issues](https://github.com/d1vyom/BreakLab/labels/SWoC27) · [woc-2027 issues](https://github.com/d1vyom/BreakLab/labels/woc-2027)
- **Claim or release an issue** — Post `/assign` on an open, unassigned issue labeled [`self-assign`](https://github.com/d1vyom/BreakLab/labels/self-assign). You can hold five open issues across both programs. Open a linked PR within five days or post a progress update if you need more time. Use `/unassign` to free a slot.

Please follow the [contribution guide](CONTRIBUTING.md) and [code of conduct](CODE_OF_CONDUCT.md). Use the [private reporting process](SECURITY.md) for security concerns.

## License

BreakLab is released under the [MIT License](LICENSE).
