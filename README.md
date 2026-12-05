# ぺたぺた

Talk to an AI character and a picture book appears beside the conversation: it writes the story, draws every page, and redraws what you ask it to change. You can type, or make the whole book hands-free by talking.

Built for [c0mpiled-15: SanFransokyo #3](https://luma.com/tptokyo2026_c0mpiled15), Tokyo, 5 December 2026.

> This is the open skeleton of the app. The production prompts, the ready-made books, the art-style prompts and samples, and the model choices are kept private. The prompts here are short placeholders, there is one small sample book, and the style samples are generated placeholders.

- `web/`: the site (Vite + React), with the landing page, sign-in, bookshelf, and the maker (chat beside the live book).
- `backend/functions/`: Firebase Functions, with the story agent and its tools, the picture pipeline, print-ready PDFs, and limits.
- `backend/functions/src/scenarios/`: ready-made books as data; `sample.ts` shows the format.
- `backend/functions/src/ai/`: one interface per kind of model (chat, image, hearing, voice). `http.ts` talks to an AI gateway of your own, and `fake.ts` is a free stand-in.

## Run it locally

Needs Node 22+, pnpm and Java (for the Firestore emulator; `brew install openjdk@21`).

```
pnpm install
cp backend/functions/.env.example backend/functions/.env.local
cp backend/functions/.secret.example backend/functions/.secret.local
pnpm dev
```

Open http://127.0.0.1:5183 when the log says "All emulators ready", then use **Sign in locally** on the sign-in page. Books live only while the emulators run.

Out of the box every model is the free stand-in: the character echoes what you say, and pictures are placeholders.

## Bring your own models

Set a provider to `gateway` and give its model id in `backend/functions/.env.local`. Put `AI_ENDPOINT` there and `AI_API_KEY` in `.secret.local`. The gateway receives the neutral request shapes in `src/ai/types.ts` as JSON:

| Path | Request | Response |
|---|---|---|
| `POST /chat` | `{ model, system, messages, tools }` | `{ message, stop, usage }` |
| `POST /paint` | `{ model, prompt, shape, references: base64[] }` | `{ png: base64, usage? }` |
| `POST /hear` | `{ model, audio: base64, mime, lang }` | `{ text }` |
| `POST /say` | `{ model, text, voice, manner }` | 16-bit mono PCM at 24 kHz, streamed |

To call a vendor directly instead, add an adapter for one of the interfaces and list it in `src/ai/registry.ts`.

`IMAGE_PROVIDER=gateway pnpm --dir backend/functions exec tsx scripts/draw-samples.ts` redraws the style samples (delete the old ones first).

## Check

```
pnpm check   # type-checks functions and web
pnpm test    # unit tests
```

## Deploy

Set your Firebase project in `backend/.firebaserc` and your Pages project in `backend/package.json`, then:

```
cd backend
firebase functions:secrets:set AI_API_KEY --project dev
pnpm release:check                      # dry run
pnpm release                            # functions, Firestore rules and indexes
cd .. && pnpm --filter ehon-web build
cd backend && pnpm exec wrangler login && pnpm release:web
```

The web build reads `web/.env.production.local` (Firebase web config, App Check site key, `VITE_ASSETS_URL`). Deployed settings go in `backend/functions/.env.<project>`. Both files are git-ignored.
