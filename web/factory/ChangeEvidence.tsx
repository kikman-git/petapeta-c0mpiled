import { useEffect, useState } from 'react';
import type { AgentRun } from './AgentMap';
import coverBefore from '../../docs/cover-lettering/before.png';
import coverAfter from '../../docs/cover-lettering/after.png';
import coverRun from '../../docs/factory-runs/run-2026-12-05T07-23-21-125Z.json';

export function ChangeEvidence({run}: {run: AgentRun}) {
  const [files, setFiles] = useState<string[]>([]);
  const [screens, setScreens] = useState<string[]>([]);
  const cover = run.id === coverRun.id;
  const base = '/api/factory/agents/quinn/' + run.id;
  const patch = run.patch && '/api/factory/patch/' + run.patch;
  useEffect(() => {
    if (!patch) return;
    let current = true;
    fetch(patch).then(r => r.ok ? r.text() : '').then(diff => {
      if (current) setFiles([...diff.matchAll(/^diff --git a\/.+? b\/(.+)$/gm)].map(m => m[1]));
    }).catch(() => {});
    return () => { current = false; };
  }, [patch]);
  useEffect(() => {
    if (run.kind !== 'browser') return;
    let current = true;
    async function refresh() {
      try {
        const response = await fetch(base);
        if (!response.ok) return;
        const names: string[] = await response.json();
        if (current) setScreens(names.filter(name => ['before.png','after.png'].includes(name)).sort().reverse());
      } catch {}
    }
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => {current = false; clearInterval(timer);};
  }, [base,run.kind]);
  const summary = cover ? 'Removed the haze behind cover lettering in the reader and PDF export.' :
    run.kind === 'release-record' ? run.title :
    run.kind === 'browser' && patch && run.events.some(e => e.message.startsWith('FACTORY_UI_REGRESSION shelf-wordmark')) ? 'Kept the bookshelf brand name on one line alongside the credit balance and account controls.' :
    run.kind === 'browser' && patch ? 'Restored the visible credit balance on the signed-in screen that failed QA.' : undefined;
  if (!summary && !patch && run.kind !== 'browser') return null;
  return <section id="change-evidence" className="change-evidence"><h3>What changed</h3>
    <p>{summary || (patch ? 'A repair patch was recorded.' : 'No completed repair recorded for this run.')}</p>
    {files.length > 0 && <ul>{files.map(file => <li key={file}><code>{file}</code></li>)}</ul>}
    {patch && <a href={patch}>Read the patch ↗</a>}
    {(cover || screens.length > 0) && <><h4>{cover ? 'Recorded cover comparison' : 'QA screenshots'}</h4>
      <div className="screen-pair">{(cover ? ['before.png','after.png'] : screens).map(file => {
        const before = file === 'before.png';
        const src = cover ? (before ? coverBefore : coverAfter) : base + '/' + file;
        return <figure key={file}><a href={src} target="_blank" rel="noreferrer"><img src={src} alt={before ? 'Before the repair' : 'After the repair'}/></a><figcaption>{before ? 'Before' : 'After'} · open full size</figcaption></figure>;
      })}</div></>}
    {run.kind === 'browser' && !screens.length && <small>No screenshot recorded for this run.</small>}
  </section>;
}
