// One neutral shape for every provider. The app talks only to these interfaces; a provider is one adapter file.

export type Content =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; callId: string; output: string; isError?: boolean };
export interface Message { role: 'user' | 'assistant'; content: Content[] }
export interface ToolDef { name: string; description: string; schema: Record<string, unknown> }
export type StopReason = 'end' | 'tool' | 'refusal' | 'length';
export interface TokenUsage { input: number; output: number }

export interface ChatRequest {
  system: string;
  messages: Message[];
  tools: ToolDef[];
  signal?: AbortSignal;
  onText?: (delta: string) => void;
}
export interface ChatReply { message: Message; stop: StopReason; usage: TokenUsage }
export interface ChatModel { readonly id: string; reply(request: ChatRequest): Promise<ChatReply> }

export interface PaintRequest {
  prompt: string;
  /** Pictures the model should match, most important first. */
  references: Buffer[];
  shape: 'square' | 'wide' | 'tall';
  signal?: AbortSignal;
}
export interface Painting { png: Buffer; usage: TokenUsage }
export interface ImageModel { readonly id: string; paint(request: PaintRequest): Promise<Painting> }

export interface HearRequest { audio: Buffer; mime: string; lang: 'ja' | 'en' }
/** Turns a short recording into the words said in it, '' when nothing can be made out. */
export interface HearingModel { readonly id: string; hear(request: HearRequest): Promise<string> }

export interface SayRequest {
  text: string;
  /** The provider's name for the voice. */
  voice: string;
  /** How the character speaks, in plain words. */
  manner: string;
}
export const SPEECH_RATE = 24_000;
/** The sound as it is made, so it can start playing before it is all there: 16-bit little-endian mono samples at SPEECH_RATE. */
export type Speech = AsyncIterable<Uint8Array>;
export interface VoiceModel { readonly id: string; say(request: SayRequest): Promise<Speech> }

/** `busy` is worth retrying; `refused` is the provider's safety system saying no; `failed` is anything else. */
export class ModelError extends Error {
  constructor(readonly kind: 'busy' | 'refused' | 'failed', message: string) { super(message); }
}

export const toolCalls = (message: Message) => message.content.filter((block): block is Extract<Content, { type: 'tool_call' }> => block.type === 'tool_call');
export const textOf = (message: Message) => message.content.filter((block): block is Extract<Content, { type: 'text' }> => block.type === 'text').map(block => block.text).join('');
