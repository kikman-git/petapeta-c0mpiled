import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile, readdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const store = join(root, '.factory-runs');
await mkdir(store, { recursive: true });
const archive = join(root, 'docs/factory-runs');
const listeners = new Set();
const sessions = [];
for (const dir of [archive, store]) {
  for (const file of (await readdir(dir))
    .filter((f) => /^run-[\w-]+\.json$/.test(f))
    .sort()
    .slice(-12)) {
    const run = JSON.parse(await readFile(join(dir, file), 'utf8'));
    if (run.status === 'running') run.status = 'interrupted';
    run.archived = dir === archive;
    const duplicate = sessions.findIndex((prior) => prior.id === run.id);
    if (duplicate >= 0) sessions.splice(duplicate, 1);
    sessions.push(run);
  }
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
  const data = 'data: ' + JSON.stringify({ sessions, production, monitor, tester }) + '\n\n';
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
async function repair(base = 'f7e850c', detected = false) {
  if (active) return;
  active = true;
  const id = new Date().toISOString().replace(/[:.]/g, '-');
  const run = {
    id,
    status: 'running',
    events: [],
    title: detected ? 'QA detected a cover regression' : 'Repair the reported cover haze',
  };
  let work;
  sessions.push(run);
  if (sessions.length > 12) sessions.shift();
  async function record(stage, message) {
    run.events.push({ stage, message, at: new Date().toISOString() });
    const path = join(store, 'run-' + id + '.json');
    await writeFile(path + '.tmp', JSON.stringify(run));
    await rename(path + '.tmp', path);
    emit();
  }
  const agent = (dir, prompt, edit) => {
    const tools = edit ? 'Read,Grep,Glob,Edit,Write' : 'Read,Grep,Glob';
    return checked(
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
  };
  try {
    await record(
      'Signal',
      detected
        ? 'The local QA monitor detected the cover regression at ' + base.slice(0, 8)
        : 'Internal tester reported a haze behind the title and credit. Reproducing the pre-fix revision f7e850c.',
    );
    work = await mkdtemp(join(tmpdir(), 'petapeta-repair-'));
    await git(root, 'clone', '--quiet', '--local', '--no-hardlinks', root, work);
    await git(work, 'remote', 'remove', 'origin');
    await git(work, 'checkout', '--quiet', '--detach', base);
    const test = 'backend/functions/test/print.test.ts';
    const verifiedTest = await git(root, 'show', (detected ? base : '29570f8') + ':' + test);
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
    const diagnosis = await agent(
      work,
      'A tester reports hazy patches behind the front cover title and credit. A regression test in backend/functions/test/print.test.ts proves the cover artwork bytes change. Inspect web/src/BookView.tsx, web/src/app.css and backend/functions/src/print.ts. Explain the specific cause and minimal fix in at most 100 words.',
      false,
    );
    await record(
      'Implement',
      diagnosis + '\nA coding agent is preparing the repair in an isolated checkout.',
    );
    let feedback = '';
    for (let attempt = 1; attempt <= 2; attempt++) {
      await agent(
        work,
        'Fix this confirmed defect in the WEB and PDF front-cover renderers. Preserve typography, contrast and editing, wide spread behavior and the cover image itself. The original illustration should remain unmodified and the title and author should each use locally sampled, contrasting ink. Only edit existing files in web/src or backend/functions/src. Do not edit tests or configs. ' +
          diagnosis +
          '\n' +
          feedback,
        true,
      );
      const changed = (await git(work, 'diff', '--name-only')).split('\n');
      const allowed = /^(web\/src\/[\w/-]+\.(tsx?|css)|backend\/functions\/src\/[\w/-]+\.ts)$/;
      const files = changed.filter((f) => f !== test);
      if (
        !files.some((f) => f.startsWith('web/')) ||
        !files.some((f) => f.startsWith('backend/')) ||
        !files.every((f) => allowed.test(f)) ||
        (await readFile(join(work, test), 'utf8')) !== verifiedTest + '\n' ||
        (await git(work, 'ls-files', '--others', '--exclude-standard'))
      )
        throw Error('Patch or regression test outside expected scope');
      await record('Verify', 'Testing ' + files.join(', '));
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
      const diff = await git(work, 'diff', '--', ...files);
      await writeFile(join(store, id + '.patch'), diff + '\n');
      await record(
        'Review',
        'Regression passed on the patch. Full quality gate and production build passed. Independent agent reviewing the web and PDF changes.',
      );
      const review = await agent(
        work,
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
    if (result.code === 0 || (found && !active)) lastRevision = revision;
    if (found && !active) void repair(revision, true);
  } catch (e) {
    monitor = { status: e.message, checked: new Date().toISOString() };
  } finally {
    testing = false;
    emit();
  }
}
const server = await createServer({
  root: dirname(fileURLToPath(new URL('../index.html', import.meta.url))),
  server: { host: '127.0.0.1', port: 5190, strictPort: true },
  plugins: [
    {
      name: 'local-factory-monitor',
      configureServer(vite) {
        vite.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith('/api/factory/')) return next();
          if (!['127.0.0.1:5190', 'localhost:5190'].includes(req.headers.host)) {
            res.writeHead(403).end();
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
          if (req.method === 'GET' && patch && sessions.some((s) => s.patch === patch[1])) {
            const found = sessions.find((s) => s.patch === patch[1]);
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
