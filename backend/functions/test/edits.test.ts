import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FieldValue } from 'firebase-admin/firestore';
import type { Spread } from '../src/book';
import { retype, seenEdits } from '../src/storyteller';

const page = (words: string, extra: Partial<Spread> = {}): Spread => ({ layout: 'classic', words, note: 'n', ...extra });

test('a retype keeps the words from before the first retype since the last reply', () => {
  const first = retype({ spreads: { a: page('old') } }, 'a', 'new');
  assert.equal(first?.['spreads.a.words'], 'new');
  assert.equal(first?.['spreads.a.edited'], true);
  assert.equal(first?.['edits.a'], 'old');
  const second = retype({ spreads: { a: page('new') }, edits: { a: 'old' } }, 'a', 'newer');
  assert.equal(second?.['edits.a'], 'old');
});

test('typing the old words back forgets the retype, and the same words change nothing', () => {
  const back = retype({ spreads: { a: page('new') }, edits: { a: 'old' } }, 'a', 'old');
  assert.ok(back?.['edits.a'] instanceof FieldValue);
  assert.equal(retype({ spreads: { a: page('same') } }, 'a', 'same'), null);
});

test('a handwritten page cannot be retyped', () => {
  assert.throws(() => retype({ spreads: { a: page('', { handwritten: true }) } }, 'a', 'hi'));
});

test('only the retypes the storyteller saw are forgotten after its reply', () => {
  const patch = seenEdits({ a: 'old', b: 'kept' }, { a: 'old', b: 'changed meanwhile' });
  assert.deepEqual(Object.keys(patch), ['edits.a']);
});
