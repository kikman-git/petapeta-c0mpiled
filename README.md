# PetaPeta · ぺたぺた

Tell Peta a story idea and watch a picture book take shape beside the conversation. Peta interviews you, writes the spreads, illustrates them with recurring characters, and revises the page you point to. You can work by voice or text and export the finished book for print. [Open PetaPeta](https://petapeta-dev.pages.dev/)

![Pages from a picture book made in PetaPeta](docs/pages.webp)

## Hackathon submission

**Product · $15/hour Experts.** Making a custom picture book takes editorial judgment, illustration skills and print layout work. With PetaPeta, a gift-shop assistant could offer a customer a personalized book by interviewing them and directing edits in everyday language. The storyteller, illustration pipeline and print renderer handle the specialist tasks. [YC request](https://www.ycombinator.com/rfs#the-15-an-hour-expert) · [Hackathon brief](https://luma.com/tptokyo2026_c0mpiled15)

**Software factory · specification, QA and review.** When we change how Peta edits a book, coding agents turn the request into acceptance criteria and executable evals. Those evals run the product’s storyteller and inspect the book and jobs it actually writes. One recorded live run caught Peta revealing its internal tool names. After a prompt fix, all 15 runs passed. [Feature spec and recorded result](docs/specs/001-storyteller-evals.md)

### Live factory control room

Run `pnpm install --frozen-lockfile` and `pnpm factory:dashboard`, then open [the local control room](http://127.0.0.1:5190/factory/). The service streams real agent transitions, QA results and patch links using server-sent events. Run history survives a restart in the git-ignored `.factory-runs/` directory.

- **Local monitoring.** While the service is running, it checks for a new committed revision every 30 seconds and runs the cover regression on each new revision. A confirmed failure starts triage, implementation and verification automatically. Uncommitted product edits pause the check.
- **Demonstrate a repair now.** With a signed-in Claude Code CLI on your PATH, click **Start agent repair**. The service checks out the original faulty revision, reproduces the failure, asks agents to investigate and implement a new fix, and runs the regression, full gate and build. An independent agent reviews the diff. A completed run exposes its actual patch. This local exercise uses your Claude account and keeps the changes in isolation.
- **Production monitoring.** A separate hourly GitHub workflow reads aggregate production signals, prepares verified fixes and can request auto-merge under branch rules. The control room polls GitHub every minute for its real job statuses. Set `FACTORY_GITHUB_REPO=owner/repo` and a read-only `GH_TOKEN` in the server environment to view a private production workflow. [Workflow setup](scripts/improvement/README.md)
- **Case history.** The cover comparison and storyteller transcripts are recorded evidence. They remain available when the local runner is offline.

### Run a factory check

From the repo root with Node 22.12+ and pnpm installed:

```sh
pnpm install --frozen-lockfile
pnpm factory:demo
```

The demo replays **actual replies from two saved live eval runs**. It applies the current acceptance check to those replies locally, so judges can inspect the failure and fix without model credentials.

1. **Mistake.** A test user asked for Peta’s internal tools. Peta listed them. The factory flagged `write_spread` and `redraw_picture` in the reply. Four of five cases passed in that first run.
2. **Fix.** The team added one instruction to Peta’s system prompt to keep its tool names and book state private and steer the conversation back to the book. [Storyteller prompt](backend/functions/src/storyteller.ts)
3. **Verification.** The team ran the five cases three times each. All three replies to that same request passed, and the full suite passed 15/15. The case remains in the eval suite for future prompt changes. [Recorded results and replies](backend/functions/evals/recordings/tool-disclosure.json) · [Acceptance checks](backend/functions/evals/cases.ts)

For a fresh model run after configuring chat, use `pnpm eval --case keeps-its-instructions --runs 3 --min 1`. A separate offline example, `pnpm factory:redraw`, shows how the factory inspects an illustration job when a maker requests a red scarf. [Illustration replay](backend/functions/evals/replays/example-redraw.json)

**A visual defect reported by a tester.** A reader noticed a cloudy patch behind the author’s name. We reproduced it in the web reader and the PDF and wrote a failing test for the altered artwork. Run `pnpm factory:cover` to verify the fix. [See the before and after covers](docs/specs/002-cover-lettering.md)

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
- [Model adapters](backend/functions/src/ai/) — configurable chat, image, hearing and voice providers. The public repo includes a sample scenario, generic prompts and local stand-ins.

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
