import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import agents from '../../web/factory/agents.json' with { type: 'json' };

export function workspace(store, run, agent) {
  const dir = join(store, 'agents', agent, run.id);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}
export function logStage(store, run, event) {
  const agent = agents.find(a => a.stages.includes(event.stage))?.id ?? run.events.at(-2)?.agent ?? 'scout';
  event.agent = agent;
  const previous = run.events.at(-2);
  if (previous) event.trigger = { agent: previous.agent, stage: previous.stage, at: previous.at };
  const dir = workspace(store, run, agent);
  writeFileSync(join(dir, 'assignment.json'), JSON.stringify({ run: run.id, title: run.title, agent, responsibility: agents.find(a => a.id === agent).responsibility, revision: run.base ?? null }, null, 2));
  appendFileSync(join(dir, 'events.jsonl'), JSON.stringify(event) + '\n');
}
