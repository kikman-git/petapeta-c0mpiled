# ぺたぺた: working agreement for agents

This repo is built by an agent software factory. A feature goes through the `feature` skill; a failure seen by a tester goes through the `fix-failure` skill. Both end at the same gate.

## Map
- `web/`: Vite + React site; the maker is chat beside the live book.
- `backend/functions/src/storyteller.ts`: the storyteller agent: system prompt, tools, turn loop (`runTurn`).
- `backend/functions/src/ai/`: one neutral interface per model kind (`types.ts`) and adapters; the app never imports a vendor SDK outside `src/ai/`.
- `backend/functions/src/pictures.ts`: picture jobs and geometry; `print.ts`: print PDFs.
- `backend/functions/evals/`: behaviour evals for the storyteller (harness, cases, runner).
- `docs/specs/`: one spec per feature, written before code.
- `scripts/factory/`: the gate, the leak scan and the guard hook.

## Invariants (the reviewer checks these)
- Vendors stay behind `src/ai/types.ts`; no model ids or vendor names in code outside adapters, and none in prompts.
- Every storyteller behaviour that matters to a maker has an eval case naming the requirement it guards.
- Tests never call paid models: unit tests use scripted models and the in-memory database in `evals/harness.ts`.
- Keys live only in git-ignored `.secret.local`; the guard hook blocks edits to it.
- Comments are one-liners that carry a reason or a TODO, never a restatement of the code.

## Commands
- `pnpm gate`: leak scan, type-checks, unit tests. Must pass before handing work back.
- `pnpm gate --evals`: also runs the storyteller evals against the chat model in `.env.local` (costs tokens; no pictures are drawn).
- `pnpm eval --case <id> --runs 3`, `pnpm eval --replay <turn.json>`: one case, or a saved failing turn.
- `pnpm dev`: local app on the emulators with free stand-in models.
