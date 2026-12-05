import { useEffect, useRef, useState } from 'react';
import agents from './agents.json';

export interface AgentEvent {
  stage: string; message: string; at: string; agent?: string;
  trigger?: { agent?: string; stage: string; at?: string }; next?: string;
}
export interface AgentRun {
  id: string; title: string; status: string; kind?: string; parentRunId?: string; events: AgentEvent[]; patch?: string; base?: string; url?: string;
}
export const eventOwner = (e?: AgentEvent) => agents.find(a => a.id === e?.agent || (!e?.agent && a.stages.includes(e?.stage || '')));
export const inFlight = (status: string) => ['running', 'publishing', 'awaiting merge'].includes(status);
const positions: Record<string, [number, number]> = { scout: [.16,56], quinn: [.5,56], ada: [.84,56], ren: [.5,185], robin: [.84,185] };
const roles: Record<string,string> = { scout: 'Monitor', quinn: 'QA', ada: 'Development', ren: 'Review', robin: 'Release' };
const workflow = [['scout','quinn'],['quinn','ada'],['ada','quinn'],['quinn','ren'],['ren','ada'],['ren','robin']];

export function AgentMap({ run, selected, select, live, activeRuns }: { run: AgentRun; activeRuns: AgentRun[]; selected: string; select: (id: string) => void; live: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const edges = new Map(workflow.map(([from,to]) => [from + '/' + to, { from,to,count: 0 }]));
  for (const event of run.events) {
    const from = event.trigger?.agent, to = eventOwner(event)?.id;
    if (!from || !to || from === to || !positions[from] || !positions[to]) continue;
    const key = from + '/' + to;
    const edge = edges.get(key) ?? { from,to,count:0 };
    edge.count++;
    edges.set(key,edge);
  }
  const last = run.events.at(-1);
  const current = inFlight(run.status) ? eventOwner(last)?.id : undefined;
  const box = Math.min(146, Math.floor(width * .287));
  function route(from: string, to: string) {
    const [fx,fy] = positions[from], [tx,ty] = positions[to];
    const x = fx * width, end = tx * width;
    if (fy === ty) {
      const sign = Math.sign(end-x), offset = sign < 0 ? 11 : -9;
      return `M ${x+sign*box/2} ${fy+offset} L ${end-sign*(box/2+3)} ${ty+offset}`;
    }
    return `M ${x} ${fy+Math.sign(ty-fy)*35} C ${x} ${(fy+ty)/2}, ${end} ${(fy+ty)/2}, ${end} ${ty-Math.sign(ty-fy)*38}`;
  }
  return <div className="map-board" ref={ref}>
    <svg width="100%" height="242" aria-hidden="true"><defs>{['possible','used'].map(k=>
      <marker key={k} id={'arrow-'+k} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 0 L 9 5 L 0 10 z" fill={k==='used'?'#2f6b4d':'#afb5a8'}/></marker>)}</defs>
      {[...edges.values()].sort((a,b)=>a.count-b.count).map(e=><path key={e.from+e.to} d={route(e.from,e.to)} className={e.count ? 'edge used' : 'edge possible'} markerEnd={'url(#arrow-'+(e.count?'used':'possible')+')'}/>)}</svg>
    {agents.map(a=>{
      const lastOwned = run.events.filter(e=>eventOwner(e)?.id === a.id).at(-1);
      const active = activeRuns.find(r => eventOwner(r.events.at(-1))?.id === a.id);
      const isCurrent = current===a.id || !!active;
      const status = isCurrent ? (!live ? 'Last known' : (active?.status ?? run.status) === 'awaiting merge' ? 'Waiting for merge' : (active?.events.at(-1)?.stage ?? lastOwned?.stage)) : lastOwned ? 'Participated' : 'No handoff';
      return <button key={a.id} title={active?.events.at(-1)?.message ?? lastOwned?.message ?? a.responsibility} className={'agent-node'+(isCurrent && live?' current':'')} aria-pressed={selected===a.id}
        aria-label={a.name+' · '+roles[a.id]+' · '+status} onClick={()=>select(a.id)}
        style={{left:(positions[a.id][0]*100)+'%',top:positions[a.id][1],width:box}}>
        <small>{roles[a.id]}</small><strong>{a.name}</strong><span>{status}</span></button>;
    })}
  </div>;
}
