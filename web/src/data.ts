import { collection, doc, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import type { Book, ChatChunk, ChatMessage, Format, Point } from '../../backend/functions/src/book';
import { cloud } from './cloud/config';
import { firebase } from './cloud/firebase';

export type { Book, Card, ChatChunk, ChatMessage, Corner, Format, Look, Point, Spread } from '../../backend/functions/src/book';

// Mirrors backend/functions/src/book.ts, which the browser can only import as types.
export const LOOK_TARGETS = ['look0', 'look1', 'look2'];
export const SHEET = 'sheet';
export const COVER = 'cover';
export const BACK = 'back';
export const QUEUED = 'queued';
export const TRIMS: Record<Format, { width: number; height: number }> = { landscape: { width: 8.25, height: 6 }, portrait: { width: 7.17, height: 10.12 } };
export const KDP_PAGES = { min: 24, max: 40 };
export const VERSIONS_KEPT = 30;
export const sizeLabel = (format: Format) => ({ landscape: '20.96 × 15.24 cm', portrait: '18.2 × 25.7 cm' })[format];

/** The page shape as CSS variables for app.css: page width and height, and the text scale (unitScale in book.ts). */
export function shapeStyle(format: Format | undefined): Record<string, number> {
  const { width, height } = format ? TRIMS[format] : { width: 1, height: 1 };
  return { '--pw': width, '--ph': height, '--uk': Math.min(1, height / width) };
}

const BOOKS = 'picturebooks';
const filled = (data: Record<string, unknown>, id: string): Book =>
  ({ pictures: {}, history: {}, pending: {}, drawing: {}, errors: {}, looks: [], order: [], spreads: {}, answers: {}, ...data, id }) as unknown as Book;

/** The cover shows a page the maker chose, else its own drawing, else the first page until that drawing exists. */
export const coverRef = (book: Book): string | undefined =>
  (book.cover ? book.pictures[book.cover] : book.pictures[COVER]) ?? book.pictures[book.order[0]];

export const pictureUrl = (ref: string | undefined, size: 1024 | 256 = 1024) => (ref ? `${cloud.assetsUrl}/${ref}/${size}.webp` : undefined);

export function watchBooks(uid: string, next: (books: Book[]) => void, fail: (error: Error) => void) {
  return onSnapshot(query(collection(firebase().db, BOOKS), where('ownerId', '==', uid)),
    snapshot => next(snapshot.docs.map(row => filled(row.data(), row.id)).sort((a, b) => b.updatedAt - a.updatedAt)), fail);
}
export function watchCredits(uid: string, show: (credits: number) => void, fail: () => void) {
  let active = true;
  let revision = 0;
  const stop = onSnapshot(doc(firebase().db, 'limits', uid), { includeMetadataChanges: true }, snapshot => {
    const version = ++revision;
    const credits = snapshot.get('credits');
    if (typeof credits === 'number') {
      show(credits);
    } else if (!snapshot.metadata.fromCache) {
      void call<{ credits: number }>('walletBalance', { device: deviceId() }).then(wallet => {
        if (active && version === revision) show(wallet.credits);
      }).catch(() => { if (active && version === revision) fail(); });
    }
  }, () => { ++revision; if (active) fail(); });
  return () => { active = false; stop(); };
}

export function watchBook(id: string, next: (book: Book | null) => void, fail: (error: Error) => void) {
  return onSnapshot(doc(firebase().db, BOOKS, id), snapshot => next(snapshot.exists() ? filled(snapshot.data(), snapshot.id) : null), fail);
}
export function watchMessages(id: string, uid: string, next: (messages: ChatMessage[]) => void, fail: (error: Error) => void) {
  return onSnapshot(query(collection(firebase().db, BOOKS, id, 'messages'), where('ownerId', '==', uid), orderBy('at')),
    snapshot => next(snapshot.docs.map(row => ({ ...row.data(), id: row.id }) as ChatMessage)), fail);
}

const call = async <T>(name: string, input: unknown) => (await httpsCallable<unknown, T>(firebase().functions, name)(input)).data;
export const createBook = (lang: string, talk = false, starter?: string) => call<{ id: string }>('bookCreate', { lang, talk, ...(starter ? { starter } : {}) }).then(result => result.id);
export const saveWords = (book: string, spread: string, words: string) => call('bookWords', { book, spread, words });
export const saveCover = (book: string, field: 'title' | 'author', value: string) => call('bookCover', { book, field, value });
export const deleteBook = (book: string) => call('bookDelete', { book });
export const restoreBook = (book: string, message: string) => call('bookRestore', { book, message });
export async function downloadPrint(book: string, file: 'interior' | 'cover') {
  const { key, url } = await call<{ key: string; url: string | null }>('bookPrintLink', { book, file });
  window.location.assign(url ?? `${cloud.assetsUrl}/${key}`);
}

export async function downloadBookPdf(book: string) {
  const exportPdf = httpsCallable<{ book: string }, { key: string; name: string; url: string | null }>(
    firebase().functions, 'bookExportPdf', { timeout: 180_000 },
  );
  const { data: { key, name, url } } = await exportPdf({ book });
  if (url) {
    window.location.assign(url);
    return;
  }
  const response = await fetch(`${cloud.assetsUrl}/${key}`);
  if (!response.ok) throw new Error('Could not download the book PDF.');
  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
}

const base64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});
export const hear = async (book: string, recording: Blob) => (await call<{ text: string }>('voiceHear', { book, audio: await base64(recording), mime: recording.type })).text;
// Mirrors SPEECH_RATE in backend/functions/src/ai/types.ts.
export const SPEECH_RATE = 24_000;
const samplesOf = (base64: string): Float32Array => {
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return Float32Array.from({ length: bytes.length >> 1 }, (_, index) => view.getInt16(index * 2, true) / 32768);
};
/** A reply of the character, or the words of one spread, as sound that arrives piece by piece while it is still being made. */
export async function* speak(book: string, what: { message: string } | { spread: string }): AsyncGenerator<Float32Array> {
  const { stream, data } = await httpsCallable<unknown, { audio: string }, string>(firebase().functions, 'voiceSay', { timeout: 120_000 }).stream({ book, ...what });
  for await (const piece of stream) yield samplesOf(piece);
  const { audio } = await data;
  if (audio) yield samplesOf(audio);
}

export interface Said { book: string; text: string; pick?: string; focus?: string | null; region?: Point[]; talk?: boolean }
function deviceId(): string {
  const key = 'petapeta.device';
  try {
    const known = localStorage.getItem(key);
    if (known) return known;
    const made = crypto.randomUUID();
    localStorage.setItem(key, made);
    return made;
  } catch { return ''; }
}
export async function say(input: Said, onChunk: (chunk: ChatChunk) => void): Promise<void> {
  const { stream, data } = await httpsCallable<Said & { device: string }, { ok: true }, ChatChunk>(firebase().functions, 'bookChat', { timeout: 300_000 }).stream({ ...input, device: deviceId() });
  for await (const chunk of stream) onChunk(chunk);
  await data;
}

export const reasonOf = (error: unknown): string => ((error as { details?: { reason?: string } })?.details?.reason ?? (error as { code?: string })?.code ?? 'unknown');
