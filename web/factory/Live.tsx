import { useEffect, useState } from 'react';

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
  monitor?: { status: string; checked?: string; revision?: string };
  production: { status: string; checked?: string; url?: string; jobs: { name: string; status: string }[] };
}

const time = (stamp: string) =>
  new Date(stamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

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
  const run = data?.sessions.find((item) => item.id === selected) ?? latest;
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
            <h2>Agent activity</h2>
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
          {run ? (
            <>
              <div className="runhead">
                <strong>{run.title}</strong>
                <span>
                  {run.archived ? 'Recorded · ' : ''}
                  {run.status}
                </span>
              </div>
              <div className="run-stages" aria-label="Stages reached in this run">
                {['Reproduce', 'Triage', 'Implement', 'Verify', 'Review'].map((stage) => (
                  <span key={stage} data-reached={run.events.some((event) => event.stage === stage)}>
                    {stage}
                  </span>
                ))}
              </div>
              <ol className="feed" aria-live="polite">
                {[...run.events].reverse().map((e, i) => (
                  <li key={i}>
                    <time dateTime={e.at}>{time(e.at)}</time>
                    <div>
                      <strong>{e.stage}</strong>
                      <p>
                        {e.message.length > 420
                          ? e.message
                              .replace(/[*`]/g, '')
                              .slice(
                                0,
                                e.message.indexOf('\n') > 0 ? Math.min(250, e.message.indexOf('\n')) : 175,
                              ) + '…'
                          : e.message}
                      </p>
                      {e.message.length > 420 && (
                        <details>
                          <summary>Read agent report</summary>
                          <p>{e.message}</p>
                        </details>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
              {run.patch && (
                <a className="patch" href={'/api/factory/patch/' + run.patch}>
                  Inspect this run’s code changes ↗
                </a>
              )}
            </>
          ) : (
            <p className="idle">
              {connected
                ? 'Waiting for a report. Start a repair to watch agents reproduce the cover failure and test a fresh fix.'
                : 'Start the live service with pnpm factory:dashboard. Recorded cases are available below.'}
            </p>
          )}
        </section>
        <aside className="controls">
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
