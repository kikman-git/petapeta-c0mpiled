---
name: feature
description: Takes a feature from idea to a reviewed pull request through the factory's stages - spec, evals, code, gate, review. Use when someone asks for a new feature or a change in behaviour.
---
# Feature pipeline

Run the stages in order. Each stage ends in a file or a check, never only in chat. Stop and ask the person if a stage fails twice.

1. **Spec**: hand the idea to the `spec-writer` agent. Continue only once `docs/specs/NNN-*.md` exists with every decision made.
2. **Branch**: `git switch -c feat/NNN-short-name`.
3. **Tests first**: hand the spec to the `eval-writer` agent for storyteller behaviour; write unit tests for everything else. They must fail now.
4. **Build**: implement the smallest change that meets the spec. Respect CLAUDE.md invariants.
5. **Gate**: `pnpm gate`. If the change touches the storyteller, also `pnpm eval --runs 3 --min 0.9`. Fix until both pass; never weaken a check to pass it.
6. **Review**: hand the diff to the `reviewer` agent. Fix every `CHANGES` finding, then gate again.
7. **Ship**: commit with the spec number in the message, push the branch, open a pull request whose body links the spec, lists the eval results and the reviewer's verdict. CI repeats the gate; a person merges.
