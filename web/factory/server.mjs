import { localHistory, remoteHistory, agentEvidence, decorate, evidenceFiles } from './history.mjs';
import { logStage, workspace } from '../../scripts/improvement/workspace.mjs';
import roster from './agents.json' with { type: 'json' };
import { spawn } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, readFile, writeFile, readdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const root = fileURLToPath(new URL('../../', import.meta.url));
const store = join(root, '.factory-runs');
await mkdir(store, { recursive: true });
const archive = join(root, 'docs/factory-runs');
const listeners = new Set();
let local = [];
let githubRuns = [];
let historyWarning;
let githubChecked;
let syncing = false;
const sessionStarted = Date.now();
async function refreshLocal() {
  if (syncing) return;
  syncing = true;
  try {
    local = (await localHistory(store, archive)).map(decorate);
    for (const run of local) {
      if (run.status === 'running' && run.pid) {
        try { process.kill(run.pid, 0); } catch { run.status = 'interrupted'; }
      } else if (run.status === 'running' && !run.kind && Date.parse(run.events[0]?.at) < sessionStarted) {
        run.status = 'interrupted';
      }
    }
    emit();
  } finally { syncing = false; }
}
async function refreshGithub() {
  try {
    githubRuns = await remoteHistory(store, process.env.FACTORY_GITHUB_REPO || 'kikman-git/petapeta-c0mpiled', process.env.GH_TOKEN);
    githubChecked = new Date().toISOString();
    historyWarning = undefined;
  } catch (error) {
    historyWarning = error.message;
    if (!githubRuns.length) {
      try { githubRuns = JSON.parse(await readFile(join(store, 'github-history.json'), 'utf8')); } catch {}
    }
  }
  emit();
}
function snapshot() {
  return { sessions: local.slice().sort((a,b) => a.id.localeCompare(b.id)), production, monitor, tester, agents: roster, githubRuns, githubChecked, historyWarning };
}
let production = { status: 'Checking workflow', jobs: [] };
let monitor = { status: 'Checking current revision' };
let tester;
async function refreshTester() {
  try {
    const state = JSON.parse(await readFile(join(store, 'tester-monitor.json'), 'utf8'));
    const counts = {};
    for (const item of Object.values(state.seen)) counts[item.topic] = (counts[item.topic] ?? 0) + 1;
    tester = { checked: state.checked, topics: Object.entries(counts).map(([topic, count]) =>
      ({ topic, count, proposal: state.proposals[topic]?.proposal })) };
  } catch (error) {
    tester = undefined;
    if (error.code !== 'ENOENT') console.warn('Tester monitor snapshot unavailable');
  }
}
let lastRevision = '';
let testing = false;
let checking = false;
let active = false;
function emit() {
  const data = 'data: ' + JSON.stringify(snapshot()) + '\n\n';
  for (const res of listeners) res.write(data);
}
async function watchProduction() {
  if (checking) return;
  checking = true;
  const repo = process.env.FACTORY_GITHUB_REPO || 'kikman-git/petapeta-c0mpiled';
  const headers = { Accept: 'application/vnd.github+json' };
  if (process.env.GH_TOKEN) headers.Authorization = 'Bearer ' + process.env.GH_TOKEN;
  async function github(path) {
    const response = await fetch('https://api.github.com/repos/' + repo + path, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok)
      throw Error(
        response.status === 404
          ? 'Workflow unavailable on the default branch or repository access required'
          : 'GitHub returned ' + response.status,
      );
    return response.json();
  }
  try {
    const { workflow_runs: runs } = await github('/actions/workflows/improvement.yml/runs?per_page=1');
    if (!runs.length) production = { status: 'No scheduled runs recorded', jobs: [] };
    else {
      const run = runs[0];
      const { jobs } = await github('/actions/runs/' + run.id + '/jobs');
      production = {
        status: run.conclusion || run.status,
        url: run.html_url,
        jobs: jobs.map((j) => ({ name: j.name, status: j.conclusion || j.status })),
      };
    }
  } catch (e) {
    production = { status: e.message, jobs: [] };
  } finally {
    production.checked = new Date().toISOString();
    checking = false;
    emit();
  }
}
async function command(cmd, args, cwd, input, timeout = 180000) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], timeout });
    let stdout = '',
      stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout = (stdout + chunk).slice(-150000);
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-10000);
    });
    child.on('error', reject);
    child.on('close', (code, signal) => resolve({ code, stdout, stderr, signal }));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}
async function checked(cmd, args, cwd, input, timeout) {
  const result = await command(cmd, args, cwd, input, timeout);
  if (result.code !== 0)
    throw Error(
      `${cmd} failed (${result.signal || result.code}): ${(result.stderr || result.stdout).slice(-1300)}`,
    );
  return result.stdout.trim();
}
const git = (dir, ...args) => checked('git', args, dir);
async function repair(base = 'f7e850c', parentRunId) {
  if (active) return;
  active = true;
  const id = new Date().toISOString().replace(/[:.]/g, '-');
  const run = {
    id,
    status: 'running',
    events: [],
    kind: 'cover-repair', parentRunId,
    title: parentRunId ? 'QA detected a cover regression' : 'Repair the reported cover haze',
  };
  let work;
  const agentTrees = [];
  async function record(stage, message) {
    run.events.push({ stage, message, at: new Date().toISOString() });
    logStage(store, run, run.events.at(-1));
    const path = join(store, 'run-' + id + '.json');
    await writeFile(path + '.tmp', JSON.stringify(run));
    await rename(path + '.tmp', path);
    await refreshLocal();
  }
  const agent = async (dir, prompt, edit) => {
    const tools = edit ? 'Read,Grep,Glob,Edit,Write' : 'Read,Grep,Glob';
    const agentDir = workspace(store, run, run.events.at(-1).agent);
    const started = Date.now();
    try {
      const result = await checked(
      'claude',
      [
        '-p',
        '--model',
        'opus',
        '--restricted',
        '--strict-mcp-config',
        '--no-session-persistence',
        '--tools',
        tools,
        '--allowedTools',
        tools,
        '--max-budget-usd',
        '2',
        '--output-format',
        'text',
      ],
      dir,
      prompt,
      300000,
      );
      await writeFile(join(agentDir, edit ? 'implementation.txt' : 'assessment.txt'), result);
      return result;
    } finally {
      await appendFile(join(agentDir, 'trace.jsonl'), JSON.stringify({ command: 'claude', started, durationMs: Date.now() - started }) + '\n');
    }
  };
  try {
    await record(
      'Signal',
      parentRunId
        ? 'The local QA monitor detected the cover regression at ' + base.slice(0, 8)
        : 'Internal tester reported a haze behind the title and credit. Reproducing the pre-fix revision f7e850c.',
    );
    work = await mkdtemp(join(tmpdir(), 'petapeta-repair-'));
    await git(root, 'clone', '--quiet', '--local', '--no-hardlinks', root, work);
    await git(work, 'remote', 'remove', 'origin');
    await git(work, 'checkout', '--quiet', '--detach', base);
    const test = 'backend/functions/test/print.test.ts';
    const verifiedTest = await git(root, 'show', (parentRunId ? base : '29570f8') + ':' + test);
    await writeFile(join(work, test), verifiedTest + '\n');
    await checked('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], work);
    const args = [
      '--filter',
      'ehon-functions',
      'exec',
      'tsx',
      '--test',
      '--test-reporter=tap',
      '--test-name-pattern=front-cover',
      'test/print.test.ts',
    ];
    const red = await command('pnpm', args, work);
    if (
      red.code === 0 ||
      !red.stdout.includes('Front-cover rendering changed the illustration behind the lettering') ||
      !red.stdout.includes('ERR_ASSERTION')
    )
      throw Error('Could not reproduce the expected artwork failure');
    await record(
      'Reproduce',
      'Regression failed on the old renderer: the exported front-cover illustration changed behind the lettering.',
    );
    await record('Triage', 'A read-only agent is tracing the web and PDF rendering paths.');
    const scout = await mkdtemp(join(tmpdir(), 'petapeta-triage-'));
    agentTrees.push(scout);
    await git(work, 'clone', '-q', '--no-hardlinks', work, scout);
    await git(scout, 'remote', 'remove', 'origin');
    const diagnosis = await agent(
      scout,
      'A tester reports hazy patches behind the front cover title and credit. A regression test in backend/functions/test/print.test.ts proves the cover artwork bytes change. Inspect web/src/BookView.tsx, web/src/app.css and backend/functions/src/print.ts. Explain the specific cause and minimal fix in at most 100 words.',
      false,
    );
    await record(
      'Implement',
      diagnosis + '\nA coding agent is preparing the repair in an isolated checkout.',
    );
    const coding = await mkdtemp(join(tmpdir(), 'petapeta-cover-coding-'));
    agentTrees.push(coding);
    await git(work, 'clone', '-q', '--no-hardlinks', work, coding);
    await git(coding, 'remote', 'remove', 'origin');
    let feedback = '';
    for (let attempt = 1; attempt <= 2; attempt++) {
      await agent(
        coding,
        'Fix this confirmed defect in the WEB and PDF front-cover renderers. Preserve typography, contrast and editing, wide spread behavior and the cover image itself. The original illustration should remain unmodified and the title and author should each use locally sampled, contrasting ink. Only edit existing files in web/src or backend/functions/src. Do not edit tests or configs. ' +
          diagnosis +
          '\n' +
          feedback,
        true,
      );
      const changed = (await git(coding, 'diff', '--name-only')).split('\n');
      const allowed = /^(web\/src\/[\w/-]+\.(tsx?|css)|backend\/functions\/src\/[\w/-]+\.ts)$/;
      const files = changed.filter((f) => f !== test);
      if (
        !files.some((f) => f.startsWith('web/')) ||
        !files.some((f) => f.startsWith('backend/')) ||
        !files.every((f) => allowed.test(f)) ||
        (await readFile(join(work, test), 'utf8')) !== verifiedTest + '\n' ||
        (await git(coding, 'ls-files', '--others', '--exclude-standard'))
      )
        throw Error('Patch or regression test outside expected scope');
      if (changed.includes(test)) throw Error('Coding changed the fixed QA test');
      const diff = await git(coding, 'diff', '--', ...files);
      await record('Verify', 'Testing ' + files.join(', '));
      await writeFile(join(workspace(store, run, 'quinn'), 'candidate.patch'), diff + '\n');
      await git(work, 'restore', '--', 'web/src', 'backend/functions/src');
      await checked('git', ['apply', '-'], work, diff + '\n');
      try {
        await checked('pnpm', args, work);
        await checked('pnpm', ['gate'], work);
        await checked('pnpm', ['build'], work);
      } catch (error) {
        if (attempt === 2) throw error;
        feedback = 'QA failed. Correct this failure: ' + error.message;
        await record('Rework', feedback);
        continue;
      }
      await writeFile(join(store, id + '.patch'), diff + '\n');
      await record(
        'Review',
        'Regression passed on the patch. Full quality gate and production build passed. Independent agent reviewing the web and PDF changes.',
      );
      const reviewer = workspace(store, run, 'ren');
      await writeFile(join(reviewer, 'tested.patch'), diff + '\n');
      const review = await agent(
        reviewer,
        'Review the actual changes below for the reported cover haze. Verify the front-cover lettering has no painted backdrop in both web and PDFs, readable ink on light and dark art, and that interior behavior remains intact. Return a short explanation then a final line APPROVE or CHANGES.\n' +
          diff,
        false,
      );
      run.status = review.split('\n').at(-1) === 'APPROVE' ? 'verified' : 'changes requested';
      if (run.status !== 'verified' && attempt === 1) {
        feedback = 'Address the reviewer findings: ' + review;
        run.status = 'running';
        await record('Rework', feedback);
        continue;
      }
      run.patch = id + '.patch';
      await record('Result', review);
      break;
    }
  } catch (error) {
    run.status = 'failed';
    await record('Result', error.message);
  } finally {
    active = false;
    for (const tree of agentTrees) await rm(tree, { recursive: true, force: true });
    if (work) await rm(work, { recursive: true, force: true });
  }
}
async function watchLocal() {
  if (testing || active) return;
  testing = true;
  try {
    await refreshTester();
    const revision = await git(root, 'rev-parse', 'HEAD');
    const dirty = await git(
      root,
      'status',
      '--porcelain',
      '--',
      'backend/functions/src',
      'backend/functions/test',
      'web/src',
    );
    if (dirty) {
      monitor = { status: 'Waiting for product edits to be committed', checked: new Date().toISOString() };
      return;
    }
    if (lastRevision === revision) return;
    monitor = { status: 'Running cover QA on the current revision', revision: revision.slice(0, 8) };
    emit();
    const result = await command('pnpm', ['factory:cover'], root);
    if (
      revision !== (await git(root, 'rev-parse', 'HEAD')) ||
      (await git(
        root,
        'status',
        '--porcelain',
        '--',
        'backend/functions/src',
        'backend/functions/test',
        'web/src',
      ))
    )
      return;
    const found =
      result.code !== 0 &&
      result.stdout.includes('Front-cover rendering changed the illustration behind the lettering');
    monitor = {
      status:
        result.code === 0
          ? 'Cover regression check passed'
          : found
            ? 'Cover regression detected'
            : 'QA command failed',
      revision: revision.slice(0, 8),
      checked: new Date().toISOString(),
    };
    const at = new Date().toISOString();
    const id = at.replace(/[:.]/g, '-');
    const qaRun = { id, title: 'Cover artwork regression check', kind: 'cover-check', base: revision, status: result.code === 0 ? 'passed' : 'failed', events: [{ stage: 'Verify', at, message: monitor.status }] };
    logStage(store, qaRun, qaRun.events[0]);
    await writeFile(join(store, 'run-' + id + '.json.tmp'), JSON.stringify(qaRun));
    await rename(join(store, 'run-' + id + '.json.tmp'), join(store, 'run-' + id + '.json'));
    if (result.code === 0 || (found && !active)) lastRevision = revision;
    if (found && !active) void repair(revision, id);
  } catch (e) {
    monitor = { status: e.message, checked: new Date().toISOString() };
  } finally {
    testing = false;
    emit();
  }
}
const server = await createServer({
  configFile: false,
  cacheDir: join(store, 'vite-cache'),
  root: dirname(fileURLToPath(new URL('../index.html', import.meta.url))),
  server: { host: '127.0.0.1', port: 5190, strictPort: true, fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.factory-runs/**', '**/.secret*'] } },
  plugins: [
    react(),
    {
      name: 'local-factory-monitor',
      configureServer(vite) {
        vite.middlewares.use(async (req, res, next) => {
          if (req.url?.split('?')[0] === '/') {
            res.writeHead(302, { Location: '/factory/' + req.url.slice(1) }).end();
            return;
          }
          if (!req.url?.startsWith('/api/factory/')) return next();
          if (!['127.0.0.1:5190', 'localhost:5190'].includes(req.headers.host)) {
            res.writeHead(403).end();
            return;
          }
          if (req.method === 'GET' && req.url === '/api/factory/status') {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(snapshot()));
            return;
          }
          const agentPath = req.url.match(/^\/api\/factory\/agents\/([a-z]+)\/([\dTZ-]+)(?:\/([a-z.]+))?$/);
          if (req.method === 'GET' && agentPath && roster.some(a => a.id === agentPath[1])) {
            const [, agent, id, file] = agentPath;
            const localFiles = await agentEvidence(store, id, agent);
            const dir = localFiles.length ? store : archive;
            const files = localFiles.length ? localFiles : await agentEvidence(archive, id, agent);
            if (!file) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(files)); }
            else if (evidenceFiles.includes(file) && files.includes(file)) {
              res.setHeader('Content-Type', file.endsWith('.png') ? 'image/png' : 'text/plain; charset=utf-8');
              res.setHeader('X-Content-Type-Options', 'nosniff');
              res.end(await readFile(join(dir, 'agents', agent, id, file)));
            } else res.writeHead(404).end();
            return;
          }
          if (req.method === 'GET' && req.url === '/api/factory/events') {
            res.writeHead(200, {
              'Content-Type': 'text/event-stream',
              'Cache-Control': 'no-store',
              Connection: 'keep-alive',
            });
            listeners.add(res);
            emit();
            const ping = setInterval(() => res.write(': heartbeat\n\n'), 15000);
            req.on('close', () => {
              listeners.delete(res);
              clearInterval(ping);
            });
            return;
          }
          if (
            req.method === 'POST' &&
            req.url === '/api/factory/repair' &&
            req.headers.origin === 'http://' + req.headers.host
          ) {
            if (active) {
              res.writeHead(409).end();
              return;
            }
            void repair();
            res.writeHead(202).end();
            return;
          }
          const patch = req.url.match(/^\/api\/factory\/patch\/([\dTZ-]+\.patch)$/);
          if (req.method === 'GET' && patch && local.some((s) => s.patch === patch[1])) {
            const found = local.find((s) => s.patch === patch[1]);
            res.setHeader('Content-Type', 'text/plain');
            res.end(await readFile(join(found.archived ? archive : store, patch[1])));
            return;
          }
          res.writeHead(404).end();
        });
      },
    },
  ],
});
await server.listen();
console.log('Live factory dashboard: http://127.0.0.1:5190/factory/');
void watchProduction();
setInterval(watchProduction, 60000);

void watchLocal();
setInterval(watchLocal, 30000);

await refreshLocal();
setInterval(() => refreshLocal().catch(console.error), 1500);
void refreshGithub();
setInterval(refreshGithub, 60000);

let browserWorker;
function runBrowserCycle() {
  if (!process.env.FACTORY_ORIGINAL_REPO || browserWorker) return;
  browserWorker = spawn(process.execPath, ['scripts/improvement/browser-worker.mjs'], { cwd: root, stdio: 'inherit' });
  browserWorker.once('close', () => { browserWorker = undefined; });
}
runBrowserCycle();
setInterval(runBrowserCycle, 15 * 60000);
