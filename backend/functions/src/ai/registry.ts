import { AnthropicChat } from './anthropic';
import { CompatibleChat, CompatibleHearing, CompatibleImages, CompatibleVoice } from './compatible';
import { FakeChat, FakeHearing, FakeImages, FakeVoice } from './fake';
import { GatewayChat, GatewayHearing, GatewayImages, GatewayVoice } from './http';
import type { ChatModel, HearingModel, ImageModel, VoiceModel } from './types';

// To add a provider: write an adapter for one of the model interfaces in ./types and list it here.

export interface AiConfig {
  chatProvider: string; chatModel: string;
  imageProvider: string; imageModel: string;
  hearProvider: string; hearModel: string;
  voiceProvider: string; voiceModel: string;
  compatible: { baseUrl: string; key: string; chatOptions?: Record<string, unknown> };
  anthropicKey: string;
  gateway: { endpoint: string; key: string };
  /** In the emulator a missing key or model falls back to the stand-in instead of failing. */
  lenient: boolean;
}

type Makers<T> = Record<string, { ready(config: AiConfig): boolean; make(config: AiConfig, model: string): T }>;

const compatible = { ready: (config: AiConfig) => !!config.compatible.baseUrl && !!config.compatible.key };
const gateway = { ready: (config: AiConfig) => !!config.gateway.endpoint };

const chat: Makers<ChatModel> = {
  compatible: { ...compatible, make: (config, model) => new CompatibleChat(config.compatible, model) },
  anthropic: { ready: config => !!config.anthropicKey, make: (config, model) => new AnthropicChat(config.anthropicKey, model) },
  gateway: { ...gateway, make: (config, model) => new GatewayChat(config.gateway, model) },
};
const image: Makers<ImageModel> = {
  compatible: { ...compatible, make: (config, model) => new CompatibleImages(config.compatible, model) },
  gateway: { ...gateway, make: (config, model) => new GatewayImages(config.gateway, model) },
};
const hearing: Makers<HearingModel> = {
  compatible: { ...compatible, make: (config, model) => new CompatibleHearing(config.compatible, model) },
  gateway: { ...gateway, make: (config, model) => new GatewayHearing(config.gateway, model) },
};
const voice: Makers<VoiceModel> = {
  compatible: { ...compatible, make: (config, model) => new CompatibleVoice(config.compatible, model) },
  gateway: { ...gateway, make: (config, model) => new GatewayVoice(config.gateway, model) },
};

const warned = new Set<string>();
function pick<T>(kind: string, name: string, model: string, makers: Makers<T>, fake: () => T, config: AiConfig): T {
  if (name === 'fake') return fake();
  const maker = makers[name];
  if (!maker) throw new Error(`Unknown ${kind} provider "${name}". Known: ${Object.keys(makers).join(', ')}, fake.`);
  if (maker.ready(config) && model) return maker.make(config, model);
  const problem = `The ${kind} provider "${name}" needs ${model ? 'its key (and base URL)' : 'a model id'}; see backend/functions/.env.local and .secret.local.`;
  if (!config.lenient) throw new Error(problem);
  if (!warned.has(kind)) { warned.add(kind); console.warn(`${problem} Using the free stand-in for now.`); }
  return fake();
}

export const chatModel = (config: AiConfig) => pick<ChatModel>('chat', config.chatProvider, config.chatModel, chat, () => new FakeChat(), config);
export const imageModel = (config: AiConfig) => pick<ImageModel>('image', config.imageProvider, config.imageModel, image, () => new FakeImages(), config);
export const hearingModel = (config: AiConfig) => pick<HearingModel>('hearing', config.hearProvider, config.hearModel, hearing, () => new FakeHearing(), config);
export const voiceModel = (config: AiConfig) => pick<VoiceModel>('voice', config.voiceProvider, config.voiceModel, voice, () => new FakeVoice(), config);
