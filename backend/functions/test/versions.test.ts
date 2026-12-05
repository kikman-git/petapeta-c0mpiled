import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FieldValue } from 'firebase-admin/firestore';
import type { Book } from '../src/book';
import { restorePatch, savedOf } from '../src/versions';

const book = (extra: Partial<Book>): Book => ({
  id: 'b', ownerId: 'u', lang: 'en', scenario: null, title: 'T', author: '', answers: {}, cast: '', heroNotes: '', order: [], spreads: {},
  looks: [], look: null, pictures: {}, history: {}, pending: {}, errors: {}, cover: null, coverNote: '', backNote: '', drawAll: false,
  busy: 0, createdAt: 0, updatedAt: 0, ...extra,
});

test('a saved copy leaves out the turn lock, drawing progress and print files', () => {
  const saved = savedOf(book({ busy: 5, pending: { a: 'job' }, print: { format: 'portrait', pages: 24, interior: 'i', cover: 'c', at: 1 }, format: 'portrait' }));
  assert.equal(saved.format, 'portrait');
  assert.equal(saved.title, 'T');
  for (const key of ['busy', 'pending', 'print', 'ownerId', 'id']) assert.ok(!(key in saved), key);
});

test('going back puts the saved book back and keeps every picture ever drawn', () => {
  const then = savedOf(book({ order: ['a'], pictures: { a: 'p1' }, history: { a: ['p1'] } }));
  const now = book({ order: ['a', 'b'], pictures: { a: 'p2', b: 'q1' }, history: { a: ['p1', 'p2'], b: ['q1'] }, pending: { a: 'job' }, drawAll: true });
  const patch = restorePatch(now, then);
  assert.deepEqual(patch.order, ['a']);
  assert.deepEqual(patch.pictures, { a: 'p1' });
  assert.deepEqual(patch.history, { a: ['p1', 'p2'], b: ['q1'] });
  assert.deepEqual(patch.pending, {});
  assert.equal(patch.drawAll, false);
});

test('a field the saved book did not have yet is removed', () => {
  const patch = restorePatch(book({ format: 'landscape' }), savedOf(book({})));
  assert.ok(patch.format instanceof FieldValue);
});

test('a page dropped since the copy was saved gets its picture versions back', () => {
  const then = savedOf(book({ order: ['a'], pictures: { a: 'p1' }, history: { a: ['p0', 'p1'] } }));
  assert.deepEqual(restorePatch(book({}), then).history, { a: ['p0', 'p1'] });
});
