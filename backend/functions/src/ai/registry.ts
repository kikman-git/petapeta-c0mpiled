import { FakeChat, FakeHearing, FakeImages, FakeVoice } from './fake';
import { GatewayChat, GatewayHearing, GatewayImages, GatewayVoice, type Gateway } from './http';
import type { ChatModel, HearingModel, ImageModel, VoiceModel } from './types';

// To add a provider: write an adapter for one of the model interfaces in ./types and list it here.

export interface AiConfig {
  chatProvider: string; chatModel: string;
  imageProvider: string; imageModel: string;
  hearProvider: string; hearModel: string;
  voiceProvider: string; voiceModel: string;
  gateway: Gateway;
  /** In the emulator a missing gateway falls back to the stand-in instead of failing. */
  lenient: boolean;
}

type Make<T> = (gateway: Gateway, model: string) => T;

function pick<T>(kind: string, name: string, model: string, make: Make<T>, fake: () => T, config: AiConfig): T {
  if (name === 'fake') return fake();
  if (name !== 'gateway') throw new Error(`Unknown ${kind} provider "${name}". Known: gateway, fake.`);
  if (config.gateway.endpoint && model) return make(config.gateway, model);
  if (config.lenient) return fake();
  throw new Error(`The AI gateway or the ${kind} model is not set.`);
}

export const chatModel = (config: AiConfig): ChatModel => pick<ChatModel>('chat', config.chatProvider, config.chatModel, (g, m) => new GatewayChat(g, m), () => new FakeChat(), config);
export const imageModel = (config: AiConfig): ImageModel => pick<ImageModel>('image', config.imageProvider, config.imageModel, (g, m) => new GatewayImages(g, m), () => new FakeImages(), config);
export const hearingModel = (config: AiConfig): HearingModel => pick<HearingModel>('hearing', config.hearProvider, config.hearModel, (g, m) => new GatewayHearing(g, m), () => new FakeHearing(), config);
export const voiceModel = (config: AiConfig): VoiceModel => pick<VoiceModel>('voice', config.voiceProvider, config.voiceModel, (g, m) => new GatewayVoice(g, m), () => new FakeVoice(), config);
