import type { ChatModel, ChatReply, ChatRequest, Content, HearingModel, HearRequest, ImageModel, Message, Painting, PaintRequest, SayRequest, Speech, StopReason, VoiceModel } from './types';
import { ModelError } from './types';

// Any provider that speaks the widely used OpenAI-style REST API (chat completions, images, audio); set its base URL and key.

/** `chatOptions`: extra fields merged into every chat request, for provider quirks such as `{"reasoning_effort":"none"}`. */
export interface Endpoint { baseUrl: string; key: string; chatOptions?: Record<string, unknown> }

async function post(endpoint: Endpoint, path: string, body: BodyInit, json: boolean, signal: AbortSignal | undefined, timeoutMs: number): Promise<Response> {
  const timeout = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${endpoint.baseUrl.replace(/\/$/, '')}/${path}`, {
      method: 'POST', body,
      headers: { authorization: `Bearer ${endpoint.key}`, ...(json ? { 'content-type': 'application/json' } : {}) },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    throw new ModelError('failed', error instanceof Error ? error.message : String(error));
  }
  if (response.ok) return response;
  const detail = (await response.text().catch(() => '')).slice(0, 500);
  if (response.status === 429 || response.status >= 500) throw new ModelError('busy', `${response.status}: ${detail}`);
  if (/moderation|safety|content_policy|content_filter/i.test(detail)) throw new ModelError('refused', detail);
  throw new ModelError('failed', `${response.status}: ${detail}`);
}
const postJson = (endpoint: Endpoint, path: string, body: unknown, signal: AbortSignal | undefined, timeoutMs: number) => post(endpoint, path, JSON.stringify(body), true, signal, timeoutMs);

interface WireCall { id: string; type: 'function'; function: { name: string; arguments: string } }
type WireMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: WireCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

function toWire(system: string, messages: Message[]): WireMessage[] {
  const wire: WireMessage[] = [{ role: 'system', content: system }];
  for (const message of messages) {
    const text = message.content.filter(block => block.type === 'text').map(block => block.text).join('');
    if (message.role === 'assistant') {
      const calls = message.content.flatMap(block => block.type === 'tool_call' ? [{ id: block.id, type: 'function' as const, function: { name: block.name, arguments: JSON.stringify(block.input ?? {}) } }] : []);
      wire.push({ role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
      continue;
    }
    for (const block of message.content) if (block.type === 'tool_result') wire.push({ role: 'tool', tool_call_id: block.callId, content: block.output });
    if (text) wire.push({ role: 'user', content: text });
  }
  return wire;
}

const STOPS: Record<string, StopReason> = { tool_calls: 'tool', function_call: 'tool', length: 'length', content_filter: 'refusal' };

export class CompatibleChat implements ChatModel {
  constructor(private readonly endpoint: Endpoint, readonly id: string) {}
  async reply(request: ChatRequest): Promise<ChatReply> {
    const body = {
      ...this.endpoint.chatOptions,
      model: this.id, messages: toWire(request.system, request.messages),
      tools: request.tools.map(tool => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.schema } })),
    };
    const data = await (await postJson(this.endpoint, 'chat/completions', body, request.signal, 180_000)).json() as {
      choices: { finish_reason: string; message: { content?: string | null; refusal?: string | null; tool_calls?: WireCall[] } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const choice = data.choices?.[0];
    if (!choice) throw new ModelError('failed', 'The provider returned no reply.');
    const content: Content[] = [];
    const text = choice.message.content ?? choice.message.refusal ?? '';
    if (text) { content.push({ type: 'text', text }); request.onText?.(text); }
    for (const call of choice.message.tool_calls ?? []) {
      let input: unknown = {};
      try { input = JSON.parse(call.function.arguments || '{}'); } catch { input = {}; }
      content.push({ type: 'tool_call', id: call.id, name: call.function.name, input });
    }
    const stop = choice.message.refusal ? 'refusal' : content.some(block => block.type === 'tool_call') ? 'tool' : STOPS[choice.finish_reason] ?? 'end';
    return { message: { role: 'assistant', content }, stop, usage: { input: data.usage?.prompt_tokens ?? 0, output: data.usage?.completion_tokens ?? 0 } };
  }
}

const SIZES: Record<PaintRequest['shape'], string> = { square: '1024x1024', wide: '1536x1024', tall: '1024x1536' };

export class CompatibleImages implements ImageModel {
  constructor(private readonly endpoint: Endpoint, readonly id: string) {}
  async paint(request: PaintRequest): Promise<Painting> {
    let response: Response;
    if (request.references.length) {
      const form = new FormData();
      form.append('model', this.id);
      form.append('prompt', request.prompt);
      form.append('size', SIZES[request.shape]);
      request.references.forEach((png, index) => form.append('image[]', new Blob([new Uint8Array(png)], { type: 'image/png' }), `ref-${index}.png`));
      response = await post(this.endpoint, 'images/edits', form, false, request.signal, 300_000);
    } else {
      response = await postJson(this.endpoint, 'images/generations', { model: this.id, prompt: request.prompt, size: SIZES[request.shape], n: 1 }, request.signal, 300_000);
    }
    const data = await response.json() as { data?: { b64_json?: string; url?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const image = data.data?.[0];
    const png = image?.b64_json ? Buffer.from(image.b64_json, 'base64')
      : image?.url ? Buffer.from(await (await fetch(image.url)).arrayBuffer())
        : null;
    if (!png) throw new ModelError('failed', 'The provider returned no picture.');
    return { png, usage: { input: data.usage?.input_tokens ?? 0, output: data.usage?.output_tokens ?? 0 } };
  }
}

export class CompatibleHearing implements HearingModel {
  constructor(private readonly endpoint: Endpoint, readonly id: string) {}
  async hear(request: HearRequest): Promise<string> {
    const form = new FormData();
    form.append('model', this.id);
    form.append('language', request.lang);
    form.append('file', new Blob([new Uint8Array(request.audio)], { type: request.mime }), `speech.${request.mime.split('/')[1] ?? 'webm'}`);
    const data = await (await post(this.endpoint, 'audio/transcriptions', form, false, undefined, 45_000)).json() as { text?: string };
    return (data.text ?? '').trim();
  }
}

/** Asks for raw PCM, which the app streams to the browser as it arrives. */
export class CompatibleVoice implements VoiceModel {
  constructor(private readonly endpoint: Endpoint, readonly id: string) {}
  async say(request: SayRequest): Promise<Speech> {
    const body = { model: this.id, input: request.text, voice: request.voice, response_format: 'pcm' };
    let response: Response;
    try {
      response = await postJson(this.endpoint, 'audio/speech', { ...body, instructions: request.manner }, undefined, 45_000);
    } catch (error) {
      // Some speech models reject `instructions`.
      if (!(error instanceof ModelError) || error.kind !== 'failed') throw error;
      response = await postJson(this.endpoint, 'audio/speech', body, undefined, 45_000);
    }
    if (!response.body) throw new ModelError('failed', 'No sound came back.');
    return response.body as unknown as Speech;
  }
}
