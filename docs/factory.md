# Operating the factory

### When the UI hides a balance

The signed-in browser check runs on pushes, pull requests and an hourly schedule. It starts Chromium and the Firebase emulators with fresh accounts. A missing number records the screen, viewport and expected value. A runner setup failure stops the check separately. Run it locally with Java 21, Chromium installed through `pnpm --dir web exec playwright install chromium`, and the emulator secrets set up as described below.

```sh
pnpm factory:balance
```

The local worker checks public `main` every 15 minutes while the dashboard runs. Quinn signs in as a maker. A failed balance assertion sends the screen, viewport and expected number to Ada. Ada edits an isolated checkout. Quinn applies the diff in her own checkout and repeats the browser check, gate and build. Ren reviews the tested diff in a separate Claude Code session. On approval, Robin publishes the tested commit. GitHub repeats QA, opens the public PR and merges it when branch rules allow. [Browser QA and repair runs](https://github.com/kikman-git/petapeta-c0mpiled/actions/workflows/browser-qa.yml)

After the public merge, Robin calls the original checkout’s release script. It applies the reviewed patch, repeats browser QA and tests, builds with the original web settings, pushes directly to `master` and verifies the asset served by Cloudflare. A release failure stays in the run history for retry.

### Operate the local factory

Sign in to Claude Code and use the existing Git SSH and Wrangler sessions. In the ignored local file `.factory-runs/factory.env`, set `FACTORY_ORIGINAL_REPO` to the original release checkout (with its production web settings). You can set `JAVA_HOME`, an optional read-only `GH_TOKEN` for the dashboard, or a local `ANTHROPIC_API_KEY` for Claude Code. No model credential is needed in GitHub for the balance loop.

```sh
pnpm factory:dashboard
pnpm factory:status
pnpm factory:status --agent quinn
pnpm factory:status --run RUN_ID
pnpm factory:worker --replay
```

Loop history lists each repair or feedback investigation once. Select a loop to see the participating agents, their actions in order, linked releases, and the tested diff. Routine checks and GitHub jobs have separate expandable lists. New balance repairs also capture the failing browser assertion and the same checkpoint on the candidate. Open either image at full size in the local dashboard. Screenshots use synthetic accounts and stay in the local run workspace.

In this [two-minute balance replay](../docs/factory-runs/run-2026-12-05T09-17-13-928Z.json), Quinn’s failing phone check triggered Ada. Quinn then verified the [agent-written patch](../docs/factory-runs/2026-12-05T09-17-13-928Z.patch) in a separate checkout. Ren inspected the tested source and [approved it](../docs/factory-runs/agents/ren/2026-12-05T09-17-13-928Z/review.txt).

The operator dashboard shows active work, decisions and failures, and local and GitHub run history. Open a loop’s Overview to see its handoff map, timeline and evidence. Each participating agent has a tab with their actions and logs for that loop. Solid arrows show recorded handoffs and dashed arrows show possible routes. Select an agent to see its current assignment, incoming and outgoing handoffs, next declared workflow step, and timestamped commands. Select a run to follow the handoffs. The replay reintroduces the observed shelf omission in a temporary checkout. The agents run normally and end the replay after review. Local workspaces and credentials stay under the ignored `.factory-runs/` directory.

### When a family correction stops at the cover

A tester reported that the illustrator invented family members and later applied corrections only to the cover. The factory now tests the whole sequence with fictional characters. It checks what the maker was asked, which character reference changed, and precisely which pages were queued after approval. A cover repaint alone fails QA even if the tool returns success. In the [recorded model run](../docs/factory-runs/run-2026-12-05T09-33-27-187Z.json), the storyteller asked first, revised the shared reference, and queued the interiors after approval. [Family QA and tester monitoring](../scripts/improvement/README.md#family-continuity)

### When a successful chat leaves the book unchanged

An internal tester asked for the author credit on a cover to print in white. Peta replied normally but could only adjust the title ink. The fix adds a separate credit colour to the storyteller, web reader and both PDF exports. The regression checks that changing the credit leaves the title and illustration alone. [Storyteller regression](../backend/functions/test/storyteller.test.ts) · [PDF regression](../backend/functions/test/print.test.ts)

For new turns, the product records a topic and reason when it recognizes an edit refusal, a completion claim without a matching tool action, or a maker saying an edit still hasn't appeared. The initial topics are cover credit, page layout and illustration revision. These are leads for triage. QA still has to reproduce a defect before the factory proposes a PR.

For an enrolled tester, the local dashboard also shows signals from saved conversations and Opus’s assessment of the current code. It can pick up feedback that predates the new logging. [Run the tester monitor](../scripts/improvement/README.md#internal-tester-monitor)

### Which models run the factory?

The local triage, coding and review agents use **Claude Opus**. The GitHub workflow uses Opus for diagnosis, test writing, implementation, rework and both reviews. The interactive spec writer, eval writer, ops triage and reviewer also select Opus. The factory uses Claude Code’s `opus` alias, which resolved to `claude-opus-5-5` on the demo machine. The archived cover repair predates this setting.

Monitoring, test execution, PR creation and merging run as scripts or GitHub Actions and use no language model.

Peta’s customer-facing storyteller uses the product’s `CHAT_PROVIDER` and `CHAT_MODEL` settings. [Local repair runner](../web/factory/server.mjs) · [Scheduled agents](../scripts/improvement/agents.mjs) · [Interactive agent definitions](../.claude/agents/)

### How we develop PetaPeta

| Stage | Agent or automation | Artifact a reviewer can inspect |
| --- | --- | --- |
| Specify a change | The spec writer turns a feature request into observable acceptance criteria. | [Agent instructions](../.claude/agents/spec-writer.md) · [Specs](../docs/specs/) |
| Build and evaluate | The feature workflow calls the eval writer, implements the change and drives real storyteller tools with book fixtures. | [Feature workflow](../.claude/skills/feature/SKILL.md) · [Behavior cases](../backend/functions/evals/cases.ts) |
| Review | The local gate checks types, tests and tracked files for secrets. CI repeats the gate on pushes and PRs. PRs also get an agent review when its API key is configured. | [Quality gate](../scripts/factory/gate.mjs) · [Reviewer](../.claude/agents/reviewer.md) · [CI](../.github/workflows/ci.yml) |
| Reproduce a reported failure | The triage agent converts a maker’s failed turn into a replay. A developer can rerun it against a configured model and inspect the trace after a fix. | [Triage agent](../.claude/agents/ops-triage.md) · [Repair workflow](../.claude/skills/fix-failure/SKILL.md) |

In Claude Code, use `/feature` with a product request or `/fix-failure` with a tester report. From a terminal, run the same gate as CI, or use your configured chat model to evaluate the storyteller’s own decisions.

```sh
pnpm gate
pnpm eval --runs 3 --min 0.9
pnpm eval --replay evals/replays/example-redraw.json --runs 3 --min 1
```

