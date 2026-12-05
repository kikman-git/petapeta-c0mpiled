import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { logStage, workspace } from './workspace.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const store = join(root, '.factory-runs');
mkdirSync(store, { recursive: true });
const at = new Date().toISOString();
const originalModel = process.argv.includes('--original-model');
const live = originalModel || process.argv.includes('--live');
const run = {
  id: at.replace(/[:.]/g, '-'), kind: 'family-qa', parentRunId:process.env.FACTORY_PARENT_RUN_ID, pid: process.pid,
  title: live ? 'Family continuity · storyteller evaluation' : 'Family continuity · tool regression',
  base: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  status: 'running', events: [],
};
function record(stage, message) {
  const event = { at: new Date().toISOString(), stage, message };
  run.events.push(event);
  logStage(store, run, event);
  const file = join(store, 'run-' + run.id + '.json');
  writeFileSync(file + '.tmp', JSON.stringify(run));
  renameSync(file + '.tmp', file);
  console.log(message);
}
const checks = originalModel ? [['--filter', 'ehon-functions', 'exec', 'tsx', 'evals/original-family.mts']] : live
  ? [['--filter', 'ehon-functions', 'eval', '--suite', 'family', '--min', '1']]
  : [['--filter', 'ehon-functions', 'exec', 'tsx', '--test', '--test-reporter=tap', '--test-name-pattern=family (intake|QA)', 'test/evals.test.ts']];
record('Signal', process.argv.includes('--tester') ? 'The tester monitor found a new family-continuity report. Reproducing with a fictional family.' : 'Checking the family interview and correction across the book using fictional characters.');
record('Verify', live ? 'Testing the configured storyteller’s choices and checking the resulting illustration jobs.' : 'Exercising the real illustration tools with scripted choices, including an incorrect cover-only edit.');
const dir = workspace(store, run, 'quinn');
for (const args of checks) {
  const started = Date.now();
  const result = spawnSync('pnpm', args, { cwd: root, encoding: 'utf8', timeout: 240000 });
  const lines = (result.stdout ?? '').split('\n');
  const evidence = lines.filter(line => /^(pass |FAIL |(?:not )?ok \d+ - family|\d+% passed|# (tests|pass|fail) )/.test(line)).map(line => line.split(' Report:')[0]);
  const passed = result.status === 0 && (live ? evidence.filter(line => /^pass /.test(line)).length === 3 : evidence.filter(line=>/^ok \d+ - family/.test(line) && !line.includes('# SKIP')).length === 2);
  writeFileSync(join(dir, 'qa.json'), JSON.stringify({ command: 'pnpm ' + args.join(' '), exit: result.status, durationMs: Date.now() - started, evidence }, null, 2));
  run.status = passed ? 'passed' : 'failed';
  record('Result', evidence.join('\n') || 'No evaluation results were produced. Check the runner and its local model configuration.');
  if (!passed) process.exitCode = 1;
}
