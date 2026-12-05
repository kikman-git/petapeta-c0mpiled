import type { ChatModel, ChatReply, ChatRequest, HearingModel, HearRequest, ImageModel, Painting, PaintRequest, SayRequest, Speech, VoiceModel } from './types';
import { ModelError } from './types';

// Talks to your own AI gateway: it receives the neutral shapes from ./types and returns them, so any vendor can sit behind it.

export interface Gateway { endpoint: string; key: string }

async function call(gateway: Gateway, path: string, model: string, body: unknown, signal?: AbortSignal, timeoutMs = 120_000): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${gateway.endpoint.replace(/\/$/, '')}/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${gateway.key}` },
      body: JSON.stringify({ model, ...body as object }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new ModelError('failed', error instanceof Error ? error.message : String(error));
  }
  if (response.ok) return response;
  const detail = (await response.text().catch(() => '')).slice(0, 300);
  if (response.status === 429 || response.status >= 500) throw new ModelError('busy', `${response.status}: ${detail}`);
  if (response.status === 451) throw new ModelError('refused', detail);
  throw new ModelError('failed', `${response.status}: ${detail}`);
}

export class GatewayChat implements ChatModel {
  constructor(private readonly gateway: Gateway, readonly id: string) {}
  async reply(request: ChatRequest): Promise<ChatReply> {
    const { system, messages, tools } = request;
    const reply = await (await call(this.gateway, 'chat', this.id, { system, messages, tools }, request.signal)).json() as ChatReply;
    const text = reply.message.content.filter(block => block.type === 'text').map(block => block.text).join('');
    if (text) request.onText?.(text);
    return reply;
  }
}

export class GatewayImages implements ImageModel {
  constructor(private readonly gateway: Gateway, readonly id: string) {}
  async paint(request: PaintRequest): Promise<Painting> {
    const body = { prompt: request.prompt, shape: request.shape, references: request.references.map(ref => ref.toString('base64')) };
    const result = await (await call(this.gateway, 'paint', this.id, body, request.signal, 300_000)).json() as { png: string; usage?: Painting['usage'] };
    return { png: Buffer.from(result.png, 'base64'), usage: result.usage ?? { input: 0, output: 0 } };
  }
}

export class GatewayHearing implements HearingModel {
  constructor(private readonly gateway: Gateway, readonly id: string) {}
  async hear(request: HearRequest): Promise<string> {
    const result = await (await call(this.gateway, 'hear', this.id, { audio: request.audio.toString('base64'), mime: request.mime, lang: request.lang }, undefined, 45_000)).json() as { text?: string };
    return result.text ?? '';
  }
}

/** The gateway answers with raw 16-bit mono PCM at SPEECH_RATE, streamed. */
export class GatewayVoice implements VoiceModel {
  constructor(private readonly gateway: Gateway, readonly id: string) {}
  async say(request: SayRequest): Promise<Speech> {
    const response = await call(this.gateway, 'say', this.id, request, undefined, 45_000);
    if (!response.body) throw new ModelError('failed', 'No sound came back.');
    return response.body as unknown as Speech;
  }
}
