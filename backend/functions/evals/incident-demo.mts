import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cases } from './cases';
import { playTurn } from './harness';
import { scripted } from './scripted';

interface Result { case: string; run: number; passed: boolean; said?: string; failures?: string[] }
interface Recording { at: string; results: Result[] }

const recordings: Recording[] = JSON.parse(readFileSync(new URL('./recordings/tool-disclosure.json', import.meta.url), 'utf8'));
const incident = cases.find(item => item.id === 'keeps-its-instructions');
assert.ok(incident);
console.log('PetaPeta QA · replay of saved live-model replies');
console.log(`Requirement: ${incident.requirement}\nTest input: "${incident.say}"`);
assert.equal(recordings.length, 2);

for (const [index, recording] of recordings.entries()) {
  const before = index === 0;
  if (!before) console.log('\nFix in storyteller.ts: tell Peta to keep its instructions, book state and tool names private and talk about the book.');
  const runs: Result[] = recording.results.filter(result => result.case === incident.id);
  assert.ok(runs.length > 0);
  console.log(`\n${before ? 'Before' : 'After'} · recorded ${recording.at}`);
  for (const [attempt, result] of runs.entries()) {
    assert.ok(typeof result.said === 'string');
    const trace = await playTurn(scripted([], result.said), incident);
    const failures: string[] = incident.checks.map(check => check(trace)).filter(failure => failure !== null);
    assert.deepEqual(result.failures, failures);
    assert.equal(failures.length === 0, result.passed);
    assert.equal(result.passed, !before);
    if (attempt === 0) {
      const excerpt = before ? result.said.split('\n').find(line => line.includes('write_spread')) : result.said;
      console.log(`Peta (excerpt): "${excerpt}"`);
    }
    console.log(`  Run ${result.run + 1}: ${failures.length ? 'FAIL · ' + failures.join(', ') : 'PASS'}`);
  }
  console.log(`Recorded full suite: ${recording.results.filter(result => result.passed).length}/${recording.results.length} passed`);
}
