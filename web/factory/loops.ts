import type { AgentRun } from './AgentMap';

export function loopHistory(runs: AgentRun[]) {
  const ids = new Set(runs.map(r => r.id));
  const groups = new Map<string, AgentRun[]>();
  for (const run of runs) {
    const linked = run.parentRunId || (run.kind === 'release-record' && run.url?.startsWith('/factory/')
      ? new URL(run.url, 'http://localhost').searchParams.get('run') : undefined);
    const key = linked && ids.has(linked) ? linked : run.id;
    const group = groups.get(key) ?? [];
    group.push(run);
    groups.set(key, group);
  }
  return [...groups].flatMap(([id, parts]) => {
    const root = parts.find(r => r.id === id)!;
    const isLoop = parts.length > 1 || root.kind === 'release-record' || !!root.patch ||
      root.events.some(e => ['Implement','Rework','Review','Publish','Deploy'].includes(e.stage) || e.message.startsWith('FACTORY_UI_REGRESSION '));
    if (!isLoop) return [];
    const events = parts.flatMap(r => r.events.map(e => ({...e, runId:r.id}))).sort((a,b)=>a.at.localeCompare(b.at));
    const released = parts.find(r=>r.status === 'deployed');
    const failed = parts.find(r=>['failed','interrupted','decision','release failed'].includes(r.status));
    return [{...root, status: released?.status ?? failed?.status ?? root.status, parts, events}];
  }).sort((a,b)=>b.events.at(-1)!.at.localeCompare(a.events.at(-1)!.at));
}
