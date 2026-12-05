import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ModelError, type ChatModel, type ChatReply, type ChatRequest } from '../src/ai/types';
import { replyWithPatience } from '../src/storyteller';

const done: ChatReply = { message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] }, stop: 'end', usage: { input: 0, output: 0 } };
const request: ChatRequest = { system: '', messages: [], tools: [] };
const model = (script: (attempt: number, request: ChatRequest) => ChatReply): ChatModel & { calls: number } => ({
  id: 'scripted', calls: 0,
  async reply(given) { return script(++this.calls, given); },
});

test('a busy storyteller is asked again', async () => {
  const flaky = model(attempt => { if (attempt < 3) throw new ModelError('busy', 'overloaded'); return done; });
  assert.equal(await replyWithPatience(flaky, request, [0, 0]), done);
  assert.equal(flaky.calls, 3);
});

test('it gives up after the last wait, and never repeats a refusal or a failure', async () => {
  const down = model(() => { throw new ModelError('busy', 'overloaded'); });
  await assert.rejects(replyWithPatience(down, request, [0, 0]), /overloaded/);
  assert.equal(down.calls, 3);
  const broken = model(() => { throw new ModelError('failed', 'bad request'); });
  await assert.rejects(replyWithPatience(broken, request, [0, 0]), /bad request/);
  assert.equal(broken.calls, 1);
});

test('a reply that already reached the maker is not started over', async () => {
  const heard: string[] = [];
  const cut = model((_, given) => { given.onText?.('こん'); throw new ModelError('busy', 'overloaded'); });
  await assert.rejects(replyWithPatience(cut, { ...request, onText: delta => heard.push(delta) }, [0, 0]));
  assert.equal(cut.calls, 1);
  assert.deepEqual(heard, ['こん']);
});
