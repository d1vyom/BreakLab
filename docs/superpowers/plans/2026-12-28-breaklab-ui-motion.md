# BreakLab layout and motion plan

1. Add Playwright coverage in `tests/home.spec.ts` for first-load hero bounds, the header's compact scroll state, keyboard access to the mobile menu and selecting the current link. Run the regressions before the corresponding changes.
2. Add a shared card regression in `tests/library-links.spec.ts` that checks the role strip on the homepage and directory at desktop and narrow widths. Verify that the current strip is inset and uses square hover corners.
3. Adjust `Home.tsx` and `Home.module.css` to fit the role explorer and introduce the scroll-responsive header. Update `App.tsx` and `App.module.css` for the role strip and site-wide interaction feedback. Preserve semantic tabs and links, with a reduced-motion path for each animation.
4. Re-run the regressions, inspect the laptop and phone layouts, then run lint, typecheck, unit tests, the production build and the Playwright browser suite. Open the draft, check CI on the PR, mark it ready and squash-merge the verified head.
