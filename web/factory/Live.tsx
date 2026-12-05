import { useEffect, useState } from 'react';
import { AgentMap, eventOwner as owner, inFlight, type AgentRun as Run } from './AgentMap';
import roster from './agents.json';
import coverRun from '../../docs/factory-runs/run-2026-12-05T07-23-21-125Z.json';
import { loopHistory } from './loops';
import { ChangeEvidence } from './ChangeEvidence';

interface Remote { track?: string; id: string; title: string; status: string; at: string; url: string }
interface Snapshot { sessions: Run[]; githubRuns: Remote[]; githubChecked?: string; historyWarning?: string; tester?: { checked: number; topics: { topic: string; count: number; proposal?: string }[] } }
const stamp = (s: string) => new Date(s).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const needsAttention = (s: string) => ['failed', 'failure', 'decision', 'release failed', 'interrupted', 'changes requested', 'action_required'].includes(s);
const working = (s: string) => ['running', 'in_progress', 'queued', 'publishing', 'awaiting merge'].includes(s);
type HistoryItem = { id: string; title: string; kind?: string; status: string; events?: Run['events'] };
function category(item: HistoryItem): string {
  if (item.id.startsWith('gh-')) return 'GitHub workflow';
  if (item.kind === 'release-record' || item.status === 'deployed') return 'Production release';
  if (item.kind === 'tester') return 'Tester feedback';
  if (item.kind === 'family-qa') return 'Storyteller behavior';
  if (item.kind === 'cover-check' || item.kind === 'cover-repair' || item.id === coverRun.id) return 'Cover artwork';
  if (item.kind === 'browser') {
    if (item.events?.some(e => e.message.startsWith('FACTORY_UI_REGRESSION shelf-wordmark')) || item.title.includes('wordmark')) return 'UI layout';
    return 'Credits UI';
  }
  return 'Factory maintenance';
}
function outcome(run: {status: string; events?: Run['events']}) {
  if (run.status === 'verified') return 'Repair verified';
  if (['passed', 'success'].includes(run.status)) return 'Pass';
  if (run.status === 'deployed') return 'Deployed';
  if (run.status === 'decision' || run.status === 'action_required') return 'Decision needed';
  if (run.status === 'failed' && run.events?.some(e => e.stage === 'Reproduce' && e.message.startsWith('FACTORY_UI_REGRESSION '))) return 'Bug reproduced';
  if (needsAttention(run.status) || ['timed_out', 'cancelled'].includes(run.status)) return 'Warning';
  return run.status.replaceAll('_', ' ');
}
function Badge({run}: {run: HistoryItem}) {
  const label = outcome(run);
  return <span className="run-labels"><span className="run-category">{category(run)}</span><span className="outcome" data-label={label}>{label}</span></span>;
}
function Workspace({ id, agent }: { id: string; agent: string }) {
  const [files, setFiles] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const [trace, setTrace] = useState<{ at?: string; started?: number; command: string; action?: string; phase?: string; durationMs?: number; exit?: number }[]>([]);
  const base = '/api/factory/agents/' + agent + '/' + id;
  useEffect(() => {
    let current = true;
    setFiles([]); setTrace([]); setError(false);
    const refresh = () => fetch(base).then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(async (items: string[]) => {
        if (!current) return;
        setFiles(items); setError(false);
        if (!items.includes('trace.jsonl')) return;
        const response = await fetch(base + '/trace.jsonl');
        if (!response.ok) throw Error();
        const rows = (await response.text()).trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
        if (current) setTrace(rows);
      }).catch(() => { if (current) setError(true); });
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => { current = false; clearInterval(timer); };
  }, [base]);
  return <><div className="filelinks">{files.map(file => <a key={file} href={base + '/' + file} target="_blank" rel="noreferrer">{file}</a>)}
    {!files.length && <small>{error ? 'Workspace unavailable' : 'No workspace artifacts recorded for this run'}</small>}</div>
    {trace.length > 0 && <details className="command-log" open><summary>Command trace ({trace.length})</summary><ol>{trace.map((row,i) =>
      <li key={i}><time>{new Date(row.at ?? row.started ?? 0).toLocaleTimeString()}</time><code>{row.command} {row.action}</code>
        <small>{row.phase === 'started' ? 'Started' : row.exit != null ? 'Exit ' + row.exit : 'Finished'}{row.durationMs != null && ' · ' + (row.durationMs/1000).toFixed(1) + 's'}</small></li>)}</ol></details>}</>;
}
export function Live() {
  const [state, setState] = useState<Snapshot>();
  const [live, setLive] = useState(false);
  const [selected, setSelected] = useState(() => new URLSearchParams(location.search).get('run') || '');
  const [agent, selectAgent] = useState(() => new URLSearchParams(location.search).get('agent') || '');
  const [selectedCategory, setCategory] = useState('');
  const [priorityOnly, setPriorityOnly] = useState(false);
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
  const loops = loopHistory(sorted);
  const loopIds = new Set(loops.flatMap(loop => loop.parts.map(r => r.id)));
  const monitoring = sorted.filter(r => !loopIds.has(r.id));
  const selectedLoop = loops.find(loop => loop.parts.some(r => r.id === selected)) ?? (!selected ? loops.find(r => working(r.status)) ?? loops[0] : undefined);
  const run = selectedLoop ?? sorted.find(r => r.id === selected) ?? sorted[0];
  const parts = selectedLoop?.parts ?? [run];
  const activeAgent = roster.find(a => a.id === agent);
  const agentEvents = run.events.filter(e => owner(e)?.id === agent);
  const agentLast = agentEvents.at(-1);
  const agentIndex = agentLast ? run.events.lastIndexOf(agentLast) : -1;
  const handedTo = agentIndex >= 0 ? run.events.slice(agentIndex+1).find(e => e.trigger?.agent === agent && owner(e)?.id !== agent) : undefined;
  const agentTasks = sorted.filter(r => inFlight(r.status) && owner(r.events.at(-1))?.id === agent);
  const latestLocal = new Map<string, string>();
  for (const item of sorted) {
    if (!latestLocal.has(item.title)) latestLocal.set(item.title, item.id);
  }
  const latest = new Set<string>();
  const attention = all.filter(item => {
    const key = ('track' in item && item.track) || item.title;
    if (latest.has(key)) return false;
    latest.add(key);
    return needsAttention(item.status);
  });
  const active = live ? sorted.filter(item => ['running', 'publishing'].includes(item.status)) : [];
  const checks = live && state?.githubChecked && !state.historyWarning ? remotes.filter(item => working(item.status)) : [];
  function matchesQuery(item: HistoryItem) {
    const label = outcome(item);
    return (!selectedCategory || category(item) === selectedCategory) && (!priorityOnly || ['Warning', 'Bug reproduced', 'Decision needed'].includes(label)) &&
      (item.title + ' ' + item.status + ' ' + label + ' ' + category(item)).toLowerCase().includes(query.toLowerCase());
  }
  function go(item: { id: string; url?: string }) {
    if (item.id.startsWith('gh-') && item.url) window.open(item.url, '_blank', 'noopener');
    else { setSelected(item.id); selectAgent(''); requestAnimationFrame(() => document.getElementById('loop-detail')?.scrollIntoView({block:'start'})); }
  }
  async function start() {
    const response = await fetch('/api/factory/repair', { method: 'POST' }).catch(() => undefined);
    setMessage(response?.ok ? 'Cover repair started.' : 'Could not start the cover repair.');
    if (response?.ok) setSelected('');
  }
  const tabs = [{id:'', name:'Overview'}, ...roster.filter(a => a.id === agent || run.events.some(e => owner(e)?.id === a.id))];
  const tabId = (id: string) => 'loop-tab-' + (id || 'overview');
  const workspace = activeAgent && <section className="agent-work" aria-label={activeAgent.name+' workspace'}><div className="map-head"><div><h3>{activeAgent.name}</h3><p>{activeAgent.responsibility}</p></div>
      <button onClick={()=>selectAgent('')} aria-label="Close agent workspace">Close</button></div>
      {(run.kind === 'browser' || run.patch || run.kind === 'release-record') && <a href="#change-evidence" onClick={()=>{setSelected(run.id); selectAgent('');}}>View changes and evidence ↓</a>}
      <h4>Current activity</h4>{!live ? <p>Connection offline. Showing the last received events.</p> : !agentTasks.length ? <p>Idle · no active assignment recorded.</p> : agentTasks.map(r=><p key={r.id}><b>{r.title}</b> · {r.status}<br/>{r.events.at(-1)?.message} {r.id !== run.id && <button onClick={()=>setSelected(r.id)}>Inspect active assignment</button>}</p>)}
      {agentLast ? <>
        <ol className="agent-timeline">{agentEvents.map((e,i)=><li key={i}><small>{new Date(e.at).toLocaleTimeString()} · {e.stage}</small>
          {e.trigger?.agent && e.trigger.agent!==agent && <strong>From {roster.find(a=>a.id===e.trigger?.agent)?.name}</strong>}<p>{e.message}</p></li>)}</ol>
        {handedTo && <p><b>Handed to {owner(handedTo)?.name}</b> · {handedTo.stage}</p>}
        {inFlight(run.status) && agentLast === run.events.at(-1) && <p><b>Planned next step</b><br/>{agentLast.next || 'This worker has not published a next step.'}</p>}
        {parts.filter(part => part.events.some(e => owner(e)?.id === agent)).map(part => <Workspace key={agent+'/'+part.id} agent={agent} id={part.id}/>)}
      </> : <p>No actions recorded for {activeAgent.name} in this run.</p>}</section>;
  return <section className="operations ops-console">
    <div className="ophead"><div><h1>Factory operations</h1><small>{recent && 'Last activity ' + stamp(recent.at)}</small></div>
      <span className={'connection ' + (live ? 'connected' : '')}>{live ? 'Live' : 'Offline · saved example'}</span></div>
    <div className="ops-overview">
      <section><h2>Needs attention <em>{attention.length}</em></h2>{!attention.length && <p>{live ? 'No open decisions or failed checks.' : 'Connect to see open decisions.'}</p>}
        {attention.map(item => <button key={item.id} onClick={() => go(item)}><b>{item.title}</b><small><Badge run={item}/> ↗</small></button>)}</section>
      <section><h2>Running now <em>{active.length}</em></h2>{!active.length && <p>{live ? 'No active local agents.' : 'Live activity unavailable.'}</p>}
        {active.map(item => <button key={item.id} onClick={() => go(item)}><b>{item.title}</b><small>{'events' in item ? owner(item.events.at(-1))?.name : 'GitHub'} · {item.status}</small></button>)}</section>
    </div>
    {sorted.filter(r => r.status === 'deployed').slice(0,1).map(r => <section className="last-release" key={r.id}><div><small>Latest verified production change</small><strong>{r.title}</strong><p>{r.events[0].message}</p></div><button onClick={() => go(r)}>Why this changed →</button></section>)}
    <section className="agent-network" aria-label="Agent handoff map">
      <div className="map-head"><div><h2>Agent handoffs</h2><p>{run.title} · {run.status}</p></div>
        <select aria-label="Run on agent map" value={selected ? selectedLoop?.id ?? selected : ''} onChange={e => {setSelected(e.target.value); selectAgent('');}}>
          <option value="">Follow active loop</option>{(selected && !selectedLoop ? [run,...loops] : loops).map(r=><option key={r.id} value={r.id}>{stamp(r.events[0].at)} · {r.title}</option>)}</select></div>
      <AgentMap run={run} activeRuns={sorted.filter(r=>inFlight(r.status))} selected={agent} live={live} select={id => selectAgent(agent===id?'':id)}/>
      <div className="map-key"><span>Recorded handoff</span><span>Possible handoff</span></div>
    </section>
    {!selected && workspace}
    <div className={selected ? "ops-columns" : "loop-index"}><section className="ledger"><h2>Loop history</h2>
      <input type="search" aria-label="Filter runs" placeholder="Filter by run or status" value={query} onChange={e => setQuery(e.target.value)}/>
      <label className="category-filter">Category <select aria-label="Category" value={selectedCategory} onChange={e => setCategory(e.target.value)}>
        <option value="">All categories</option>{[...new Set(all.map(category))].sort().map(name=><option key={name}>{name}</option>)}</select></label>
      <label className="priority-filter"><input type="checkbox" checked={priorityOnly} onChange={e => setPriorityOnly(e.target.checked)}/> Only bugs, warnings and decisions</label>
      {!loops.some(matchesQuery) && <p>No matching loops.</p>}
      <div className="run-list">{loops.filter(matchesQuery).map(item =>
        <button key={item.id} aria-pressed={!!selected && item.id === run.id} onClick={() => go(item)}>
          <Badge run={item}/><strong>{item.title}</strong><small>{stamp(item.events[0].at)}{needsAttention(item.status) && latestLocal.get(item.title) !== item.id && ' · newer run available'}</small><small>{[...new Set(item.events.map(e=>owner(e)?.name).filter(Boolean))].join(' · ')}</small></button>)}</div>
      <details className="monitor-history"><summary>Monitoring checks ({monitoring.length})</summary>
        <div className="run-list">{monitoring.filter(matchesQuery).map(item=><button key={item.id} onClick={()=>go(item)}><Badge run={item}/><strong>{item.title}</strong><small>{stamp(item.events[0].at)}</small></button>)}</div>
      </details>
      <details className="github-history" key={selectedCategory} open={selectedCategory === 'GitHub workflow' || undefined}><summary>GitHub checks · {live && state?.githubChecked && !state.historyWarning ? checks.length + ' pending · checked ' + new Date(state.githubChecked).toLocaleTimeString() : 'Current status unavailable'}</summary>
        {state?.historyWarning && <small>{state.historyWarning}</small>}
        <div className="run-list">{all.filter(item => 'url' in item && item.id.startsWith('gh-')).filter(matchesQuery).map(item =>
          <button key={item.id} onClick={() => go(item)}><Badge run={item}/><strong>{item.title} ↗</strong><small>{stamp(item.at)} · {item.status}</small></button>)}</div>
      </details></section>
      {selected && <section className="run-detail" id="loop-detail"><button onClick={() => {setSelected(''); selectAgent('');}}>Close details</button><Badge run={run}/><h2>{run.title}</h2><small>{run.status} · {stamp(run.events[0].at)}{run.base && ' · ' + run.base.slice(0,8)}</small>
        <div className="loop-tabs" role="tablist" aria-label="Loop activity">
          {tabs.map((tab,index) => <button key={tab.id} id={tabId(tab.id)} role="tab" aria-selected={agent === tab.id}
            aria-controls="loop-tab-panel" tabIndex={agent === tab.id ? 0 : -1} onClick={()=>selectAgent(tab.id)}
            onKeyDown={e=>{
              const next = {ArrowRight:(index+1)%tabs.length, ArrowLeft:(index+tabs.length-1)%tabs.length, Home:0, End:tabs.length-1}[e.key];
              if (next === undefined) return;
              e.preventDefault();
              selectAgent(tabs[next].id);
              document.getElementById(tabId(tabs[next].id))?.focus();
            }}>{tab.name}</button>)}
        </div>
        <div id="loop-tab-panel" role="tabpanel" aria-labelledby={tabId(agent)}>
        {activeAgent ? workspace : <><ChangeEvidence key={run.id} run={run}/>
        <h3>{selectedLoop ? 'Agent activity in this loop' : 'Check activity'}</h3>
        <ol className="trace-list">{run.events.map((event,i) => <li key={i}><small>{stamp(event.at)} · {owner(event)?.name ?? 'Factory'}</small><strong>{event.stage}</strong>
          {event.trigger && <small>From {roster.find(a => a.id === event.trigger?.agent)?.name ?? 'Factory'} · {event.trigger.stage}</small>}
          <p>{event.message}</p></li>)}</ol>
        {run.url && <a href={run.url}>View source ↗</a>}</>}</div></section>}</div>
    {state?.tester && <details className="agent-work"><summary>Tester feedback · {new Date(state.tester.checked).toLocaleString()}</summary>
      {state.tester.topics.map(t => <p key={t.topic}><b>{t.topic} · {t.count}</b> {t.proposal}</p>)}</details>}
    <button className="next" onClick={start} disabled={!live}>Start cover repair run</button> {message}
  </section>;
}
