# PetaPeta · ぺたぺた

Tell Peta a story idea and watch a picture book take shape beside the conversation. Peta interviews you, writes the spreads, illustrates them with recurring characters, and revises the page you point to. You can work by voice or text and export the finished book for print. [Open PetaPeta](https://petapeta-dev.pages.dev/)

![Pages from a picture book made in PetaPeta](docs/pages.webp)

## What we built for c0mpiled-15

PetaPeta addresses YC’s **$15/hour Experts** challenge. A gift-shop assistant could interview a customer about a family memory and turn it into a personalized picture book. The assistant directs the story, characters and revisions in everyday language. Peta handles writing, illustration and print layout. [YC request](https://www.ycombinator.com/rfs#the-15-an-hour-expert) · [Hackathon brief](https://luma.com/tptokyo2026_c0mpiled15)

The **software factory** improves PetaPeta itself. These incidents show which checks the factory runs.

| What went wrong | How we knew the fix worked |
| --- | --- |
| A tester spotted a cloudy patch behind the author’s name. The web reader and PDF exporter both painted over the illustration. | QA used the same drawing on a cover and an inside page. The original exporter produced different image bytes. After the fix, the images matched and the lettering remained editable. [Compare the covers](docs/specs/002-cover-lettering.md) |
| During a live evaluation, Peta answered a reader by listing internal tools such as `write_spread`. | The original run passed 4 of 5 cases. After a prompt change, the team ran each case three times. All 15 passed. [Read Peta’s actual replies](backend/functions/evals/recordings/tool-disclosure.json) |
| A signed-in maker could open the bookshelf without seeing their remaining credits. | A real browser checks the numeric balance on a Japanese phone viewport and an English desktop viewport, watches it change on the shelf and in the editor, then reloads at zero. [Browser regression](web/qa/balance.mjs) |

### Watch the cover repair

The [recorded run](docs/factory-runs/run-2026-12-05T07-23-21-125Z.json) starts with the tester’s report and ends 2 minutes 51 seconds later with an independently reviewed [patch](docs/factory-runs/2026-12-05T07-23-21-125Z.patch). In between, QA reproduces the failure, a triage agent locates the overlay, a coding agent edits both renderers, and QA runs the regression, full gate and build. The local run ends when it saves the patch.

Run the product with `pnpm dev` on port 5183. Start the local factory independently in a second terminal on port 5190. The product build contains only the book app.

From the repository root, use Node 22.12+ and pnpm to open the dashboard:

```sh
pnpm install --frozen-lockfile
pnpm factory:dashboard
```

Open [Demo cases](http://127.0.0.1:5190/factory/?view=demo) to compare the covers. [Operations](http://127.0.0.1:5190/factory/) shows the agent handoffs and run history. To watch agents attempt a fresh repair, sign in to the Claude Code CLI and select **Start cover repair run**. The dashboard streams events from an isolated checkout. While the service is running, its local monitor also checks new commits for the cover regression every 30 seconds.

Two checks run locally without model credentials:

```sh
pnpm factory:cover   # Test the current cover exporter
pnpm factory:demo    # Replay the recorded storyteller replies against the acceptance check
```

### How a production signal becomes a pull request

Once enabled on the public repository’s default branch, the hourly workflow reads counts of failed chat turns, failed illustrations and slow drawings from Google Cloud Logging. Agents receive the signal type and count. Triage can stop when the evidence is insufficient. The cover incident above came from a tester. [Monitor thresholds and connection instructions](scripts/improvement/README.md)

```mermaid
flowchart TD
    monitor[Monitor production logs] -->|Recurring problem| triage[Triage investigates]
    triage -->|Actionable defect| test[QA writes a regression test]
    test --> fix[Coding agent implements a fix]
    fix --> verify[Clean runner proves the old code fails and the fix passes]
    verify -->|Checks pass| pr[Factory opens or updates a pull request]
    pr --> review{Independent PR review}
    review -->|Approve| merge[Request merge under branch rules]
    review -->|Rework once| fix
    review -->|Decision needed| owner[Ask the owner on the PR]
    merge --> release[Existing release process]
    release --> monitor
```

The factory opens the PR. Its reviewer can request a correction, send a product decision to the owner, or request a squash merge of the tested commit. A failed check blocks publication. A second request for corrections leaves the PR open. GitHub’s required approvals still apply. The dashboard shows GitHub job status when a workflow run is available. [Production workflow](.github/workflows/improvement.yml) · [PR reviewer](.github/workflows/factory-review.yml)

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

In this [two-minute balance replay](docs/factory-runs/run-2026-12-05T09-17-13-928Z.json), Quinn’s failing phone check triggered Ada. Quinn then verified the [agent-written patch](docs/factory-runs/2026-12-05T09-17-13-928Z.patch) in a separate checkout. Ren inspected the tested source and [approved it](docs/factory-runs/agents/ren/2026-12-05T09-17-13-928Z/review.txt).

The operator dashboard shows active work, decisions and failures, and local and GitHub run history. Open a loop’s Overview to see its handoff map, timeline and evidence. Each participating agent has a tab with their actions and logs for that loop. Solid arrows show recorded handoffs and dashed arrows show possible routes. Select an agent to see its current assignment, incoming and outgoing handoffs, next declared workflow step, and timestamped commands. Select a run to follow the handoffs. The replay reintroduces the observed shelf omission in a temporary checkout. The agents run normally and end the replay after review. Local workspaces and credentials stay under the ignored `.factory-runs/` directory.

### When a family correction stops at the cover

A tester reported that the illustrator invented family members and later applied corrections only to the cover. The factory now tests the whole sequence with fictional characters. It checks what the maker was asked, which character reference changed, and precisely which pages were queued after approval. A cover repaint alone fails QA even if the tool returns success. In the [recorded model run](docs/factory-runs/run-2026-12-05T09-33-27-187Z.json), the storyteller asked first, revised the shared reference, and queued the interiors after approval. [Family QA and tester monitoring](scripts/improvement/README.md#family-continuity)

### When a successful chat leaves the book unchanged

An internal tester asked for the author credit on a cover to print in white. Peta replied normally but could only adjust the title ink. The fix adds a separate credit colour to the storyteller, web reader and both PDF exports. The regression checks that changing the credit leaves the title and illustration alone. [Storyteller regression](backend/functions/test/storyteller.test.ts) · [PDF regression](backend/functions/test/print.test.ts)

For new turns, the product records a topic and reason when it recognizes an edit refusal, a completion claim without a matching tool action, or a maker saying an edit still hasn't appeared. The initial topics are cover credit, page layout and illustration revision. These are leads for triage. QA still has to reproduce a defect before the factory proposes a PR.

For an enrolled tester, the local dashboard also shows signals from saved conversations and Opus’s assessment of the current code. It can pick up feedback that predates the new logging. [Run the tester monitor](scripts/improvement/README.md#internal-tester-monitor)

### Which models run the factory?

The local triage, coding and review agents use **Claude Opus**. The GitHub workflow uses Opus for diagnosis, test writing, implementation, rework and both reviews. The interactive spec writer, eval writer, ops triage and reviewer also select Opus. The factory uses Claude Code’s `opus` alias, which resolved to `claude-opus-5-5` on the demo machine. The archived cover repair predates this setting.

Monitoring, test execution, PR creation and merging run as scripts or GitHub Actions and use no language model.

Peta’s customer-facing storyteller uses the product’s `CHAT_PROVIDER` and `CHAT_MODEL` settings. [Local repair runner](web/factory/server.mjs) · [Scheduled agents](scripts/improvement/agents.mjs) · [Interactive agent definitions](.claude/agents/)

### How we develop PetaPeta

| Stage | Agent or automation | Artifact a reviewer can inspect |
| --- | --- | --- |
| Specify a change | The spec writer turns a feature request into observable acceptance criteria. | [Agent instructions](.claude/agents/spec-writer.md) · [Specs](docs/specs/) |
| Build and evaluate | The feature workflow calls the eval writer, implements the change and drives real storyteller tools with book fixtures. | [Feature workflow](.claude/skills/feature/SKILL.md) · [Behavior cases](backend/functions/evals/cases.ts) |
| Review | The local gate checks types, tests and tracked files for secrets. CI repeats the gate on pushes and PRs. PRs also get an agent review when its API key is configured. | [Quality gate](scripts/factory/gate.mjs) · [Reviewer](.claude/agents/reviewer.md) · [CI](.github/workflows/ci.yml) |
| Reproduce a reported failure | The triage agent converts a maker’s failed turn into a replay. A developer can rerun it against a configured model and inspect the trace after a fix. | [Triage agent](.claude/agents/ops-triage.md) · [Repair workflow](.claude/skills/fix-failure/SKILL.md) |

In Claude Code, use `/feature` with a product request or `/fix-failure` with a tester report. From a terminal, run the same gate as CI, or use your configured chat model to evaluate the storyteller’s own decisions.

```sh
pnpm gate
pnpm eval --runs 3 --min 0.9
pnpm eval --replay evals/replays/example-redraw.json --runs 3 --min 1
```

### Product source

- [Web app](web/) — the bookshelf, live maker and reader.
- [Storyteller](backend/functions/src/storyteller.ts) — the interview, manuscript edits and illustration tool calls.
- [Illustrations](backend/functions/src/pictures.ts) and [print output](backend/functions/src/print.ts) — reference-based drawing, page revisions and PDFs.
- [Model adapters](backend/functions/src/ai/) — configurable chat, image, hearing and voice providers.

## Run it locally

You need Node 22+, pnpm (`corepack enable`) and Java 21+ for the Firestore emulator (`brew install openjdk@21` on macOS). You don't need a Firebase or cloud account: everything runs on the local emulators.

```
pnpm install
pnpm dev
```

Open http://127.0.0.1:5183 and press **Sign in locally** (テスト環境にログイン) on the sign-in page. Books live only while the emulators run.

The first `pnpm dev` creates `backend/functions/.env.local` (models) and `backend/functions/.secret.local` (keys). Until you fill them in, every model is a free stand-in: the character echoes what you say and pictures are placeholders. Restart `pnpm dev` after changing either file.

## Add your own models and keys

Each kind of model takes a provider and a model id in `.env.local`, plus a key in `.secret.local`:

| Kind | Settings | Providers |
|---|---|---|
| Chat (the storyteller) | `CHAT_PROVIDER`, `CHAT_MODEL` | `compatible`, `anthropic`, `gateway`, `fake` |
| Pictures | `IMAGE_PROVIDER`, `IMAGE_MODEL` | `compatible`, `gateway`, `fake` |
| Hearing the mic | `HEAR_PROVIDER`, `HEAR_MODEL` | `compatible`, `gateway`, `fake` |
| Reading aloud | `VOICE_PROVIDER`, `VOICE_MODEL`, `VOICE_NAME` | `compatible`, `gateway`, `fake` |

- **`compatible`**: any provider with the common OpenAI-style REST API (`/chat/completions`, `/images/generations` and `/images/edits`, `/audio/transcriptions`, `/audio/speech`). Set `COMPATIBLE_BASE_URL` (ending in `/v1` or the provider's equivalent) and put `COMPATIBLE_API_KEY` in `.secret.local`. `COMPATIBLE_CHAT_OPTIONS` takes optional JSON that is merged into every chat request, for provider-specific fields.
- **`anthropic`**: chat through Anthropic's Messages API. Put `ANTHROPIC_API_KEY` in `.secret.local`.
- **`gateway`**: a service of your own (see below).
- **`fake`**: the free stand-in.

What the models must support:
- The chat model must support **tool calling**, because the storyteller writes the book through tools. On `compatible`, the tools go through `/chat/completions`, and some models only accept them on other endpoints.
- The image model must accept **reference images** (image edits), so the characters stay the same from page to page.
- The voice model must return raw 16-bit PCM at 24 kHz.

You can mix providers, for example chat on `anthropic` and pictures on `compatible`. Leave a kind on `fake` until you need it: pictures cost the most, and hands-free talking needs both hearing and voice.

A minimal `.env.local` for chat and pictures:

```
CHAT_PROVIDER=compatible
CHAT_MODEL=<a chat model with tool calling>
IMAGE_PROVIDER=compatible
IMAGE_MODEL=<an image model that accepts reference images>
COMPATIBLE_BASE_URL=https://<your provider>/v1
```

And in `.secret.local`, replace `none` with your key: `COMPATIBLE_API_KEY=...`.

### Your own gateway

Set a provider to `gateway`, put `AI_ENDPOINT` in `.env.local` and `AI_API_KEY` in `.secret.local`. The gateway receives the neutral request shapes from `src/ai/types.ts` as JSON:

| Path | Request | Response |
|---|---|---|
| `POST /chat` | `{ model, system, messages, tools }` | `{ message, stop, usage }` |
| `POST /paint` | `{ model, prompt, shape, references: base64[] }` | `{ png: base64, usage? }` |
| `POST /hear` | `{ model, audio: base64, mime, lang }` | `{ text }` |
| `POST /say` | `{ model, text, voice, manner }` | 16-bit mono PCM at 24 kHz, streamed |

To add another vendor, write an adapter for one of the interfaces in `src/ai/types.ts` and list it in `src/ai/registry.ts`.

### Style samples

The style samples under `web/public/looks/` are placeholders. To draw real ones with your image model (delete the old files first):

```
cd backend/functions
IMAGE_PROVIDER=compatible IMAGE_MODEL=<model> COMPATIBLE_BASE_URL=<url> COMPATIBLE_API_KEY=<key> pnpm exec tsx scripts/draw-samples.ts
```

## Check

```
pnpm gate    # everything CI checks
```

## Deploy

Set your Firebase project in `backend/.firebaserc` and your Pages project in `backend/package.json`, then:

```
cd backend
firebase functions:secrets:set COMPATIBLE_API_KEY --project dev   # and any other key you use; set unused ones to none
pnpm release:check                      # dry run
pnpm release                            # functions, Firestore rules and indexes
cd .. && pnpm --filter ehon-web build
cd backend && pnpm exec wrangler login && pnpm release:web
```

The web build reads `web/.env.production.local` (Firebase web config, App Check site key, `VITE_ASSETS_URL`). Deployed settings go in `backend/functions/.env.<project>`. Both files are git-ignored.
