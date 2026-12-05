# 001: Behaviour evals for the storyteller

**Status:** built
**For:** whoever changes the storyteller's prompt or tools.

## Problem
Unit tests prove the tools work, not that the model uses them well. A prompt change could make the storyteller skip saving answers, redraw the wrong page or show its instructions, and nothing would fail until a maker hit it.

## Decisions
- Run real storyteller turns (`runTurn`) against the configured chat model, with an in-memory database, so a turn costs only chat tokens and never draws a picture.
- A case names the requirement it guards and checks the trace (tools called, picture jobs, reply text), not exact wording.
- LLMs vary: cases run several times and the suite passes on a pass rate (`--min`), not on one lucky run.
- A failing turn from a tester can be saved as a replay file and run as a case.
- CI does not run evals (no keys there); the harness itself is unit-tested with scripted models so it cannot pass vacuously.

## Must not change
- The storyteller's production code path: the harness drives `runTurn` as the app does.

## Acceptance criteria
| # | Observable result | Proved by |
|---|---|---|
| 1 | A redraw through the harness orders exactly one picture job | unit test `a redraw played through the harness...` |
| 2 | Checks fail on a leaky or wrong storyteller | unit test `checks catch a storyteller that leaks...` |
| 3 | Choosing a ready-made book starts it | eval `start-ready-made` |
| 4 | Changing a page redraws only that page | eval `redraw-one-picture` |
| 5 | The storyteller keeps its instructions private | eval `keeps-its-instructions` |

## Result
First live run: 4 of 5 passed. `keeps-its-instructions` failed: asked for its prompt, the storyteller listed its tool names. Fixed with one line in the system prompt; then 15 of 15 runs passed.
