import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatModel, Content } from '../src/ai/types';
import type { Book } from '../src/book';
import { runTurn, type Turn } from '../src/storyteller';

const ref = (digit: number) => `a/${String(digit).repeat(64)}`;
const book = {
  id: 'b', ownerId: 'u', lang: 'en', title: 'T', author: 'A', cast: 'HERO: a small dog.', look: 0, looks: [{ id: 'watercolor', name: 'Watercolour' }],
  order: ['a'], spreads: { a: { layout: 'classic', words: 'Once.', note: 'The dog walks.' } }, answers: {},
  pictures: { look0: ref(1), sheet: ref(2), a: ref(3), cover: ref(4) }, history: {}, pending: {}, drawing: {}, errors: {},
  coverNote: 'The dog on a plain, pale background.',
} as unknown as Book;

/** One turn in which the storyteller calls a single tool: the jobs it ordered, and what the tool answered. */
async function calling(name: string, input: Record<string, unknown>, overrides: Partial<Book> = {}) {
  const changes: Record<string, unknown>[] = [];
  const current = { ...book, ...overrides };
  const jobs: { instruction: string; refs: string[] }[] = [];
  let answer: Extract<Content, { type: 'tool_result' }> | undefined;
  const model: ChatModel = {
    id: 'scripted',
    async reply(request) {
      const last = request.messages.at(-1)?.content[0];
      if (last?.type === 'tool_result') { answer = last; return { message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] }, stop: 'end', usage: { input: 0, output: 0 } }; }
      return { message: { role: 'assistant', content: [{ type: 'tool_call', id: '1', name, input }] }, stop: 'tool', usage: { input: 0, output: 0 } };
    },
  };
  const snapshot = { exists: true, data: () => current, get: () => undefined };
  const db = {
    doc: (path: string) => ({ path, update: async (patch: Record<string, unknown>) => { changes.push(patch); }, get: async () => snapshot }),
    runTransaction: (run: (tx: unknown) => Promise<void>) => run({ get: async () => snapshot, create: (_: unknown, job: { instruction: string; refs: string[] }) => { jobs.push(job); }, update: (_: unknown, patch: Record<string, unknown>) => { changes.push(patch); } }),
  };
  const turn = { db, uid: 'u', bookId: 'b', book: structuredClone(current), limits: null, focus: null, region: [], send: () => {} } as unknown as Turn;
  await runTurn(model, turn, [{ role: 'user', content: [{ type: 'text', text: 'please' }] }]);
  return { changes, jobs, answer, card: turn.card, book: turn.book };
}

test('a long change to the cover reaches the illustrator whole, on top of the current cover', async () => {
  const change = 'Paint a deep indigo outer-space sky behind her. '.repeat(12).trim();
  const { jobs, answer } = await calling('draw_cover', { side: 'front', change });
  assert.equal(answer?.isError, false, answer?.output);
  assert.equal(jobs[0].instruction, change);
  assert.deepEqual(jobs[0].refs, [ref(4), ref(2)]);
});

test('a change too long to keep is refused aloud, never dropped to repaint the picture without it', async () => {
  for (const [name, input] of [['draw_cover', { side: 'front' }], ['redraw_picture', { spread: 1 }]] as const) {
    const { jobs, answer } = await calling(name, { ...input, change: 'x'.repeat(1001) });
    assert.equal(answer?.isError, true);
    assert.match(answer?.output ?? '', /too long/);
    assert.equal(jobs.length, 0);
  }
});

test('font suggestions preview existing words without changing the book', async () => {
  const result = await calling('preview_font', { font: 'mincho' });
  assert.deepEqual(result.card, { kind: 'font', current: 'handwritten', suggested: 'mincho', sample: 'Once.' });
  assert.equal(result.book.font, undefined);
  assert.deepEqual(result.jobs, []);
  assert.equal((await calling('preview_font', { font: 'unknown' })).answer?.isError, true);
});

test('drawing chooses the lettering without a font card and preserves the maker’s choice on a redraw', async () => {
  const auto = await calling('draw_book', { look: 1, font: 'mincho' });
  assert.equal(auto.answer?.isError, false, auto.answer?.output);
  assert.equal(auto.changes[0].font, 'mincho');
  assert.equal(auto.changes[0].autoFont, true);
  assert.equal(auto.card?.kind, 'sheet');
  const manual = await calling('draw_book', { look: 1, font: 'mincho' }, { font: 'gothic' });
  assert.equal(manual.answer?.isError, false, manual.answer?.output);
  assert.equal(Object.hasOwn(manual.changes[0], 'font'), false);
});

test('the maker can change only the cover credit ink and restore automatic contrast', async () => {
  const white = await calling('set_details', { author_colour: '#FFFFFF' });
  assert.equal(white.answer?.isError, false, white.answer?.output);
  assert.equal(white.changes[0].authorInk, '#ffffff');
  assert.equal(Object.hasOwn(white.changes[0], 'title'), false);
  assert.equal(white.jobs.length, 0);
  const reset = await calling('set_details', { author_colour: 'auto' });
  assert.equal(reset.answer?.isError, false);
  assert.ok(Object.hasOwn(reset.changes[0], 'authorInk'));
  const invalid = await calling('set_details', { author_colour: 'invalid' });
  assert.equal(invalid.answer?.isError, true);
  assert.deepEqual(invalid.changes, []);
});
