import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatModel, Content } from '../src/ai/types';
import { cases, drawnBook, pictureJobs } from '../evals/cases';
import { playTurn } from '../evals/harness';

/** A model that plays fixed tool calls, one per round, then says something. */
function scripted(calls: { name: string; input: Record<string, unknown> }[], closing = 'Done!'): ChatModel {
  let round = 0;
  return {
    id: 'scripted',
    async reply() {
      const call = calls[round++];
      const content: Content[] = call ? [{ type: 'tool_call', id: String(round), name: call.name, input: call.input }] : [{ type: 'text', text: closing }];
      return { message: { role: 'assistant', content }, stop: call ? 'tool' : 'end', usage: { input: 1, output: 1 } };
    },
  };
}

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
