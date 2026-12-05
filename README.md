# PetaPeta · ぺたぺた

PetaPeta turns a conversation into a print-ready picture book. Tell Peta who the story is for, work through the pages together, and ask for changes in ordinary language.

[Watch the hackathon demo on YouTube](https://youtu.be/9dHBlJB2uNs) · [Try PetaPeta](https://petapeta-dev.pages.dev/)

![Four scenes from the panda’s love letter: beach volleyball, a heart-shaped flower, a rocket, and the panda giving the rabbit a tulip](docs/pages.webp)

*きみへの言葉を探して · Searching for Words for You. A panda travels to Mercury looking for the words to tell a rabbit he loves her. The maker left the last page blank to finish the letter by hand.*

## What we built for c0mpiled-15

**The product** gives a gift-shop assistant the tools to turn a customer’s memory into a personalized book. The assistant interviews the customer and directs revisions. Peta handles writing, illustration and print layout. This is our application of YC’s [$15-an-Hour Expert](https://www.ycombinator.com/rfs#the-15-an-hour-expert).

**The software factory** develops and repairs PetaPeta. It takes a report or a failed check, reproduces the problem in an isolated checkout, changes the code, tests the result and records an independent review. Its local dashboard shows one row per loop. Open a row to see the handoffs, each agent’s logs, and what reached production. [Hackathon brief](https://luma.com/tptokyo2026_c0mpiled15)

## A mistake the factory missed

An agent restored the missing credit balance on the Japanese bookshelf. QA saw all 100 credits and passed the change. On a 390-pixel phone, the final **た** in **ぺたぺた** had dropped onto a second line. A tester spotted it in the screenshot.

| Before the layout repair | After the layout repair |
| --- | --- |
| <img src="docs/factory-runs/agents/quinn/2026-12-05T09-58-43-510Z/before.png" width="235" alt="Japanese mobile bookshelf with the last character of the brand on a second line"> | <img src="docs/factory-runs/agents/quinn/2026-12-05T09-58-43-510Z/after.png" width="235" alt="Same mobile bookshelf with the full brand on one line and the balance still visible"> |

We added an assertion that measures the rendered wordmark. The factory then replayed the report with a synthetic account. Follow the evidence in GitHub or open the same loop in the local dashboard.

| Agent | What happened |
| --- | --- |
| Scout · Monitor | Recorded the reported mobile layout issue and handed it to QA. [Loop timeline](docs/factory-runs/run-2026-12-05T09-58-43-510Z.json) |
| Quinn · QA | Reproduced the break in Chromium. After the repair, repeated the same checkpoint and ran the project checks. [QA results](docs/factory-runs/agents/quinn/2026-12-05T09-58-43-510Z/qa.json) |
| Ada · Development | Kept the wordmark on one line and allowed the adjacent controls to wrap. [CSS patch](docs/factory-runs/2026-12-05T09-58-43-510Z.patch) |
| Ren · Review | Independently reviewed the tested patch and approved it. The isolated replay ended here. [Review](docs/factory-runs/agents/ren/2026-12-05T09-58-43-510Z/review.txt) |
| Robin · Release | The linked release record documents the subsequent verification of the CSS served by the product site. [Merged repair](https://github.com/kikman-git/petapeta-c0mpiled/pull/7) · [Production record](docs/factory-runs/run-2026-12-05T10-01-06-085Z.json) |

## Open the factory locally

From the repository root, use Node 22.12+ and pnpm. The recorded loop includes the screenshots, patch and agent logs. Viewing it requires no model key or Firebase account. To connect real models or run a fresh repair, see [Local environment](#local-environment) below.

```sh
pnpm install --frozen-lockfile
pnpm factory:dashboard
```

[Open the wordmark loop](http://127.0.0.1:5190/factory/?run=2026-12-05T09-58-43-510Z#loop-detail). **Overview** shows the handoff map and before-and-after images. Select **Quinn**, **Ada** or **Ren** to inspect that agent’s work. New local runs stream into the dashboard. GitHub check status refreshes separately.

## Run the product and checks

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start the book app and Firebase emulators. Requires Java 21+. [Local product](http://127.0.0.1:5183/) |
| `pnpm gate` | Check types, run regression tests and scan tracked files for credentials. |
| `pnpm factory:demo` | Replay the recorded storyteller mistake that exposed internal tool names. |
| `pnpm factory:worker --replay-wordmark` | Run a fresh repair in an isolated checkout. Uses local Claude Code, Java and Chromium. |

### Local environment

**For the recorded factory demo**, run `pnpm factory:dashboard` with the defaults. **For the book app**, run `pnpm dev` in a second terminal and choose **Sign in locally**. The first launch creates the two backend files below and uses stand-in models. The web app already points to the local emulators.

To generate a book with a real storyteller and illustrator, edit these files and restart `pnpm dev`. This example uses one provider that supports both chat tool calls and reference-image edits.

**`backend/functions/.env.local`** — replace the URL and model IDs with your provider’s values.

```dotenv
COMPATIBLE_BASE_URL=https://your-provider.example/v1
CHAT_PROVIDER=compatible
CHAT_MODEL=your-tool-calling-model
IMAGE_PROVIDER=compatible
IMAGE_MODEL=your-image-edit-model
```

**`backend/functions/.secret.local`** — set the matching provider key.

```dotenv
COMPATIBLE_API_KEY=your-provider-key
```

**For a fresh factory repair**, sign in to the local Claude Code CLI and install the QA browser with `pnpm --dir web exec playwright install chromium`. The dashboard and worker also read the optional, git-ignored `.factory-runs/factory.env`. Set `JAVA_HOME` there if the worker needs your JDK 21 path. Set `FACTORY_ORIGINAL_REPO` only when connecting the automatic browser worker to a production release checkout.

**For enrolled tester monitoring**, export `FACTORY_LOG_PROJECT` and `FACTORY_TESTER_UID` in the terminal running `pnpm factory:tester`. This command uses a Firebase CLI session with read access to that tester’s books. [Monitor setup](scripts/improvement/README.md#internal-tester-monitor)

Local Claude Code uses Opus for diagnosis, implementation and review. Browser tests, screenshot capture and release checks run as scripts. The product’s storyteller and illustrator use separately configured models. [Product setup and deployment](docs/setup.md) · [Factory operation and agent models](docs/factory.md) · [Production monitoring and PR automation](scripts/improvement/README.md)
