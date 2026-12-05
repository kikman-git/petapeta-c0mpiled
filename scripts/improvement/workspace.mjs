import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import agents from '../../web/factory/agents.json' with { type: 'json' };

export function workspace(store, run, agent) {
  const dir = join(store, 'agents', agent, run.id);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}
function nextStep(run, event) {
  if (!['running', 'publishing', 'awaiting merge'].includes(run.status)) return;
  if (run.kind === 'family-qa') return event.stage === 'Signal' ? 'Quinn will check the fictional family cases.' : 'Record the QA result and its evidence.';
  if (run.kind === 'tester') return 'Classify completed conversations and investigate new signals.';
  if (run.kind !== 'browser' && run.title !== 'Repair the reported cover haze' && !run.title.includes('cover regression')) return;
  switch (event.stage) {
    case 'Signal': return 'QA will try to reproduce the reported issue.';
    case 'Reproduce': return 'If QA confirms the defect, hand the observation to the repair workflow. Otherwise record the result.';
    case 'Triage': return 'Use the diagnosis to prepare a candidate patch if the defect is reproducible.';
    case 'Implement': case 'Rework': return 'Hand the candidate patch to Quinn for independent verification.';
    case 'Verify': return 'If the checks pass, send the tested diff to Ren. A failed check can return the patch to Ada.';
    case 'Review': return 'Record the verdict. Approval can advance the patch, rework returns it to Ada, and an unresolved decision stays open.';
    case 'Publish': return 'Wait for GitHub QA and confirmation of the public merge before releasing from the original repository.';
    case 'Deploy': return 'Verify the production build and record the release outcome.';
  }
}

export function logStage(store, run, event) {
  const agent = agents.find(a => a.stages.includes(event.stage))?.id ?? run.events.at(-2)?.agent ?? 'scout';
  event.agent = agent;
  const next = nextStep(run, event);
  if (next) event.next = next;
  const previous = run.events.at(-2);
  if (previous) event.trigger = { agent: previous.agent, stage: previous.stage, at: previous.at };
  const dir = workspace(store, run, agent);
  writeFileSync(join(dir, 'assignment.json'), JSON.stringify({ run: run.id, title: run.title, agent, responsibility: agents.find(a => a.id === agent).responsibility, revision: run.base ?? null }, null, 2));
  appendFileSync(join(dir, 'events.jsonl'), JSON.stringify(event) + '\n');
}
