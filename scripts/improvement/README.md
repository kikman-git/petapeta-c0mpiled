# Scheduled improvement loop

The GitHub Actions workflow runs hourly on the default branch once enabled. One run handles at most one signal. The monitor counts three events in a rolling hour: three failed chat turns, three failed illustrations, or five drawings that each took at least 60 seconds. Counts are capped at 100. Only the signal name and count reach the agents. The monitor skips signals with an open factory PR.

Triage reads the source and can stop when a count alone cannot explain the problem. QA writes a regression test, an implementation agent edits the backend, and a separate reviewer inspects the diff. A clean runner requires an assertion failure on the base revision, then applies the fix and runs the full suite and build. A successful run opens a PR. An independent agent then reviews the open PR at the tested commit and posts its reasoning. APPROVE requests a squash merge under GitHub’s branch rules, REWORK sends the PR through one automatic correction, full QA and another review, and DECISION posts the specific question for the owner. A second REWORK leaves the branch open with the outstanding findings. Set `FACTORY_AUTO_MERGE=false` to require manual merging. Repository-required human approvals still apply. Enable squash merging and auto-merge in GitHub settings. The production release follows the repository’s existing deployment process.

## Connect production

1. Merge the workflow onto the repository’s default branch.
2. Configure Google Workload Identity Federation for that repository and default branch. The service account needs read access to the relevant Cloud Logging entries. Set GitHub Actions variables `FACTORY_WIF_PROVIDER`, `FACTORY_LOG_READER` (service account email) and `FACTORY_LOG_PROJECT`.
3. Set the repository secret `ANTHROPIC_API_KEY`. Enable “Allow GitHub Actions to create and approve pull requests” so the publisher can open PRs.
4. Set the Actions variable `FACTORY_ENABLED=true`. Run **Production improvement loop** manually for the first check or wait for the hourly schedule. Each agent call has a $2 budget and a repair with one correction uses at most seven calls.

The Actions run shows the observed counts, triage decision, reviewer verdict and verification logs. An open PR suppresses duplicates of that signal. After merge and deployment the next observation checks production again. Visual reports such as a hazy cover still require a tester or visual check to identify them.
