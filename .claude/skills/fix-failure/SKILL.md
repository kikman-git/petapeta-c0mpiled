---
name: fix-failure
description: Fixes something the storyteller got wrong for a real maker - reproduce it as a replay, fix it, prove the fix, and keep a case so it cannot come back. Use when a tester reports a refusal, an error or a wrong action.
---
# Failure loop

1. **Reproduce**: hand the report to the `ops-triage` agent. Continue once a replay file in `backend/functions/evals/replays/` fails under `pnpm eval --replay <file> --runs 3`.
2. **Guard**: turn the replay into an eval case in `evals/cases.ts` (the `eval-writer` agent) with a check for the exact wrong behaviour.
3. **Fix**: change the prompt, tool or code that caused it; the smallest change that works.
4. **Prove**: the replay and the new case pass 3 of 3 runs, and the whole eval suite stays at its pass rate: `pnpm gate --evals`.
5. **Ship**: branch `fix/<short>`, the `reviewer` agent, pull request with before/after eval results.
