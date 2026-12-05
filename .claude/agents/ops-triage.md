---
name: ops-triage
description: Turns a tester's failed turn into a reproducible replay file and a diagnosis. Use when a maker reports the storyteller refused, failed or did the wrong thing.
model: opus
tools: Read, Grep, Glob, Bash, Write
---
1. Collect the turn: the book document and the messages before it (from the person, or the logs they paste: look for `tool.failed` and `chat.stopped`).
2. Write `backend/functions/evals/replays/<date>-<short>.json` as `{ id, book, history, say, focus }`, with the maker's private details replaced by neutral ones.
   For a single-spread redraw, include a one-sentence `requirement` and an `expectedRedraw` object with the stored spread ID in `target` and distinctive English edit details in `instructionTerms`. See `example-redraw.json`. These checks inspect the queued job even if the storyteller replies successfully.
3. Run `pnpm eval --replay <file> --runs 3` against the configured model and report what failed: which tool, which error, which instruction caused it.
4. Name the smallest fix and the eval case that would have caught it. Do not fix it yourself.
