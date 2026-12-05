import { useEffect, useState } from 'react';
import roster from './agents.json';
import coverRun from '../../docs/factory-runs/run-2026-12-05T07-23-21-125Z.json';
import archivedPatch from '../../docs/factory-runs/2026-12-05T07-23-21-125Z.patch?url';

interface Event { stage: string; message: string; at: string; agent?: string; trigger?: { agent?: string; stage: string } }
interface Run { id: string; title: string; status: string; events: Event[]; patch?: string; base?: string; url?: string }
interface Remote { track?: string; id: string; title: string; status: string; at: string; url: string }
interface Snapshot { sessions: Run[]; githubRuns: Remote[]; historyWarning?: string; tester?: { checked: number; topics: { topic: string; count: number; proposal?: string }[] } }
const stamp = (s: string) => new Date(s).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const owner = (e?: Event) => roster.find(a => a.id === e?.agent || (!e?.agent && a.stages.includes(e?.stage || '')));
const needsAttention = (s: string) => ['failed', 'failure', 'decision', 'release failed', 'interrupted', 'changes requested', 'action_required'].includes(s);
const working = (s: string) => ['running', 'in_progress', 'queued', 'publishing', 'awaiting merge'].includes(s);
function Workspace({ id, agent }: { id: string; agent: string }) {
  const [files, setFiles] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const base = '/api/factory/agents/' + agent + '/' + id;
  useEffect(() => {
    let current = true;
    setFiles([]); setError(false);
    const refresh = () => fetch(base).then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then((items: string[]) => { if (current) { setFiles(items); setError(false); } }).catch(() => { if (current) setError(true); });
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => { current = false; clearInterval(timer); };
  }, [base]);
  return <div className="filelinks">{files.map(file => <a key={file} href={base + '/' + file} target="_blank" rel="noreferrer">{file}</a>)}
    {!files.length && <small>{error ? 'Workspace unavailable' : 'No workspace artifacts recorded for this run'}</small>}</div>;
}
export function Live() {
  const [state, setState] = useState<Snapshot>();
  const [live, setLive] = useState(false);
  const [selected, setSelected] = useState(() => new URLSearchParams(location.search).get('run') || '');
  const [agent, selectAgent] = useState(() => new URLSearchParams(location.search).get('agent') || '');
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    const stream = new EventSource('/api/factory/events');
    stream.onmessage = e => { setState(JSON.parse(e.data)); setLive(true); };
    stream.onerror = () => setLive(false);
    return () => stream.close();
  }, []);
  useEffect(() => {
    const url = new URL(location.href);
    if (selected) url.searchParams.set('run', selected); else url.searchParams.delete('run');
    if (agent) url.searchParams.set('agent', agent); else url.searchParams.delete('agent');
    history.replaceState(null, '', url);
  }, [selected, agent]);
  const sessions: Run[] = state?.sessions.length ? state.sessions : [coverRun];
  const sorted = sessions.slice().reverse();
  const remotes = state?.githubRuns ?? [];
  const all = [...sorted.map(r => ({ ...r, at: r.events[0]?.at ?? '' })), ...remotes].sort((a,b) => b.at.localeCompare(a.at));
  const [recent] = all;
  const run = sorted.find(r => r.id === selected) ?? sorted.find(r => working(r.status)) ?? sorted[0];
  const activeAgent = roster.find(a => a.id === agent);
  const assignments = sorted.filter(r => r.events.some(e => owner(e)?.id === agent));
  const latest = new Set<string>();
  const attention = all.filter(item => {
    const key = ('track' in item && item.track) || item.title;
    if (latest.has(key)) return false;
    latest.add(key);
    return needsAttention(item.status);
  });
  const active = all.filter(item => working(item.status));
  function go(item: { id: string; url?: string }) {
    if (item.id.startsWith('gh-') && item.url) window.open(item.url, '_blank', 'noopener');
    else { setSelected(item.id); selectAgent(''); }
  }
  async function start() {
    const response = await fetch('/api/factory/repair', { method: 'POST' }).catch(() => undefined);
    setMessage(response?.ok ? 'Cover repair started.' : 'Could not start the cover repair.');
    if (response?.ok) setSelected('');
  }
  return <section className="operations ops-console">
    <div className="ophead"><div><h1>Factory operations</h1><small>{recent && 'Last activity ' + stamp(recent.at)}</small></div>
      <span className={'connection ' + (live ? 'connected' : '')}>{live ? 'Live' : 'Offline · saved example'}</span></div>
    <div className="ops-overview">
      <section><h2>Needs attention <em>{attention.length}</em></h2>{!attention.length && <p>{live ? 'No open decisions or failed checks.' : 'Connect to see open decisions.'}</p>}
        {attention.map(item => <button key={item.id} onClick={() => go(item)}><b>{item.title}</b><small>{item.status} ↗</small></button>)}</section>
      <section><h2>Running now <em>{active.length}</em></h2>{!active.length && <p>{live ? 'No active runs.' : 'Live activity unavailable.'}</p>}
        {active.map(item => <button key={item.id} onClick={() => go(item)}><b>{item.title}</b><small>{'events' in item ? owner(item.events.at(-1))?.name : 'GitHub'} · {item.status}</small></button>)}</section>
    </div>
    {sorted.filter(r => r.status === 'deployed').slice(0,1).map(r => <section className="last-release" key={r.id}><div><small>Latest verified production change</small><strong>{r.title}</strong><p>{r.events[0].message}</p></div><button onClick={() => go(r)}>Why this changed →</button></section>)}
    <h2>Agent workspaces</h2><div className="agent-strip">{roster.map(a => {
      const task = sorted.find(r => r.status === 'running' && owner(r.events.at(-1))?.id === a.id);
      return <button key={a.id} aria-pressed={agent === a.id} onClick={() => selectAgent(agent === a.id ? '' : a.id)}>
        <strong>{a.name}</strong><small>{a.stages.join(' / ')}</small><span>{task ? task.title : live ? 'Idle' : 'Offline'}</span></button>;
    })}</div>
    {activeAgent && <section className="agent-work"><h3>{activeAgent.name}</h3><p>{activeAgent.responsibility}</p>
      <select aria-label="Agent assignment" value={assignments.some(r => r.id === selected) ? selected : assignments[0]?.id ?? ''} onChange={e => setSelected(e.target.value)}>
        {assignments.map(r => <option key={r.id} value={r.id}>{stamp(r.events[0].at)} · {r.title}</option>)}</select>
      {assignments.length ? <Workspace agent={agent} id={assignments.find(r => r.id === selected)?.id ?? assignments[0].id}/> : <p>No recorded assignments.</p>}</section>}
    <div className="ops-columns"><section className="ledger"><h2>Run history</h2>
      <input type="search" aria-label="Filter runs" placeholder="Filter by run or status" value={query} onChange={e => setQuery(e.target.value)}/>
      {state?.historyWarning && <small>GitHub sync · {state.historyWarning}</small>}
      <div className="run-list">{all.filter(item => (item.title + ' ' + item.status).toLowerCase().includes(query.toLowerCase())).map(item =>
        <button key={item.id} aria-pressed={item.id === run.id} onClick={() => go(item)}>
          <strong>{item.title}{item.id.startsWith('gh-') ? ' ↗' : ''}</strong><small>{stamp(item.at)} · {item.status}</small></button>)}</div></section>
      <section className="run-detail"><h2>{run.title}</h2><small>{run.status} · {stamp(run.events[0].at)}{run.base && ' · ' + run.base.slice(0,8)}</small>
        <ol className="trace-list">{run.events.map((event,i) => <li key={i}><small>{stamp(event.at)} · {owner(event)?.name ?? 'Factory'}</small><strong>{event.stage}</strong>
          {event.trigger && <small>From {roster.find(a => a.id === event.trigger?.agent)?.name ?? 'Factory'} · {event.trigger.stage}</small>}
          <p>{event.message}</p></li>)}</ol>
        {run.patch && <a href={!live && run.id === coverRun.id ? archivedPatch : '/api/factory/patch/' + run.patch}>Inspect the tested diff ↗</a>}
        {run.url && <a href={run.url}>View source ↗</a>}</section></div>
    {state?.tester && <details className="agent-work"><summary>Tester feedback · {new Date(state.tester.checked).toLocaleString()}</summary>
      {state.tester.topics.map(t => <p key={t.topic}><b>{t.topic} · {t.count}</b> {t.proposal}</p>)}</details>}
    <button className="next" onClick={start} disabled={!live}>Replay the cover repair</button> {message}
  </section>;
}
