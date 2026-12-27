# GitHub deployment history

Keep the existing validation, browser checks and Vercel production branch workflow. After the production site serves the tested SHA, record that SHA as a successful production deployment in GitHub. Include links to the site and the Actions run.

Grant deployment write access only to the existing main-only deploy job. Skip reporting if verification failed or the production branch moved to a newer SHA. Look up the Vercel deployment record for that SHA before creating one so reruns can reuse it. A GitHub API failure should be visible in the Actions run.

Exercise the workflow shell with mocked GitHub and HTTP responses for a verified deployment, a rerun, a superseded release and a stale live build. Open a PR and verify CI. The new production reporting step runs after merge to main.
