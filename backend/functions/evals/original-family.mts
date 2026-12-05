import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { familyCases } from './cases';
import { playTurn } from './harness';
import type { ChatModel } from '../src/ai/types';

const original = process.env.FACTORY_ORIGINAL_REPO;
if (!original) throw Error('Set FACTORY_ORIGINAL_REPO to the trusted original checkout.');
const source = resolve(original, 'backend/functions');
const config = parseEnv(readFileSync(resolve(source, '.env.local'), 'utf8'));
const modelId = process.env.FACTORY_STORYTELLER_MODEL || config.CHAT_MODEL;
if (!modelId) throw Error('Set FACTORY_STORYTELLER_MODEL to the original OpenAI model id.');
const key = process.env.OPENAI_API_KEY || parseEnv(readFileSync(resolve(source, '.secret.local'), 'utf8')).OPENAI_API_KEY;
if (!key) throw Error('The original model requires a locally configured OpenAI credential.');
const { OpenAIChat } = await import(pathToFileURL(resolve(source, 'src/ai/openai.ts')).href);
const model: ChatModel = new OpenAIChat(key, modelId);
for (const item of familyCases) {
  const trace = await playTurn(model, item);
  if (trace.error) throw Error('Original model request failed before evaluation completed.');
  const failures = item.checks.map(check => check(trace)).filter(Boolean);
  const tools = trace.tools.map(call => call.name + (call.isError ? '!' : '')).join(', ');
  console.log((failures.length ? 'FAIL' : 'pass') + '  ' + item.id + '  [' + tools + '] ' + failures.join(' '));
  if (failures.length) process.exitCode = 1;
}
