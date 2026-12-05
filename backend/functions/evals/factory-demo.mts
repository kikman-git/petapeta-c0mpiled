import assert from 'node:assert/strict';
import { playTurn } from './harness';
import { loadReplay } from './replay';
import { scripted } from './scripted';

const replay = loadReplay(new URL('./replays/example-redraw.json', import.meta.url));
console.log(`PetaPeta · illustration QA\nMaker: "${replay.say}"\nAcceptance criterion: ${replay.requirement}`);
console.log('Replaying scripted chat decisions through the production storyteller with an in-memory book.');
const attempts = [
  { label: 'Editor acknowledges the request', calls: [], reply: 'Sure!', expectedPass: false },
  { label: 'Editor orders the requested illustration change', calls: [{ name: 'redraw_picture', input: { spread: 1, change: 'Give Bruno a red scarf.' } }], reply: 'I’ve queued that change.', expectedPass: true },
];
for (const attempt of attempts) {
  const trace = await playTurn(scripted(attempt.calls, attempt.reply), replay);
  const failures = replay.checks.map(check => check(trace)).filter(Boolean);
  console.log(`\n${failures.length ? 'REJECT' : 'PASS'} · ${attempt.label}\n  Reply: ${trace.said}`);
  for (const reason of failures) console.log(`  ${reason}`);
  for (const job of trace.pictureJobs) console.log(`  Illustration job: spread ${job.target}, "${job.instruction}"`);
  assert.equal(failures.length === 0, attempt.expectedPass, 'The QA verdict changed');
}
