import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Book, Spread } from '../src/book';
import { drawn } from '../src/persona';
import { finishedLine } from '../src/pictures';
import { pagesToRead } from '../src/storyteller';

const spread = (words: string): Spread => ({ words, note: '', layout: 'classic' }) as Spread;
const book = (extra: Partial<Book>): Book => ({
  id: 'b', ownerId: 'u', lang: 'en', scenario: null, title: 'T', author: '', answers: {}, cast: '', heroNotes: '', order: [], spreads: {},
  looks: [], look: null, pictures: {}, history: {}, pending: {}, errors: {}, cover: null, coverNote: '', backNote: '', drawAll: false,
  busy: 0, createdAt: 0, updatedAt: 0, ...extra,
});

test('after a spoken turn, the pages it wrote and the pages asked for are read aloud in book order', () => {
  const before = { spreads: { a: spread('One.'), b: spread('Two.'), c: spread('') } };
  const after = { order: ['a', 'b', 'c', 'd'], spreads: { a: spread('One.'), b: spread('Two, changed.'), c: spread(''), d: spread('Four.') } };
  assert.deepEqual(pagesToRead(before, after), ['b', 'd']);
  assert.deepEqual(pagesToRead(before, after, ['c', 'a']), ['a', 'b', 'd']);
  assert.deepEqual(pagesToRead(after, after), []);
});

test('nothing is announced while other drawings are still coming', () => {
  const drawing = book({ order: ['a', 'b'], spreads: { a: spread('One.'), b: spread('Two.') }, pending: { a: 'job1', b: 'job2' } });
  assert.equal(finishedLine(drawing, { target: 'a', kind: 'page' }, false), null);
  assert.equal(finishedLine(book({ pending: { sheet: 'job' } }), { target: 'sheet', kind: 'sheet' }, false, true), null);
});

test('the last page of a new book announces the book and has it read from the start', () => {
  const last = book({ order: ['a', 'b'], spreads: { a: spread('One.'), b: spread('Two.') }, pictures: { a: 'p' }, pending: { b: 'job' } });
  assert.deepEqual(finishedLine(last, { target: 'b', kind: 'page' }, false), { text: drawn.book.en, read: ['a', 'b'] });
});

test('a redrawn page, the hero pictures and a failed drawing each get their own line', () => {
  const redrawn = book({ order: ['a'], spreads: { a: spread('One.') }, pictures: { a: 'p' }, pending: { a: 'job' } });
  assert.deepEqual(finishedLine(redrawn, { target: 'a', kind: 'change' }, false), { text: drawn.page.en });
  const looks = [{ id: 'x', name: 'X' }, { id: 'y', name: 'Y' }] as Book['looks'];
  assert.deepEqual(finishedLine(book({ looks: looks.slice(0, 1), pending: { look0: 'job' } }), { target: 'look0', kind: 'look' }, false), { text: drawn.hero.en });
  assert.deepEqual(finishedLine(book({ looks, pending: { look1: 'job' } }), { target: 'look1', kind: 'look' }, false), { text: drawn.heroes.en });
  assert.deepEqual(finishedLine(redrawn, { target: 'a', kind: 'page' }, true), { text: drawn.failed.en });
});
