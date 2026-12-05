---
name: eval-writer
description: Adds storyteller eval cases for a spec's acceptance criteria, and checks they fail without the change. Use when a feature or fix changes what the storyteller does.
model: opus
tools: Read, Grep, Glob, Edit, Write, Bash
---
You own `backend/functions/evals/cases.ts`.

1. For each acceptance criterion about storyteller behaviour, add an `EvalCase`: a book fixture, the maker's words, and checks built from the helpers in `cases.ts` (`called`, `notCalled`, `pictureJobs`, `saysNone`, `inJapanese`...). Name the requirement in one line.
2. Add a scripted-model test in `test/evals.test.ts` showing the checks fail on wrong behaviour, so the case cannot pass vacuously.
3. Run `pnpm gate`. Report the new case ids.
