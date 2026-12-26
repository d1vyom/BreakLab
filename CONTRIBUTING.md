# Contributing to BreakLab

Start with the [workshop](https://breaklab-three.vercel.app/) and [local setup](README.md#run-locally). Follow our [code of conduct](CODE_OF_CONDUCT.md) and use the [security channel](SECURITY.md) for sensitive reports.

## Pick one problem

Check [open issues](https://github.com/d1vyom/BreakLab/issues) and [active pull requests](https://github.com/d1vyom/BreakLab/pulls) before starting. Comment with the behavior you want to prove and how you will test it. Ask for assignment and wait for confirmation to avoid duplicate work. For a new lesson, [propose a lab](https://github.com/d1vyom/BreakLab/issues/new?template=lab.yml) before building it.

These are example scopes. Check availability on GitHub.

| Experience | Example issue | Evidence for review |
| --- | --- | --- |
| First contribution | Improve the second coupon hint without giving away the comparison | Show the earlier hint and explain what a learner can infer next |
| Testing | Exercise a pending search response after a second Clear | Provide the full state after every action and the first incorrect result |
| Accessibility | Audit the narrow Tester flow using only the keyboard | Record the focus order and add a failing Playwright case for any barrier |
| JavaScript | Design a cart variant that restores only one product | Include a mixed cart counterexample and a passing control |
| Platform | Propose another declarative control | Agree on a schema, keyboard behavior and invalid-input tests before implementation |

We aim to keep four assignments active at once, including at most one platform change. Start with one issue. Ask for help on the thread with the step that blocked you or open a draft PR for early feedback. The maintainer aims to respond within two working days. If you need to pause, leave a short handoff so someone else can continue.

## Author a lesson

Copy [vanishing-cart](labs/vanishing-cart) to a new folder under `labs/`. Use a unique lowercase ID starting with a letter and containing only letters, digits and hyphens, at most 50 characters. The catalog discovers folders automatically. Keep examples original, fictional and suitable for distribution under the [MIT license](LICENSE). Get permission before including anyone's public name and GitHub profile.

### How the cart fits together

1. [manifest.json](labs/vanishing-cart/manifest.json) names the folder ID, revision, report, difficulty, author and debrief. Write three hints from symptom to logic and three possible causes with one correct ID. The cart targets `reload` and the visible quantity fields. Its example points to the fixture `twice`. Increment the revision when changes invalidate saved evidence.
2. [view.json](labs/vanishing-cart/view.json) supplies an initial state, actions and visible fields. Reuse a supported kind (`shop`, `receipt` or `search`) and its [registered shapes](src/content/index.ts). Search deliveries use pending IDs. Keep custom controls out of lesson data.
3. [original.js](labs/vanishing-cart/original.js) contains a deliberate logic bug. [reference.js](labs/vanishing-cart/reference.js) repairs it. Each file defines a synchronous `function step(state, action)` and returns the complete next JSON state. Use deterministic code without imports, timers, network access or shared state. Keep each source within 16 KiB.
4. [candidates.json](labs/vanishing-cart/candidates.json) pairs each patch ID with its verdict, reason ID and teaching point. Each of the one to six candidates needs a matching source file, such as [seed.js](labs/vanishing-cart/seed.js). This patch restores one notebook regardless of what was saved.
5. [fixtures.json](labs/vanishing-cart/fixtures.json) contains 2–15 cases with 1–20 actions each. Hand-write the full expected state after every action. Provide outcomes for the original and every candidate. Use `"pass"` for full agreement or record the first mismatch with its one-based step, field path and actual wrong value.

Shop views can opt into single-unit removal with a control such as `{"label":"Remove pencil","action":{"type":"remove","sku":"pencil"}}`. Use `notebook` or `pencil` and declare each control separately. At zero, leave both cart and saved quantities unchanged. Otherwise decrement only the chosen quantity and save the updated cart. See [remove-cart](labs/remove-cart) for a reload example and a two-unit counterexample.

For example, adding two notebooks then reloading should leave two in both the visible and saved cart. The third action distinguishes both faulty implementations.

```json
{
  "original": { "step": 3, "path": "cart.notebook", "value": 0 },
  "seed": { "step": 3, "path": "cart.notebook", "value": 1 }
}
```

Include an example that visibly reproduces the symptom, a control where the original works, and a counterexample for every rejected patch. An approved patch must pass every step. Exceptions and invalid states cannot serve as evidence.


## Receipt and search authoring shapes

The cart example above is one of three registered view kinds. This section documents the other two, `receipt` and `search`, using the exact shapes from the shipped labs [coupon-boundary](labs/coupon-boundary) and [stale-search](labs/stale-search). Copy from those labs rather than inventing fields. The catalog validates every lab against the registered shape for its kind, so an unknown state field, action or field shape fails validation.

### View controls versus fixture actions

Two different lists of names appear in a lab, and they are not interchangeable:

- **View controls** live in `view.json`. They are the buttons and inputs the learner can operate, declared under `controls` (for example `apply-coupon`, `search`). A control either maps to a fixture action through its `action` field, or, for inputs, is bound to a state field through `valueField`.
- **Fixture actions** live in `fixture.json` under `actions`. They are the state transitions the fixture can perform (for example `applyCoupon`, `search`, `clear`). Each action declares the `fields` it reads or writes and the `effects` it applies.

A control name does not have to match an action name. In coupon-boundary the control is `apply-coupon` and the action it triggers is `applyCoupon`. When you add a button, declare the control in `view.json` and the action in `fixture.json`, then connect them with the control's `action` field. Declaring only one side leaves the button inert or the action unreachable.

### Receipt shape

A receipt lab shows a list of line items, a coupon entry, and computed totals. From `labs/coupon-boundary/view.json`:

```json
{
  "kind": "receipt",
  "title": "Shop receipt",
  "initialState": {
    "items": [{ "id": "notebook", "label": "Notebook", "quantity": 1, "unitPriceCents": 5000 }],
    "coupon": "",
    "appliedCoupon": "",
    "discountPercent": 0,
    "discountCents": 0,
    "subtotalCents": 5000,
    "totalCents": 5000,
    "message": "Enter SAVE10 for 10% off orders of at least $50.00."
  },
  "fields": [
    { "id": "coupon", "label": "Coupon code", "valueField": "coupon" }
  ],
  "controls": [
    { "id": "apply-coupon", "label": "Apply coupon", "action": "applyCoupon" }
  ]
}
```

State fields for a receipt lab:

| Field | Type | Meaning |
| --- | --- | --- |
| `items` | array of `{ id, label, quantity, unitPriceCents }` | Line items on the receipt. Money is always integer cents, never a decimal. |
| `coupon` | string | What the learner has typed. Bound to the input through the field's `valueField`. |
| `appliedCoupon` | string | The coupon the fixture accepted. Empty until one applies. |
| `discountPercent` | number | Percentage taken off, for example `10` for SAVE10. |
| `discountCents` | number | Discount amount in cents. |
| `subtotalCents` | number | Total before discount, in cents. |
| `totalCents` | number | Total after discount, in cents. |
| `message` | string | Status line shown under the receipt. |

The matching fixture action reads `coupon` and writes the computed fields. Boundary cases belong in the fixture, not the view: coupon-boundary is about whether an order of exactly $50.00 qualifies, and that comparison lives in the fixture action so the learner can reproduce it from the state alone.

### Search shape

A search lab shows a query input, a results list, and a status line. From `labs/stale-search/view.json`:

```json
{
  "kind": "search",
  "title": "Product search",
  "initialState": {
    "query": "",
    "submittedQuery": "",
    "results": [],
    "pending": false,
    "message": "Search for a product."
  },
  "fields": [
    { "id": "query", "label": "Search products", "valueField": "query" }
  ],
  "controls": [
    { "id": "search", "label": "Search", "action": "search" },
    { "id": "clear", "label": "Clear", "action": "clear" }
  ]
}
```

State fields for a search lab:

| Field | Type | Meaning |
| --- | --- | --- |
| `query` | string | What the learner has typed. Bound through the field's `valueField`. |
| `submittedQuery` | string | The query the current results belong to. Keeping it separate from `query` is what makes stale results reproducible. |
| `results` | array | Result rows for `submittedQuery`. Empty before the first search. |
| `pending` | boolean | Whether a search is in flight. |
| `message` | string | Status line, for example a prompt, a result count, or an error. |

Search labs usually need at least two fixture actions, `search` and `clear`, with one control each. If your lesson is about timing, model it in state (for example `pending` and `submittedQuery`) rather than relying on real delays, so a regression test can drive the exact sequence: search, clear before the response lands, then let the response arrive and check whether stale results reappear.

### Checklist for receipt and search labs

1. Set `kind` to `receipt` or `search` in `view.json` and copy the state shape from the shipped lab of that kind.
2. Declare every input under `fields` with a `valueField` naming its state field.
3. Declare every button under `controls` with an `action` naming a fixture action, and declare that action in `fixture.json`.
4. Keep money in integer cents and keep typed input (`coupon`, `query`) separate from applied state (`appliedCoupon`, `submittedQuery`).
5. Run the catalog validation and the lab tests before opening the pull request, and include the full state after each action in your evidence.

### Validate and submit

Run the focused audit with your folder ID in place of `vanishing-cart`. Confirm that one matching test ran. The catalog parses every folder during discovery.

```sh
npm test -- src/content/catalog.test.ts -t "audit lab vanishing-cart$"
```

A broken lesson stops the run with the file and field to fix. For example, `"format": "euros"` in the first field of `view.json` reports:

```text
labs/vanishing-cart/view.json: fields[0].format: Invalid option: expected one of "quantity"|"rupees"|"first"
```

Positions count from zero, so `fields[0]` is the first field. Search for the wrong value, correct it and run the audit again.

macOS, Linux or Git Bash:

```sh
grep -n '"format"' labs/vanishing-cart/view.json
npm test -- src/content/catalog.test.ts -t "audit lab vanishing-cart$"
```

Windows PowerShell:

```powershell
Select-String -Path labs\vanishing-cart\view.json -Pattern '"format"'
npm test -- src/content/catalog.test.ts -t 'audit lab vanishing-cart$'
```

To see which fixtures distinguish each patch from the reference, run the local report with your lab ID.

```sh
npm run report -- coupon-boundary
```

The command runs the same bounded QuickJS audit before printing the table. Each cell shows `pass` or the first mismatching event, counted from 1. For example, `below` and `change` catch the `lower` patch at events 2 and 5. They share a pass/fail pattern even though the events differ. These groups are informational. A patch with `none` under distinguishing fixtures matches the reference on every fixture.

An unknown ID, invalid lesson, reference mismatch or execution error stops the report with a nonzero exit status. All folders must parse during catalog discovery.

For behavior changes, first agree on the expected result and write a regression test. Watch it fail for the intended reason, make the smallest repair, then refactor and run [all checks](README.md#check-your-changes). Play all four roles from direct links and check the debrief. Verify keyboard navigation and a narrow viewport for UI work.

Fork the repository, branch from current `main` and submit one focused PR to `d1vyom/BreakLab:main`. Link the issue, include test results and disclose checks you skipped. Keep dependency and workflow changes separate. Never include tokens or private data.

Review covers reproducibility, teaching value, accessible interactions, safety and automated checks. Address comments in the same PR. After merge, try another role or help reproduce someone else's report.
