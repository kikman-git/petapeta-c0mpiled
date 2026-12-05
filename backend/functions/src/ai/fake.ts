import sharp from 'sharp';
import type { ChatModel, ChatReply, ChatRequest, HearingModel, HearRequest, ImageModel, Painting, PaintRequest, Speech, VoiceModel } from './types';
import { SPEECH_RATE, textOf } from './types';

// Stand-ins that cost nothing: `fake` as a provider name, or the emulator's fallback when a key is missing.

export class FakeChat implements ChatModel {
  readonly id = 'fake-chat';
  async reply(request: ChatRequest): Promise<ChatReply> {
    const last = [...request.messages].reverse().find(message => message.role === 'user');
    const text = `(no chat model set) You said: ${last ? textOf(last).slice(-200) : ''}`;
    request.onText?.(text);
    return { message: { role: 'assistant', content: [{ type: 'text', text }] }, stop: 'end', usage: { input: 0, output: 0 } };
  }
}

const PALETTES = [['#f3d9b1', '#c98d5b', '#7c5a3c'], ['#cfe3d4', '#7fa98b', '#3f6b57'], ['#d5dcf0', '#8b9bd0', '#44518f'], ['#f6d3d0', '#d98880', '#8d4a45'], ['#efe6b8', '#cbb85a', '#7d6f2a']];

/** A soft placeholder scene, different per prompt, so layout and flow can be judged without paying for pictures. */
export class FakeImages implements ImageModel {
  readonly id = 'fake-image';
  async paint(request: PaintRequest): Promise<Painting> {
    let seed = 0;
    for (const char of request.prompt) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
    await new Promise(resolve => setTimeout(resolve, 1500 + (seed % 2500)));
    return { png: await placeholder(request.prompt, request.shape), usage: { input: 0, output: 0 } };
  }
}

export async function placeholder(prompt: string, shape: PaintRequest['shape']): Promise<Buffer> {
  const width = shape === 'wide' ? 1500 : shape === 'tall' ? 1000 : 1200;
  const height = shape === 'tall' ? 1500 : shape === 'wide' ? 1000 : 1200;
  let seed = 0;
  for (const char of prompt) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  const [sky, mid, dark] = PALETTES[seed % PALETTES.length];
  const sun = 120 + (seed % 5) * 60;
  const hero = width * (0.3 + ((seed >> 4) % 40) / 100);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="${sky}"/>
    <circle cx="${width - sun * 1.6}" cy="${sun + 60}" r="${sun * 0.55}" fill="#fff6dc" opacity=".9"/>
    <path d="M0 ${height * 0.68} Q ${width * 0.3} ${height * 0.52} ${width * 0.6} ${height * 0.66} T ${width} ${height * 0.6} V ${height} H0Z" fill="${mid}"/>
    <path d="M0 ${height * 0.82} Q ${width * 0.4} ${height * 0.7} ${width} ${height * 0.84} V ${height} H0Z" fill="${dark}" opacity=".55"/>
    <g transform="translate(${hero} ${height * 0.6})" fill="${dark}">
      <ellipse cx="0" cy="40" rx="70" ry="86"/><circle cx="0" cy="-70" r="62"/><circle cx="-46" cy="-122" r="22"/><circle cx="46" cy="-122" r="22"/>
      <circle cx="-20" cy="-76" r="7" fill="#fff"/><circle cx="20" cy="-76" r="7" fill="#fff"/>
    </g>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export class FakeHearing implements HearingModel {
  readonly id = 'fake-hearing';
  async hear(request: HearRequest): Promise<string> { return request.lang === 'ja' ? '（マイクのテスト）' : '(mic test)'; }
}

/** A short soft tone in place of a spoken reply. */
export class FakeVoice implements VoiceModel {
  readonly id = 'fake-voice';
  async say(): Promise<Speech> {
    const samples = SPEECH_RATE * 0.6;
    const tone = Buffer.alloc(samples * 2);
    for (let i = 0; i < samples; i++) tone.writeInt16LE(Math.round(Math.sin(i / SPEECH_RATE * 2 * Math.PI * 520) * Math.sin(i / samples * Math.PI) * 6000), i * 2);
    return (async function* () { yield tone; })();
  }
}
