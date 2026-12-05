# ぺたぺた

Talk to an AI character and a picture book appears beside the conversation: it writes the story, draws every page, and redraws what you ask it to change. You can type, or make the whole book hands-free by talking.

![Pages from a picture book made in the app](docs/pages.webp)

**Try it:** https://petapeta-dev.pages.dev/

Submission for [c0mpiled-15: SanFransokyo #3](https://luma.com/tptokyo2026_c0mpiled15), Tokyo, 5 December 2026.

> The repo ships with short generic prompts, one small sample book and generated style samples, and with no model chosen: bring your own models and keys (see below).

- `web/`: the site (Vite + React), with the landing page, sign-in, bookshelf, and the maker (chat beside the live book).
- `backend/functions/`: Firebase Functions, with the story agent and its tools, the picture pipeline, print-ready PDFs, and limits.
- `backend/functions/src/scenarios/`: ready-made books as data; `sample.ts` shows the format.
- `backend/functions/src/ai/`: one interface per kind of model (chat, image, hearing, voice), with adapters for OpenAI-style APIs (`compatible.ts`), Anthropic (`anthropic.ts`), your own gateway (`http.ts`) and free stand-ins (`fake.ts`).

## The software factory

The app is built by coding agents (Claude Code) working through a pipeline in this repo. Every stage ends in a file or a check, and one gate decides what can merge.

```
idea ─▶ spec-writer ─▶ docs/specs/NNN.md ─▶ eval-writer ─▶ evals + tests (failing)
     ─▶ build ─▶ pnpm gate (+ evals) ─▶ reviewer agent ─▶ PR ─▶ CI gate + agent review ─▶ human merge
tester failure ─▶ ops-triage ─▶ replay file ─▶ fix ─▶ replay + suite pass ─▶ PR
```

| Stage | In this repo |
|---|---|
| Specification | `.claude/agents/spec-writer.md` interviews until every decision is made and writes `docs/specs/` from `TEMPLATE.md`; each acceptance criterion names the test or eval that proves it. |
| Architecture | `CLAUDE.md` holds the map and the invariants agents must keep; `backend/functions/src/ai/types.ts` keeps every model vendor behind one interface. |
| Code generation | `.claude/skills/feature` runs the stages in order; `.claude/skills/fix-failure` runs the failure loop. |
| Testing & QA | `backend/functions/evals/`: the storyteller agent is run for real against any chat model, on an in-memory database, so a turn costs only chat tokens and draws nothing. Cases name the requirement they guard and pass on a pass rate across runs. The harness is itself unit-tested with scripted models. |
| Review & security | `scripts/factory/leak-scan.mjs` (keys, local settings, image provenance metadata), `.claude/agents/reviewer.md`, and a `PreToolUse` hook (`scripts/factory/guard.mjs`) that stops agents from touching keys, force-pushing, skipping the gate or deploying. |
| Deployment | `.github/workflows/ci.yml` runs the same gate on every push and adds an agent review on pull requests. |
| Operations | `.claude/agents/ops-triage.md` turns a tester's failed turn into `evals/replays/*.json`; `pnpm eval --replay` reproduces it and proves the fix. |

The first live eval run caught a real defect: asked for its instructions, the storyteller listed its tool names (`docs/specs/001-storyteller-evals.md`). One prompt line fixed it, and 15 of 15 runs then passed.

```
pnpm gate                       # leak scan, type-checks, unit tests (what CI runs)
pnpm eval --runs 3 --min 0.9    # storyteller evals against the chat model in .env.local
pnpm eval --replay evals/replays/example-redraw.json   # paths are relative to backend/functions
```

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
