import { useEffect, useRef, useState } from 'react';
import { hear, reasonOf, speak, SPEECH_RATE, type ChatMessage } from './data';

/** `waiting` is the gap while the reply is written; `resting` is the mic closed until a tap or the next thing to say. */
export type Phase = 'resting' | 'listening' | 'hearing' | 'waiting' | 'speaking';
export type VoiceProblem = '' | 'mic' | 'voice' | 'heard';

const STEP_MS = 50;
const SPEECH_MS = 200;
const QUIET_MS = 1400;
const GIVE_UP_MS = 12_000;
const LONGEST_MS = 60_000;

export const canTalk = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined' && typeof AudioContext !== 'undefined';

let sound: AudioContext | null = null;
let unlocked = false;
/** Call inside a tap: a phone only lets a page speak if a tap started its sound. */
export function unlockSound(): void {
  if (!canTalk) return;
  sound ??= new AudioContext();
  void sound.resume();
  unlocked = true;
}

/** Records until the speaker goes quiet; null when nobody spoke or the step was cancelled. */
function record(context: AudioContext, stream: MediaStream, signal: AbortSignal): Promise<Blob | null> {
  return new Promise((resolve) => {
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const began = performance.now();
    let room = 0;
    let ticks = 0;
    let loud = 0;
    let quiet = 0;
    let spoke = false;
    let keep = false;
    const finish = (kept: boolean) => {
      keep = kept;
      clearInterval(timer);
      source.disconnect();
      if (recorder.state === 'inactive') resolve(null); else recorder.stop();
    };
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const level = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
      const passed = performance.now() - began;
      // The first moments measure the room, so a noisy one does not count as talking.
      if (passed < 300) { room += level; ticks += 1; return; }
      const threshold = Math.min(0.05, Math.max(0.012, (room / Math.max(1, ticks)) * 3));
      if (level > threshold) { loud += STEP_MS; quiet = 0; if (loud >= SPEECH_MS) spoke = true; }
      else if (spoke) { quiet += STEP_MS; if (quiet >= QUIET_MS) finish(true); }
      else loud = 0;
      if (!spoke && passed >= GIVE_UP_MS) finish(false);
      else if (passed >= LONGEST_MS) finish(spoke);
    }, STEP_MS);
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.onstop = () => resolve(keep ? new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || 'audio/webm' }) : null);
    signal.addEventListener('abort', () => finish(false), { once: true });
    recorder.start();
  });
}

/** Starts fetching a sound at once and lets it be played from the start while the rest is still arriving. */
function fetched(source: AsyncIterable<Float32Array>): AsyncIterable<Float32Array> {
  const pieces: Float32Array[] = [];
  let done = false;
  let wake = () => {};
  void (async () => {
    try { for await (const piece of source) { pieces.push(piece); wake(); } }
    catch { /* what arrived is still played */ }
    done = true;
    wake();
  })();
  return {
    async *[Symbol.asyncIterator]() {
      for (let index = 0; ; index++) {
        while (index >= pieces.length && !done) await new Promise<void>((resolve) => { wake = resolve; });
        if (index >= pieces.length) return;
        yield pieces[index];
      }
    },
  };
}

/** Plays each piece right after the one before, and returns when the last has been heard. */
async function play(context: AudioContext, sound: AsyncIterable<Float32Array>, signal: AbortSignal): Promise<void> {
  const playing = new Set<AudioBufferSourceNode>();
  signal.addEventListener('abort', () => playing.forEach((source) => source.stop()), { once: true });
  let until = 0;
  for await (const piece of sound) {
    if (signal.aborted) return;
    const buffer = context.createBuffer(1, piece.length, SPEECH_RATE);
    buffer.getChannelData(0).set(piece);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => playing.delete(source);
    // A little held back at the start, so the second piece is there before the first runs out.
    until = Math.max(until, context.currentTime + (until ? 0.05 : 0.2));
    source.start(until);
    until += buffer.duration;
    playing.add(source);
  }
  while (!signal.aborted && context.currentTime < until) await new Promise((resolve) => setTimeout(resolve, 50));
}

/**
 * Making a book by talking: new pages are read aloud with the book turned to them, the reply is spoken, the mic opens and
 * closes by itself, and what was said is sent. With nobody talking the mic rests until a tap or the next thing to say.
 */
export function useTalk({ book, messages, busy, failed, send, show }: {
  book: string; messages: ChatMessage[]; busy: boolean; failed: boolean; send(text: string): void; show(spread: string): void;
}) {
  const [phase, setPhase] = useState<Phase>('resting');
  const [problem, setProblem] = useState<VoiceProblem>('');
  const [reading, setReading] = useState<string | null>(null);
  const last = messages.at(-1);
  const step = useRef<AbortController | null>(null);
  const spoken = useRef(last?.id);
  const now = useRef({ send, show });
  now.current = { send, show };

  function begin(next: Phase): AbortSignal {
    step.current?.abort();
    step.current = new AbortController();
    setReading(null);
    setPhase(next);
    return step.current.signal;
  }
  function rest(why: VoiceProblem = '') {
    begin('resting');
    setProblem(why);
  }

  async function listen() {
    const signal = begin('listening');
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (signal.aborted) return;
      const recording = await record(sound!, stream, signal);
      stream.getTracks().forEach((track) => track.stop());
      if (signal.aborted) return;
      if (!recording) return rest();
      setPhase('hearing');
      const text = (await hear(book, recording)).trim();
      if (signal.aborted) return;
      if (!text) return void listen();
      setPhase('waiting');
      now.current.send(text);
    } catch (error) {
      if (!signal.aborted) rest(!stream ? 'mic' : reasonOf(error) === 'voice' ? 'voice' : 'heard');
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
    }
  }

  async function say(message: ChatMessage, withPages: boolean) {
    const signal = begin('speaking');
    spoken.current = message.id;
    // Asked for together, so there is no gap between one page and the next.
    const pages = (withPages ? message.read ?? [] : []).map((spread) => ({ spread, sound: fetched(speak(book, { spread })) }));
    const reply = fetched(speak(book, { message: message.id }));
    if (pages.length) setReading(pages[0].spread);
    try {
      for (const { spread, sound: page } of pages) {
        now.current.show(spread);
        setReading(spread);
        await play(sound!, page, signal);
        if (signal.aborted) return;
      }
      setReading(null);
      await play(sound!, reply, signal);
    } catch { /* unheard, the reply is still on the screen */ }
    if (!signal.aborted) void listen();
  }

  /** The one big button: start talking, cut the reading short to answer, or close the mic. */
  function tap() {
    unlockSound();
    setProblem('');
    if (phase === 'listening') rest();
    else if (phase === 'resting' || phase === 'speaking') void listen();
  }

  useEffect(() => {
    if (busy) { if (phase !== 'waiting') begin('waiting'); return; }
    if (phase === 'hearing' || phase === 'speaking') return;
    const fresh = last?.role === 'assistant' && last.id !== spoken.current;
    if (fresh && !unlocked) { spoken.current = last.id; return; }
    if (fresh) void say(last, true);
    else if (phase === 'waiting' && (failed || last?.role === 'assistant')) rest();
  }, [phase, busy, failed, last?.id]);

  useEffect(() => {
    if (unlocked && !busy) {
      if (last?.role === 'assistant') void say(last, false); else void listen();
    }
    return () => step.current?.abort();
  }, []);

  return { phase, problem, reading, tap };
}
