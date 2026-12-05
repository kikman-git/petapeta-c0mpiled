// Runs the storyteller evals against the chat model set in .env.local / .secret.local (or the environment).
// pnpm eval [--case <id>] [--runs <n>] [--min <0..1>] [--replay <file.json>]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chatModel } from '../src/ai/registry';
import { cases, noCrash, noToolErrors, replies, type EvalCase } from './cases';
import { playTurn, type TurnInput } from './harness';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

function readEnv(file: string): Record<string, string> {
  if (!existsSync(file)) return {};
  const pairs = readFileSync(file, 'utf8').split('\n').map(line => line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)).filter(match => !!match);
  return Object.fromEntries(pairs.map(match => [match[1], match[2].replace(/^(['"])(.*)\1$/, '$2')]));
}
const env = { ...readEnv(join(root, '.env.local')), ...readEnv(join(root, '.secret.local')), ...process.env } as Record<string, string | undefined>;
const key = (name: string) => (env[name] && env[name] !== 'none' ? env[name]! : '');

const args = process.argv.slice(2);
const flag = (name: string) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : undefined; };
const runs = Number(flag('runs') ?? 1);
const min = Number(flag('min') ?? 0.8);

const model = chatModel({
  chatProvider: env.CHAT_PROVIDER ?? 'fake', chatModel: env.CHAT_MODEL ?? '',
  imageProvider: 'fake', imageModel: '', hearProvider: 'fake', hearModel: '', voiceProvider: 'fake', voiceModel: '',
  compatible: { baseUrl: env.COMPATIBLE_BASE_URL ?? '', key: key('COMPATIBLE_API_KEY'), chatOptions: env.COMPATIBLE_CHAT_OPTIONS ? JSON.parse(env.COMPATIBLE_CHAT_OPTIONS) : undefined },
  anthropicKey: key('ANTHROPIC_API_KEY'), gateway: { endpoint: env.AI_ENDPOINT ?? '', key: key('AI_API_KEY') }, lenient: false,
});
if (model.id === 'fake-chat') {
  console.error('Evals need a real chat model: set CHAT_PROVIDER and CHAT_MODEL (and its key). The stand-in only echoes.');
  process.exit(2);
}

function selected(): EvalCase[] {
  const replay = flag('replay');
  if (replay) {
    // A saved failing turn from production or a tester becomes a case, so a fix can be proven against it.
    const input = JSON.parse(readFileSync(replay, 'utf8')) as TurnInput & { id?: string };
    return [{ ...input, id: input.id ?? `replay:${replay}`, requirement: 'A turn that failed before now completes cleanly.', checks: [noCrash, noToolErrors, replies] }];
  }
  const only = flag('case');
  const chosen = only ? cases.filter(item => item.id === only) : cases;
  if (!chosen.length) throw new Error(`No case "${only}". Cases: ${cases.map(item => item.id).join(', ')}`);
  return chosen;
}

const results = [];
for (const item of selected()) {
  for (let run = 0; run < runs; run++) {
    const started = Date.now();
    const trace = await playTurn(model, item);
    const failures = item.checks.map(check => check(trace)).filter((failure): failure is string => !!failure);
    results.push({ case: item.id, requirement: item.requirement, run, passed: !failures.length, failures, ms: Date.now() - started, tools: trace.tools.map(use => use.name + (use.isError ? '!' : '')), said: trace.said, usage: trace.usage });
    console.log(`${failures.length ? 'FAIL' : 'pass'}  ${item.id}${runs > 1 ? ` #${run + 1}` : ''}  [${trace.tools.map(use => use.name).join(', ')}]${failures.length ? `\n      ${failures.join('\n      ')}` : ''}`);
  }
}

const passRate = results.filter(result => result.passed).length / results.length;
const report = { at: new Date().toISOString(), model: model.id, runs, passRate, min, results };
mkdirSync(join(here, 'reports'), { recursive: true });
const file = join(here, 'reports', `${report.at.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify(report, null, 2));
console.log(`\n${Math.round(passRate * 100)}% passed (needs ${Math.round(min * 100)}%). Report: ${file}`);
process.exit(passRate >= min ? 0 : 1);
