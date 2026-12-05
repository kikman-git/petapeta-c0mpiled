const args = process.argv.slice(2);
const api = 'http://127.0.0.1:5190/api/factory';
const response = await fetch(api + '/status', { signal: AbortSignal.timeout(4000) }).catch(() => null);
if (!response?.ok) { console.error('Factory offline. Start pnpm factory:dashboard.'); process.exit(1); }
const data = await response.json();
if (args.includes('--json')) { console.log(JSON.stringify(data, null, 2)); process.exit(0); }
const selected = args[0] === '--agent' ? data.agents.find(a => a.id === args[1] || a.name.toLowerCase() === args[1]?.toLowerCase()) : null;
if (args[0] === '--agent' && !selected) throw Error('Unknown agent. Choose ' + data.agents.map(a => a.name).join(', '));
const runs = data.sessions.filter(r => !selected || r.events.some(e => e.agent === selected.id)).reverse();
if (selected) console.log(selected.name + ' · ' + selected.responsibility);
if (args[0] === '--run' || selected) {
  const run = selected ? runs[0] : runs.find(r => r.id === args[1]);
  if (!run) { console.log('No matching run.'); process.exit(0); }
  for (const e of run.events.filter(e => !selected || e.agent === selected.id)) console.log(e.at, e.agent ?? 'factory', e.stage, e.message);
  if (selected) {
    const path = api + '/agents/' + selected.id + '/' + run.id;
    for (const file of await (await fetch(path)).json()) console.log(path + '/' + file);
  }
} else {
  const all = [...runs.map(r => ({ ...r, at: r.events[0].at })), ...data.githubRuns].sort((a,b) => b.at.localeCompare(a.at));
  const seen = new Set();
  const attention = all.filter(r => { const key = (r.url && r.id.startsWith('gh-') ? 'gh:' : '') + r.title; if (seen.has(key)) return false; seen.add(key); return /^(failed|failure|decision|release failed|interrupted|changes requested|action_required)$/.test(r.status); });
  for (const [title, rows] of [['Needs attention', attention], ['Running now', all.filter(r => ['running','in_progress','queued','publishing','awaiting merge'].includes(r.status))], ['Latest runs', all.slice(0,10)]]) {
    console.log('\n' + title);
    if (!rows.length) console.log('None');
    for (const r of rows) console.log(r.at, r.status, r.title, r.id);
  }
}
