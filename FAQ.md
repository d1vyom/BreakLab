# Frequently asked questions

## What is BreakLab?

BreakLab is a set of interactive mini apps for practising debugging in the browser. You reproduce a bug, write a regression test, fix the JavaScript, and review the patch.

## Do I need to install anything to try it?

No. The labs are designed to run in the browser. To work on the code locally, follow the setup steps in the README.

## Which Node version should I use locally?

Use the version pinned in .nvmrc. If you use nvm, run nvm use in the repository root before installing dependencies.

## How do I run the tests?

Install dependencies, then use the test scripts in package.json. The repository includes unit tests and Playwright configuration for browser tests.

## What if a lab will not load?

Hard refresh the page, check the browser console for errors, and try a current version of Chrome, Edge, Firefox, or Safari. If the problem remains, note the lab name and the exact console message.

## Can I add a new lab?

Yes. Check CONTRIBUTING.md first, then look at the labs folder for the structure of an existing lab. A good lab has a clear bug, a failing test, and a small fix.

## Where can I get help?

Search existing issues first. Include your browser, operating system, the lab name, and the steps that trigger the problem.
