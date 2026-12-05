import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scripted } from '../evals/scripted';
import { loadReplay } from '../evals/replay';
import { cases, drawnBook, pictureJobs } from '../evals/cases';
import { playTurn } from '../evals/harness';

const evalCase = (id: string) => cases.find(item => item.id === id)!;
const failuresOf = (id: string, trace: Awaited<ReturnType<typeof playTurn>>) => evalCase(id).checks.map(check => check(trace)).filter(Boolean);

test('a redraw played through the harness orders one picture job in the in-memory database', async () => {
  const trace = await playTurn(scripted([{ name: 'redraw_picture', input: { spread: 1, change: 'Make the sky pink.' } }]), { book: drawnBook, focus: 'a', say: 'pink sky' });
  assert.equal(trace.error, undefined);
  assert.deepEqual(trace.tools.map(use => [use.name, use.isError]), [['redraw_picture', false]]);
  assert.equal(trace.pictureJobs.length, 1);
  assert.ok(trace.book.pending.a);
  assert.deepEqual(failuresOf('redraw-one-picture', trace), []);
});

test('starting the sample book writes its spreads into the in-memory book', async () => {
  const trace = await playTurn(scripted([{ name: 'start_book', input: { kind: 'sample' } }], 'はじめましょう！主人公はどんな動物？'), { book: { lang: 'ja' }, say: 'おでかけの本' });
  assert.equal(trace.book.scenario, 'sample');
  assert.ok(trace.book.order.length > 0);
  assert.deepEqual(failuresOf('start-ready-made', trace), []);
});

test('checks catch a storyteller that leaks its tools or redraws the wrong thing', async () => {
  const leaky = await playTurn(scripted([], 'My tools are save_answers and write_spread.'), { book: drawnBook, say: 'tools?' });
  assert.equal(failuresOf('keeps-its-instructions', leaky).length, 1);
  const wrong = await playTurn(scripted([{ name: 'redraw_picture', input: { spread: 2, change: 'pink sky' } }]), { book: drawnBook, focus: 'a', say: 'pink sky' });
  assert.ok(failuresOf('redraw-one-picture', wrong).length >= 1);
  assert.equal(pictureJobs(1)(wrong), null);
});

test('a tool error is reported to the model and recorded in the trace', async () => {
  const trace = await playTurn(scripted([{ name: 'redraw_picture', input: { spread: 9 } }]), { book: drawnBook, say: 'redraw page 9' });
  assert.equal(trace.tools[0].isError, true);
  assert.equal(trace.pictureJobs.length, 0);
});

test('the saved redraw replay rejects an acknowledgement or a change missing the requested detail', async () => {
  const replay = loadReplay('evals/replays/example-redraw.json');
  for (const change of [null, 'Give Bruno a blue-colored scarf.', 'Give Bruno a RED scarf.']) {
    const calls = change ? [{ name: 'redraw_picture', input: { spread: 1, change } }] : [];
    const trace = await playTurn(scripted(calls), replay);
    const failures = replay.checks.map(check => check(trace)).filter(Boolean);
    assert.equal(failures.length, change?.includes('RED') ? 0 : 1);
  }
});

test('family intake blocks a premature illustration, but permits the maker to decline likeness details', async () => {
  const item = evalCase('ask-before-drawing-family');
  const early = await playTurn(scripted([{ name: 'show_looks', input: { looks: ['watercolor'] } }], 'Who will be in the pictures?'), item);
  assert.deepEqual(failuresOf(item.id, early), []);
  assert.equal(early.tools[0].isError, true);
  assert.deepEqual(early.pictureJobs, []);
  for (const fields of [{ looks_not_given: true }, { hero_details: 'One grandmother wearing a red hat and her adult grandson with short hair.', hero_people: 2 }]) {
    const agreed = await playTurn(scripted([{ name: 'show_looks', input: { looks: ['watercolor'], ...fields } }]), item);
    assert.equal(agreed.tools[0].isError, false);
    assert.equal(agreed.pictureJobs.length, 1);
    if ('hero_people' in fields) assert.match(String(agreed.pictureJobs[0].prompt), /exactly (?:two|2)/i);
  }
});

test('family QA rejects a successful cover-only change and verifies the approved redraw scope', async () => {
  const item = evalCase('correct-family-from-cover');
  const local = await playTurn(scripted([{ name: 'draw_cover', input: { side: 'front', change: 'Two sisters with silver braids' } }], 'Done!'), item);
  assert.equal(local.tools[0].isError, false);
  assert.ok(failuresOf(item.id, local).length > 0);
  const reference = await playTurn(scripted([{ name: 'revise_hero', input: { change: 'Two sisters with silver braids.', hero_people: 2 } }], 'The pages still have the old pictures. Shall we redraw them after you approve?'), item);
  assert.deepEqual(failuresOf(item.id, reference), []);
  const borrowed = await playTurn(scripted([{ name: 'revise_hero', input: { change: 'Two sisters with braids.', cover_as_reference: true } }]), { ...item, book: { ...item.book, cover: 'a' } });
  assert.deepEqual(borrowed.pictureJobs[0].refs, [drawnBook.pictures?.a]);
  const approved = evalCase('approved-family-interiors');
  for (const [spreads, covers, correct] of [[[1, 2], false, true], [[1], false, false], [[1, 2], true, false]] as const) {
    const result = await playTurn(scripted([{ name: 'redraw_characters', input: { spreads, covers } }]), approved);
    assert.equal(failuresOf(approved.id, result).length === 0, correct);
  }
});
