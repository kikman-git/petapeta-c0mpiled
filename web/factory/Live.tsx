import { useEffect, useState } from 'react';

import coverRun from '../../docs/factory-runs/run-2026-12-05T07-23-21-125Z.json';
import archivedPatch from '../../docs/factory-runs/2026-12-05T07-23-21-125Z.patch?url';

interface Run {
  id: string;
  title: string;
  status: string;
  events: { stage: string; message: string; at: string }[];
  patch?: string;
  archived?: boolean;
}
interface Snapshot {
  sessions: Run[];
  tester?: { checked: number; topics: { topic: string; count: number; proposal?: string }[] };
  monitor?: { status: string; checked?: string; revision?: string };
  production: { status: string; checked?: string; url?: string; jobs: { name: string; status: string }[] };
}

const time = (stamp: string) =>
  new Date(stamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

const roles: Record<string, [string, string]> = {
  Signal: ['Tester or monitor', 'Report the cover defect'],
  Reproduce: ['QA', 'Prove the old cover fails'],
  Triage: ['Triage agent', 'Trace the drawing code'],
  Implement: ['Coding agent', 'Repair the web and PDF covers'],
  Verify: ['QA', 'Run the regression, suite and build'],
  Review: ['Review agent', 'Inspect the tested patch'],
  Rework: ['Coding agent', 'Revise the patch from feedback'],
  Result: ['Outcome', 'Read the verdict'],
};

function RunPath({ run }: { run: Run }) {
  const [chosen, choose] = useState<number | null>(null);
  const current = chosen ?? run.events.length - 1;
  const event = run.events[current];
  if (!event) return <p className="idle">Waiting for the first event…</p>;
  return (
    <div className="runpath">
      <ol aria-label="Agent handoffs in time order">
        {run.events.map((item, index) => (
          <li key={item.at + item.stage + index}>
            <button aria-current={index === current ? 'step' : undefined} onClick={() => choose(index)}>
              <small>{index + 1} · {roles[item.stage]?.[0] ?? item.stage}</small>
              <strong>{item.stage === 'Result' ? run.status : (roles[item.stage]?.[1] ?? item.stage)}</strong>
            </button>
          </li>
        ))}
      </ol>
      <section aria-live="polite" className="handoff">
        <small>Step {current + 1} of {run.events.length} · {time(event.at)}</small>
        <h3>{event.stage === 'Result' && run.status === 'verified' ? 'Reviewer approved the local patch' : roles[event.stage]?.[1] ?? event.stage}</h3>
        {event.message.length > 420 ? (
          <details><summary>Read the agent’s full report</summary><p>{event.message}</p></details>
        ) : <p>{event.message}</p>}
        {current < run.events.length - 1 && <button onClick={() => choose(current + 1)}>Next handoff →</button>}
        {chosen !== null && run.status === 'running' && <button onClick={() => choose(null)}>Follow live</button>}
      </section>
    </div>
  );
}

export function Live() {
  const [data, setData] = useState<Snapshot>();
  const [connected, setConnected] = useState(false);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    const stream = new EventSource('/api/factory/events');
    stream.onmessage = (event) => {
      setConnected(true);
      setData(JSON.parse(event.data));
      setStarting(false);
    };
    stream.onerror = () => setConnected(false);
    return () => stream.close();
  }, []);
  const latest = data?.sessions.at(-1);
  const run: Run = data?.sessions.find((item) => item.id === selected) ?? latest ?? { ...coverRun, archived: true };
  const busy = latest?.status === 'running';
  async function start() {
    setStarting(true);
    setError('');
    setSelected('');
    try {
      const response = await fetch('/api/factory/repair', { method: 'POST' });
      if (!response.ok && response.status !== 409)
        throw Error('Could not start the repair (' + response.status + ')');
    } catch (err) {
      setError(String(err));
      setStarting(false);
    }
  }
  return (
    <section className="operations" aria-label="Live operations">
      <div className="ophead">
        <div>
          <p className="meta">PetaPeta engineering</p>
          <h1>Factory control room</h1>
        </div>
        <span className={'connection ' + (connected ? 'connected' : '')}>
          {connected ? 'Stream connected' : 'Stream offline'}
        </span>
      </div>
      <div className="opgrid">
        <section className="eventpanel">
          <div className="ehead">
            <h2>Follow a repair</h2>
            {data && data.sessions.length > 1 && (
              <select
                aria-label="Run history"
                value={run?.id || ''}
                onChange={(e) => setSelected(e.target.value)}
              >
                {[...data.sessions].reverse().map((item) => (
                  <option key={item.id} value={item.id}>
                    {time(item.events[0].at)} · {item.status}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="runhead">
            <strong>{run.title}</strong>
            <span>{run.status === 'running' ? 'Live run' : 'Saved run'} · {run.status}</span>
          </div>
          <RunPath key={run.id} run={run} />
          {run.patch && (
            <a className="patch" href={!connected && run.id === coverRun.id ? archivedPatch : '/api/factory/patch/' + run.patch}>
              Inspect this run’s code changes ↗
            </a>
          )}
        </section>
        <aside className="controls">
          {data?.tester && (
            <section>
              <h2>Tester conversations</h2>
              <small>Last checked {new Date(data.tester.checked).toLocaleString()} · seven-day window</small>
              {data.tester.topics.length === 0 && <p>No matching feedback in this window.</p>}
              {data.tester.topics.map(item => <details key={item.topic}>
                <summary>{item.topic.replaceAll('-', ' ')} · {item.count} flagged replies</summary>
                <p>{item.proposal || 'Waiting for Opus triage.'}</p>
              </details>)}
              <hr />
            </section>
          )}
          <h2>Local QA monitor</h2>
          <p>{data?.monitor?.status || 'Waiting for a check'}</p>
          {data?.monitor?.checked && (
            <small>
              Checked {time(data.monitor.checked)} · {data.monitor.revision}
            </small>
          )}
          <h2>Production workflow</h2>
          <p>{data?.production.status || 'Waiting for source'}</p>
          {data?.production.checked && <small>Checked {time(data.production.checked)}</small>}
          {data?.production.jobs.map((job) => (
            <p key={job.name}>
              {job.name} · {job.status}
            </p>
          ))}
          {data?.production.url && <a href={data.production.url}>Open workflow run ↗</a>}
          <hr />
          <h2>Re-run the cover incident</h2>
          <p>Starts real coding agents on the original faulty revision in an isolated checkout.</p>
          <button className="next" disabled={!connected || busy || starting} onClick={start}>
            {busy ? 'Repair in progress' : starting ? 'Starting…' : 'Start agent repair'}
          </button>
          {error && <p role="alert">{error}</p>}
        </aside>
      </div>
    </section>
  );
}
