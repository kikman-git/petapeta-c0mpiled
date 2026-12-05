import { logStage } from './workspace.mjs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { editFeedback } from '../../backend/functions/src/feedback.ts';
import { coverFamilyCorrection, familyFeedback } from './family-feedback.mjs';
import { feedbackSignals } from './feedback-signals.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const store = root + '.factory-runs/';
const requireBackend = createRequire(new URL('../../backend/package.json', import.meta.url));
const firebase = path => requireBackend('firebase-tools/lib/' + path);
const { FACTORY_TESTER_UID: owner, FACTORY_LOG_PROJECT: project } = process.env;
if (!owner || !project) throw Error('Set FACTORY_TESTER_UID and FACTORY_LOG_PROJECT for the internal tester.');
const hosted = process.argv.includes('--github');
const db = '/projects/' + encodeURIComponent(project) + '/databases/(default)/documents';
await mkdir(store, { recursive: true });
async function load() {
  try { return JSON.parse(await readFile(store + 'tester-monitor.json', 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  return { seen: {}, proposals: {}, checked: 0 };
}
async function save(state) {
  await writeFile(store + 'tester-monitor.tmp', JSON.stringify(state), { mode: 0o600 });
  await rename(store + 'tester-monitor.tmp', store + 'tester-monitor.json');
}
async function scan(runId) {
  const state = await load();
  const started = Date.now();
  const weekAgo = started - 7 * 86400000;
  const since = hosted ? started - 2 * 3600000 : state.classifierVersion === 2 ? Math.max(weekAgo, state.checked - 3600000) : weekAgo;
  const auth = firebase('auth');
  await firebase('requireAuth').requireAuth({ ...auth.getProjectDefaultAccount(root + 'backend') });
  const client = new (firebase('apiv2').Client)({ urlPrefix: 'https://firestore.googleapis.com', apiVersion: 'v1' });
  async function query(parent, collectionId, fields, filter) {
    const { body } = await client.post(db + parent + ':runQuery', { structuredQuery: {
      from: [{ collectionId }], where: { fieldFilter: filter },
      select: { fields: fields.map(fieldPath => ({ fieldPath })) },
    } });
    return body.flatMap(row => row.document ?? []);
  }
  const books = await query('', 'picturebooks', ['ownerId'], {
    field: { fieldPath: 'ownerId' }, op: 'EQUAL', value: { stringValue: owner },
  });
  for (const book of books) {
    const bookId = book.name.split('/').at(-1);
    const messages = await query('/picturebooks/' + encodeURIComponent(bookId), 'messages', ['at', 'role', 'text'], {
      field: { fieldPath: 'at' }, op: 'GREATER_THAN_OR_EQUAL', value: { integerValue: String(since) },
    });
    messages.sort((a, b) => Number(a.fields.at.integerValue) - Number(b.fields.at.integerValue));
    let priorAsk = '', priorReply = '', ask, lastCoverCorrection = 0;
    for (const message of messages) {
      const text = message.fields.text?.stringValue ?? '';
      if (message.fields.role.stringValue === 'user') { ask = text; continue; }
      if (ask === undefined) continue;
      const at = Number(message.fields.at.integerValue);
      const coverCorrection = coverFamilyCorrection(ask, text);
      const repeated = coverCorrection && lastCoverCorrection > 0 && at - lastCoverCorrection <= 3600000;
      if (coverCorrection) lastCoverCorrection = at;
      const feedback = familyFeedback(ask, priorAsk, priorReply)
        ?? (repeated ? { topic: 'family-continuity', reason: 'repeated-cover-correction' } : undefined)
        ?? editFeedback(ask, text, priorAsk, priorReply);
      if (feedback) {
        const id = createHash('sha256').update(message.name).digest('hex');
        state.seen[id] = { ...feedback, at: Number(message.fields.at.integerValue) };
      }
      priorAsk = ask;
      priorReply = text;
      ask = undefined;
    }
  }
  state.checked = started;
  state.classifierVersion = 2;
  const groups = {};
  for (const [id, item] of Object.entries(state.seen)) {
    if (item.at < weekAgo) { delete state.seen[id]; continue; }
    const group = groups[item.topic] ??= { count: 0, latest: 0 };
    group.count++;
    group.latest = Math.max(group.latest, item.at);
  }
  if (hosted) {
    for (const topic of Object.keys(groups)) {
      const count = Object.values(state.seen).filter(item => item.topic === topic && item.at >= started - 3600000).length;
      if (!count) continue;
      const signal = 'edit-' + topic;
      const branches = JSON.parse(execFileSync('gh', ['pr', 'list', '--state', 'open', '--search', 'head:factory/' + signal + '-', '--json', 'headRefName'], { encoding: 'utf8' }));
      if (branches.some(pr => pr.headRefName.startsWith('factory/' + signal + '-'))) continue;
      await appendFile(process.env.GITHUB_OUTPUT, 'signal=' + signal + '\ncount=' + Math.min(count, 100) + '\n');
      break;
    }
    return;
  }
  await save(state);
  for (const [topic, group] of Object.entries(groups)) {
    if (state.proposals[topic]?.through >= group.latest) continue;
    let qa = '';
    if (topic === 'family-continuity') {
      try {
        execFileSync(process.execPath, ['scripts/improvement/family-qa.mjs', '--tester'], { cwd: root, env: {...process.env, FACTORY_PARENT_RUN_ID:runId}, timeout: 260000, stdio: 'inherit' });
        qa = 'The fictional tool regressions pass on this checkout. Investigate routing or missing evidence before suggesting a new product fix.';
      } catch {
        qa = 'The family QA run failed. Inspect its evidence before assigning a cause.';
      }
    }
    const prompt = 'You are the PetaPeta triage agent. Read the tracked product source under backend/functions/src and web/src. An internal tester conversation detector found ' +
      group.count + ' possible incidents in the last seven days. ' + feedbackSignals[topic] + ' ' + qa +
      ' These are heuristic signals. Assess whether the current code already supports this, has a reproducible defect, or needs more evidence. Propose one concrete code change and regression check if justified. Keep legitimate restrictions. Reply in up to 110 words. Use only information in this prompt and product source.';
    const source = await mkdtemp(join(tmpdir(), 'petapeta-tester-triage-'));
    let proposal;
    try {
      const archive = execFileSync('git', ['archive', 'HEAD', 'backend/functions/src', 'web/src'], { cwd: root, maxBuffer: 8 * 1024 * 1024 });
      execFileSync('tar', ['-xf', '-', '-C', source], { input: archive });
      proposal = execFileSync('claude', ['-p', '--model', 'opus', '--restricted', '--strict-mcp-config', '--no-session-persistence',
      '--tools', 'Read,Grep,Glob', '--allowedTools', 'Read,Grep,Glob', '--max-budget-usd', '2'], {
      cwd: source, input: prompt, encoding: 'utf8', timeout: 240000,
      }).trim();
    } finally { await rm(source, { recursive: true, force: true }); }
    if (!proposal) throw Error('Triage returned no assessment');
    state.proposals[topic] = { through: group.latest, proposal };
    await save(state);
  }
  console.log(new Date(started).toISOString(), 'Tester signals in the last seven days:', groups);
}
do {
  const at = new Date().toISOString();
  const id = at.replace(/[:.]/g, '-');
  const run = { id, kind: 'tester', pid: process.pid, title: 'Enrolled tester feedback scan', status: 'running', events: [] };
  async function record(message) {
    if (hosted) return;
    run.events.push({ stage: 'Triage', at: new Date().toISOString(), message });
    logStage(store, run, run.events.at(-1));
    const path = join(store, 'run-' + id + '.json');
    await writeFile(path + '.tmp', JSON.stringify(run));
    await rename(path + '.tmp', path);
  }
  try {
    await record('Scanning enrolled tester feedback for repeated refusals and missed edits.');
    await scan(id);
    run.status = 'passed';
    if (!hosted) {
      const state = await load();
      const topics = Object.keys(state.proposals).join(', ');
      await record(topics ? 'Current topics assessed: ' + topics : 'No classified feedback found.');
    }
  }
  catch (error) {
    run.status = 'failed';
    await record('Scan failed. Check Firebase access and the local Claude login.');
    console.error('Tester scan failed:', error.name, 'Check Firebase access and the local Claude login.');
    if (hosted || process.argv.includes('--once')) process.exitCode = 1;
  }
  if (hosted || process.argv.includes('--once')) break;
  await delay(15 * 60000);
} while (true);
