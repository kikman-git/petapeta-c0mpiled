import { readdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import agents from './agents.json' with { type: 'json' };

export async function localHistory(store, archive) {
  const runs = new Map();
  for (const dir of [archive, store]) {
    for (const name of await readdir(dir)) {
      if (!/^run-[\w-]+\.json$/.test(name)) continue;
      const run = JSON.parse(await readFile(join(dir, name), 'utf8'));
      run.archived = dir === archive;
      runs.set(run.id, run);
    }
  }
  return [...runs.values()];
}

export const evidenceFiles = ['before.png', 'after.png', 'assignment.json', 'events.jsonl', 'trace.jsonl', 'candidate.patch', 'tested.patch', 'review.txt', 'implementation.txt', 'assessment.txt', 'observation.txt', 'qa.json'];
export async function agentEvidence(store, run, agent) {
  const dir = join(store, 'agents', agent, run);
  try { return (await readdir(dir)).filter(name => evidenceFiles.includes(name)); }
  catch (err) { if (err.code === 'ENOENT') return []; throw err; }
}
export async function remoteHistory(store, repo, token) {
  const recent = new Map();
  const cache = join(store, 'github-history.json');
  try { for (const r of JSON.parse(await readFile(cache, 'utf8'))) recent.set(r.id, r); }
  catch (err) { if (err.code !== 'ENOENT') throw err; }
  const fetchPage = async page => {
    const path = 'https://github.com/' + repo;
    const options = { headers: token ? { Authorization: 'Bearer ' + token } : {}, signal: AbortSignal.timeout(10000) };
    const api = await fetch('https://api.github.com/repos/' + repo + '/actions/runs?per_page=100&page=' + page, options);
    if (api.ok) return (await api.json()).workflow_runs.map(r => ({
      id: 'gh-' + r.id, track: r.name + '/' + r.head_branch, title: r.name + ' · ' + r.display_title, status: r.conclusion || r.status, url: r.html_url, at: r.created_at, sha: r.head_sha?.slice(0, 8),
    }));
    const web = await fetch(path + '/actions?page=' + page, { signal: AbortSignal.timeout(10000) });
    if (!web.ok) throw Error('GitHub history unavailable (' + web.status + ')');
    const html = await web.text();
    const data = JSON.parse(html.match(/data-target="react-app.embeddedData">([^<]+)<\/script>/)?.[1] || '{}').payload;
    const route = data?.allWorkflowRunsRoute ?? data?.workflowRunsRoute;
    const rows = route?.workflowRuns ?? route?.runs;
    if (route && (page > route.totalPages || route.totalCount === 0)) return [];
    if (!Array.isArray(rows)) throw Error('GitHub history unavailable');
    return rows.map(r => ({ id: 'gh-' + r.id, track: r.workflowName + '/' + r.branch?.name, title: r.workflowName + ' · ' + r.title, url: r.runUrl, status: (r.state.conclusion || r.state.status).replace(/^WORKFLOW_RUN_(STATUS|CONCLUSION)_/, '').toLowerCase(), at: r.createdAt.timestamp, sha: r.description?.linkText }));
  };
  const outstanding = new Set([...recent.values()].filter(r => ['queued', 'in_progress', 'pending', 'waiting', 'requested'].includes(r.status)).map(r => r.id));
  for (let page = 1; ; page++) {
    const rows = await fetchPage(page);
    if (!rows.length) break;
    const familiar = rows.every(r => recent.get(r.id)?.status === r.status);
    for (const r of rows) {
      recent.set(r.id, r);
      outstanding.delete(r.id);
    }
    if (familiar && !outstanding.size) break;
  }
  for (const id of outstanding) recent.get(id).status = 'unavailable';
  const rows = [...recent.values()];
  await writeFile(cache + '.tmp', JSON.stringify(rows));
  await rename(cache + '.tmp', cache);
  return rows;
}

export function decorate(run) {
  for (const [i, event] of run.events.entries()) {
    const previous = run.events[i - 1];
    event.agent ??= agents.find(a => a.stages.includes(event.stage))?.id ?? previous?.agent;
    if (previous && !event.trigger) event.trigger = { agent: previous.agent, stage: previous.stage, at: previous.at };
  }
  return run;
}
