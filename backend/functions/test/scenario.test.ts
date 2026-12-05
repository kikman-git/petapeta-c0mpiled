import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Book } from '../src/book';
import { blankSpreads, castText, nextQuestion, scenarios, unfold } from '../src/scenarios';

const scenario = scenarios.sample;
let next = 0;
const fresh = (answers: Book['answers']) => ({ lang: 'ja' as const, answers, ...blankSpreads(scenario, () => `s${next++}`) });
const apply = (book: ReturnType<typeof fresh>, changed: string[] = []) => {
  const result = unfold(scenario, book, changed);
  Object.assign(book.spreads, result.spreads);
  return result;
};
const answered = { animal: 'クマ', animal_en: 'bear', hero_gender: 'boy', place: 'うみ', place_en: 'the sea' };

test('the story stops at the first page that waits for an answer', () => {
  const book = fresh({ animal: 'クマ', animal_en: 'bear' });
  assert.deepEqual(apply(book).filled, []);
  assert.equal(book.spreads[book.order[1]].words, '');
});

test('fixed pages appear once the pages written from the answers exist', () => {
  const book = fresh(answered);
  assert.deepEqual(apply(book).toWrite.map(item => item.index), [0]);
  book.spreads[book.order[0]] = { ...book.spreads[book.order[0]], words: 'w', note: 'n' };
  const result = apply(book);
  assert.ok(result.filled.includes(1));
  assert.equal(book.spreads[book.order[1]].words, 'ぼくは うみへ でかけました。');
});

test('a changed answer rewrites only the pages that use it, and updates a page someone rewrote', () => {
  const book = fresh(answered);
  book.spreads[book.order[0]] = { ...book.spreads[book.order[0]], words: 'w', note: 'n' };
  apply(book);
  book.answers.place = 'やま';
  apply(book, ['place']);
  assert.equal(book.spreads[book.order[1]].words, 'ぼくは やまへ でかけました。');
  book.spreads[book.order[1]] = { ...book.spreads[book.order[1]], words: 'やまに ついた！', edited: true };
  book.answers.place = 'もり';
  const result = apply(book, ['place']);
  assert.equal(book.spreads[book.order[1]].words, 'やまに ついた！');
  assert.equal(result.toWrite.find(item => item.index === 1)?.words, 'update');
});

test('each spread carries its characters, and the friend\'s default flows into the cast', () => {
  const book = fresh(answered);
  assert.deepEqual(book.spreads[book.order[0]].cast, ['HERO']);
  assert.deepEqual(book.spreads[book.order[2]].cast, ['HERO', 'FRIEND']);
  assert.match(castText({ ...book, scenario: scenario.id, cast: '' }), /HERO: a bear, the hero, drawn as a boy\.\nFRIEND: the rabbit the hero meets: a small white rabbit/);
});

test('the first-person word follows the gender, deferred questions come last, and the handwritten page stays blank', () => {
  const book = { ...fresh({ ...answered, hero_gender: 'girl' }), deferredQuestions: ['place'] };
  delete book.answers.place;
  assert.equal(nextQuestion(scenario, book)?.id, 'friend');
  book.answers = { ...book.answers, friend: 'ネコ', friend_en: 'cat' };
  assert.equal(nextQuestion(scenario, book)?.id, 'place');
  book.answers.place = 'うみ';
  assert.equal(nextQuestion(scenario, book), null);
  book.spreads[book.order[0]] = { ...book.spreads[book.order[0]], words: 'w', note: 'n' };
  apply(book);
  assert.equal(book.spreads[book.order[1]].words, '私は うみへ でかけました。');
  const last = book.spreads[book.order[4]];
  assert.equal(last.words, '');
  assert.equal(last.handwritten, true);
});
