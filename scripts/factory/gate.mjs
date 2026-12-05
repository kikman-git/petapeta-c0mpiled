// The one quality gate. Agents run it before handing work back, CI runs it on every push: same steps, same verdict.
// node scripts/factory/gate.mjs [--evals] [--json]
import { spawnSync } from 'node:child_process';

const withEvals = process.argv.includes('--evals');
const asJson = process.argv.includes('--json');

const steps = [
  { name: 'leak-scan', cmd: 'node', args: ['scripts/factory/leak-scan.mjs'] },
  { name: 'typecheck', cmd: 'pnpm', args: ['check'] },
  { name: 'typecheck-evals', cmd: 'pnpm', args: ['--filter', 'ehon-functions', 'exec', 'tsc', '-p', 'tsconfig.evals.json'] },
  { name: 'tester-signals', cmd: 'node', args: ['--test', 'scripts/improvement/family-feedback.test.mjs'] },
  { name: 'unit-tests', cmd: 'pnpm', args: ['test'] },
  ...(withEvals ? [{ name: 'storyteller-evals', cmd: 'pnpm', args: ['--filter', 'ehon-functions', 'eval'] }] : []),
];

const results = [];
for (const step of steps) {
  const started = Date.now();
  if (!asJson) console.log(`\n▶ ${step.name}`);
  const run = spawnSync(step.cmd, step.args, { stdio: asJson ? 'pipe' : 'inherit', encoding: 'utf8' });
  const passed = run.status === 0;
  results.push({ step: step.name, passed, ms: Date.now() - started, ...(asJson && !passed ? { output: `${run.stdout ?? ''}${run.stderr ?? ''}`.slice(-4000) } : {}) });
  if (!passed) break;
}

const passed = results.length === steps.length && results.every(result => result.passed);
if (asJson) console.log(JSON.stringify({ passed, results }, null, 2));
else console.log(`\n${passed ? '✔ gate passed' : `✖ gate failed at ${results.at(-1).step}`}: ${results.map(result => `${result.step} ${result.passed ? 'ok' : 'FAIL'} ${Math.round(result.ms / 1000)}s`).join(', ')}`);
process.exit(passed ? 0 : 1);
