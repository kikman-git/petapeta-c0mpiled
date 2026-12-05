import { editFeedback } from './feedback';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { defineInt, defineSecret, defineString } from 'firebase-functions/params';
import { setGlobalOptions } from 'firebase-functions/v2';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall, onRequest, type CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { resolve } from 'node:path';
import { chatModel, hearingModel, imageModel, voiceModel, type AiConfig } from './ai/registry';
import { ModelError, type Message } from './ai/types';
import { LocalBlobs, PDF_KEY, R2Blobs, storePdf, type BlobStore } from './blobs';
import type { Book, ChatChunk, ChatMessage, Lang, Point } from './book';
import { countTurn, countVoice, openWallet, type Limits } from './limits';
import { randomUUID } from 'node:crypto';
import { blankSpreads, scenarios } from './scenarios';
import { bookFonts, fontOf, isBookFont } from './fonts';
import { themes } from './themes';
import { greeting, PERSONA, startCard } from './persona';
import { BOOKS, JOBS, paintJob, recoverStale } from './pictures';
import { buildBookPdf } from './print';
import { applyBookFont, pagesToRead, retype, runTurn, seenEdits, startBook, type Turn } from './storyteller';
import { pruneVersions, restorePatch, savedOf, versionsOf, type Saved } from './versions';

initializeApp();
setGlobalOptions({ region: 'asia-northeast1', maxInstances: 10 });

const chatProvider = defineString('CHAT_PROVIDER', { default: 'fake' });
const chatModelId = defineString('CHAT_MODEL', { default: '' });
const imageProvider = defineString('IMAGE_PROVIDER', { default: 'fake' });
const imageModelId = defineString('IMAGE_MODEL', { default: '' });
const hearProvider = defineString('HEAR_PROVIDER', { default: 'fake' });
const hearModelId = defineString('HEAR_MODEL', { default: '' });
const voiceProvider = defineString('VOICE_PROVIDER', { default: 'fake' });
const voiceModelId = defineString('VOICE_MODEL', { default: '' });
const voiceName = defineString('VOICE_NAME', { default: '' });
const compatibleBaseUrl = defineString('COMPATIBLE_BASE_URL', { default: '' });
const compatibleChatOptions = defineString('COMPATIBLE_CHAT_OPTIONS', { default: '' });
const compatibleKey = defineSecret('COMPATIBLE_API_KEY');
const anthropicKey = defineSecret('ANTHROPIC_API_KEY');
const aiEndpoint = defineString('AI_ENDPOINT', { default: '' });
const aiKey = defineSecret('AI_API_KEY');
const turnsPerHour = defineInt('LIMIT_TURNS_PER_HOUR', { default: 120 });
const picturesPerDay = defineInt('LIMIT_PICTURES_PER_DAY', { default: 90 });
const voicePerHour = defineInt('LIMIT_VOICE_PER_HOUR', { default: 600 });
const creditsStart = defineInt('CREDITS_START', { default: 100 });
const creditsPerPicture = defineInt('CREDITS_PER_PICTURE', { default: 4 });
const picturesTotalPerDay = defineInt('LIMIT_PICTURES_TOTAL_PER_DAY', { default: 600 });
const r2Endpoint = defineString('R2_ENDPOINT', { default: '' });
const r2Bucket = defineString('R2_BUCKET', { default: '' });
const aiSecrets = [compatibleKey, anthropicKey, aiKey];
const r2AccessKey = defineSecret('R2_ACCESS_KEY_ID');
const r2SecretKey = defineSecret('R2_SECRET_ACCESS_KEY');

const emulated = process.env.FUNCTIONS_EMULATOR === 'true';
const guard = { enforceAppCheck: !emulated };
const BUSY_MS = 180_000;
const HISTORY = 40;
const RECORDING_BYTES = 3_000_000;
const SPOKEN_CHARS = 1500;
// A fifth of a second of sound: small enough to start at once, large enough to play without seams.
const SOUND_BYTES = 9600;

// The emulator asks Secret Manager for any empty secret, so .secret.local holds "none" until a key is added.
const jsonOf = (text: string) => (text.trim() ? JSON.parse(text) as Record<string, unknown> : undefined);
const keyOf = (secret: ReturnType<typeof defineSecret>) => (secret.value() === 'none' ? '' : secret.value());
const ai = (): AiConfig => ({
  chatProvider: chatProvider.value(), chatModel: chatModelId.value(), imageProvider: imageProvider.value(), imageModel: imageModelId.value(),
  hearProvider: hearProvider.value(), hearModel: hearModelId.value(), voiceProvider: voiceProvider.value(), voiceModel: voiceModelId.value(),
  compatible: { baseUrl: compatibleBaseUrl.value(), key: keyOf(compatibleKey), chatOptions: jsonOf(compatibleChatOptions.value()) }, anthropicKey: keyOf(anthropicKey),
  gateway: { endpoint: aiEndpoint.value(), key: keyOf(aiKey) }, lenient: emulated,
});
const limits = (): Limits => ({ turnsPerHour: turnsPerHour.value(), picturesPerDay: picturesPerDay.value(), creditsStart: creditsStart.value(), creditsPerPicture: creditsPerPicture.value(), picturesTotalPerDay: picturesTotalPerDay.value() });
const localBlobs = () => new LocalBlobs(resolve(__dirname, '..', '.blobs'));
function blobs(): BlobStore {
  if (r2Endpoint.value()) return new R2Blobs(r2Bucket.value(), r2Endpoint.value(), r2AccessKey.value(), r2SecretKey.value());
  if (emulated) return localBlobs();
  throw new HttpsError('failed-precondition', 'Picture storage is not configured.');
}

function user(request: CallableRequest): string {
  const provider = request.auth?.token.firebase?.sign_in_provider ?? '';
  if (!request.auth || !['apple.com', 'google.com'].includes(provider)) throw new HttpsError('unauthenticated', 'Sign in first.');
  return request.auth.uid;
}
const bookId = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[\w-]{1,64}$/.test(value)) throw new HttpsError('invalid-argument', 'Invalid book.');
  return value;
};
async function owned(uid: string, id: string): Promise<Book> {
  const snapshot = await getFirestore().doc(`${BOOKS}/${id}`).get();
  if (!snapshot.exists || snapshot.get('ownerId') !== uid) throw new HttpsError('not-found', 'Book not found.');
  return { ...snapshot.data(), id } as Book;
}
const messagesOf = (id: string) => getFirestore().collection(`${BOOKS}/${id}/messages`);

export const walletBalance = onCall(guard, async request => {
  const uid = user(request);
  const credits = await openWallet(getFirestore(), uid, request.data?.device, limits());
  return { credits };
});

export const bookCreate = onCall(guard, async request => {
  const uid = user(request);
  const lang: Lang = request.data?.lang === 'en' ? 'en' : 'ja';
  const db = getFirestore();
  const ref = db.collection(BOOKS).doc();
  const now = Date.now();
  const book: Omit<Book, 'id'> = {
    ownerId: uid, lang, scenario: null, title: '', author: '', answers: {}, cast: '', heroNotes: '', order: [], spreads: {},
    looks: [], look: null, pictures: {}, history: {}, edits: {}, pending: {}, errors: {}, cover: null, coverNote: '', backNote: '', drawAll: false, busy: 0, createdAt: now, updatedAt: now,
    ...(request.data?.talk === true ? { talk: true } : {}),
  };
  const hello: Omit<ChatMessage, 'id'> = { ownerId: uid, role: 'assistant', text: greeting[lang], at: now, card: startCard(lang) };
  const starter = request.data?.starter;
  if (starter !== undefined) {
    if (typeof starter !== 'string') throw new HttpsError('invalid-argument', 'Invalid starting point.');
    const scenario = Object.hasOwn(scenarios, starter) ? scenarios[starter] : undefined;
    const theme = themes.find(item => item.id === starter);
    delete hello.card;
    if (scenario) {
      Object.assign(book, { scenario: starter, title: scenario.title[lang], ...blankSpreads(scenario, () => randomUUID().slice(0, 8)) });
      hello.text = scenario.questions[0].ask[lang];
    } else if (theme) {
      book.theme = theme.id;
      book.title = theme.title[lang];
      hello.text = theme.questions[0][lang];
    } else if (starter === 'own') {
      book.theme = 'own';
      hello.text = lang === 'ja' ? 'どんなお話を絵本にしたい？' : 'What story would you like to tell?';
    } else throw new HttpsError('invalid-argument', 'Unknown starting point.');
  }
  const batch = db.batch();
  batch.set(ref, book);
  batch.set(ref.collection('messages').doc(), hello);
  await batch.commit();
  return { id: ref.id };
});

interface ChatInput { device?: unknown; book?: unknown; text?: unknown; pick?: unknown; focus?: unknown; region?: unknown; talk?: unknown }

export const bookChat = onCall<ChatInput, Promise<{ ok: true }>, ChatChunk>(
  { ...guard, secrets: [...aiSecrets, r2AccessKey, r2SecretKey], memory: '1GiB', timeoutSeconds: 300 },
  async (request, response) => {
    const uid = user(request);
    const id = bookId(request.data?.book);
    const text = typeof request.data?.text === 'string' ? request.data.text.trim().slice(0, 6000) : '';
    if (!text) throw new HttpsError('invalid-argument', 'Say something first.');
    const db = getFirestore();
    const ref = db.doc(`${BOOKS}/${id}`);
    let book = await owned(uid, id);
    const opened = book;
    const talk = request.data?.talk === true;
    await openWallet(db, uid, request.data?.device, limits());
    await countTurn(db, uid, limits());
    const asked = messagesOf(id).doc();
    await db.runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      if (Date.now() - (snapshot.get('busy') ?? 0) < BUSY_MS) throw new HttpsError('aborted', 'Still answering the last message.', { reason: 'busy' });
      tx.update(ref, { busy: Date.now(), talk });
      tx.set(versionsOf(ref).doc(asked.id), { ownerId: uid, at: Date.now(), book: savedOf(snapshot.data() as Book) });
    });
    try {
      const focus = typeof request.data?.focus === 'string' && book.order.includes(request.data.focus) ? request.data.focus : null;
      const region = (Array.isArray(request.data?.region) ? request.data.region as Point[] : [])
        .filter(point => point && Number.isFinite(point.x) && Number.isFinite(point.y)).slice(0, 400)
        .map(point => ({ x: Math.min(1, Math.max(0, point.x)), y: Math.min(1, Math.max(0, point.y)) }));
      const marked = !!focus && region.length >= 3;
      const earlier = await messagesOf(id).orderBy('at', 'desc').limit(HISTORY).get();
      const question: Omit<ChatMessage, 'id'> = { ownerId: uid, role: 'user', text, at: Date.now(), restorable: true, ...(focus ? { focus } : {}), ...(marked ? { marked } : {}) };
      await asked.set(question);

      const turn: Turn = { db, uid, bookId: id, book, limits: limits(), focus, region: marked ? region : [], blobs, talk, send: chunk => { void response?.sendChunk(chunk); } };
      const previousCard = earlier.docs[0]?.get('card');
      turn.hasFontPreview = previousCard?.kind === 'font';
      const pick = typeof request.data?.pick === 'string' ? request.data.pick : '';
      const fontPick = pick.startsWith('font:') ? pick.slice(5) : null;
      if (fontPick === null && pick && !book.theme && !book.scenario && !book.order.length) {
        await startBook(turn, pick).catch(error => logger.warn('chat.pick', { error: String(error) }));
        book = turn.book;
      }
      const history: Message[] = [...earlier.docs].reverse().map(row => ({ role: row.get('role') as Message['role'], content: [{ type: 'text', text: row.get('card')?.kind === 'font' ? `${row.get('text')} [Font preview: ${row.get('card').suggested}]` : row.get('text') as string }] }));
      history.push({ role: 'user', content: [{ type: 'text', text }] });

      let said: string;
      const selected = pick && !opened.theme && turn.book.theme === pick ? themes.find(theme => theme.id === pick) : undefined;
      try {
        if (fontPick !== null) {
          if (!turn.hasFontPreview || (fontPick !== 'keep' && !isBookFont(fontPick))) throw new HttpsError('failed-precondition', 'Choose from the latest font preview.');
          if (fontPick === 'keep') {
            await applyBookFont(turn, fontOf(book.font));
            said = book.lang === 'ja' ? '今の文字のままにします。' : 'We’ll keep the current lettering.';
          } else {
            await applyBookFont(turn, fontPick);
            said = book.lang === 'ja' ? `絵本全体を${bookFonts[fontPick].name.ja}にしました。` : `The book now uses ${bookFonts[fontPick].name.en} lettering.`;
          }
          turn.send({ type: 'text', delta: said });
        } else if (selected) {
          said = selected.questions[0][turn.book.lang];
          turn.send({ type: 'text', delta: said });
        } else {
          said = await runTurn(chatModel(ai()), turn, history, response?.signal);
        }
      }
      catch (error) {
        // The maker resends it; kept, the storyteller would read the same request twice.
        await Promise.all([asked.delete(), versionsOf(ref).doc(asked.id).delete()]).catch(() => {});
        logger.error('chat.failed', { book: id, error: error instanceof Error ? error.message : String(error) });
        // 'busy' already names the maker's own unfinished turn.
        if (error instanceof ModelError) throw new HttpsError('unavailable', 'The storyteller could not answer.', { reason: error.kind === 'busy' ? 'crowded' : error.kind });
        throw error;
      }
      const fallback = turn.book.lang === 'ja' ? 'できました。本をのぞいてみてください。' : 'Done. Have a look at the book.';
      const seen = book.edits ?? {};
      if (Object.keys(seen).length) {
        await db.runTransaction(async tx => {
          const patch = seenEdits((await tx.get(ref)).get('edits'), seen);
          if (Object.keys(patch).length) tx.update(ref, patch);
        }).catch(error => logger.warn('chat.edits', { error: String(error) }));
      }
      const answer: Omit<ChatMessage, 'id'> = {
        ownerId: uid, role: 'assistant', text: said || fallback, at: Date.now(),
        ...(turn.card ? { card: turn.card } : {}), ...(turn.replies ? { replies: turn.replies } : {}),
      };
      const read = talk ? pagesToRead(opened, turn.book, turn.read) : [];
      if (read.length) answer.read = read;
      await messagesOf(id).add(answer);
      if (!turn.providerRefusal && turn.completedEdits) {
        const priorAsk = earlier.docs.find(row => row.get('role') === 'user')?.get('text') ?? '';
        const priorReply = earlier.docs.find(row => row.get('role') === 'assistant')?.get('text') ?? '';
        const feedback = editFeedback(text, answer.text, priorAsk, priorReply, turn.completedEdits);
        if (feedback) logger.info('chat.edit_feedback', feedback);
      }
      await pruneVersions(ref).catch(error => logger.warn('chat.prune', { error: String(error) }));
      logger.info('chat.done', { book: id, theme: turn.book.theme ?? null });
      return { ok: true as const };
    } finally {
      await ref.update({ busy: 0 }).catch(() => {});
    }
  },
);

const wentBack = {
  ja: (said: string) => said ? `「${said}」の前の本にもどしました。` : '「もどす」を取り消しました。',
  en: (said: string) => said ? `The book is back to how it was before “${said}”.` : 'Your changes have been restored.',
};

/** "Back to here": the book returns to how it was just before one of the maker's messages; the book being left is saved too, so it can be undone. */
export const bookRestore = onCall(guard, async request => {
  const uid = user(request);
  const id = bookId(request.data?.book);
  const at = bookId(request.data?.message);
  const db = getFirestore();
  const ref = db.doc(`${BOOKS}/${id}`);
  const line = messagesOf(id).doc();
  await db.runTransaction(async tx => {
    const [snapshot, version, message] = await Promise.all([tx.get(ref), tx.get(versionsOf(ref).doc(at)), tx.get(messagesOf(id).doc(at))]);
    if (!snapshot.exists || snapshot.get('ownerId') !== uid) throw new HttpsError('not-found', 'Book not found.');
    if (Date.now() - (snapshot.get('busy') ?? 0) < BUSY_MS) throw new HttpsError('aborted', 'Still answering the last message.', { reason: 'busy' });
    if (!version.exists || !message.exists) throw new HttpsError('not-found', 'That point is too far back.', { reason: 'gone' });
    const book = snapshot.data() as Book;
    const text = message.get('role') === 'user' ? String(message.get('text')).replace(/\s+/g, ' ').trim() : '';
    const said = text.length > 40 ? `${text.slice(0, 40)}…` : text;
    const now = Date.now();
    tx.set(versionsOf(ref).doc(line.id), { ownerId: uid, at: now, book: savedOf(book) });
    tx.update(ref, restorePatch(book, version.get('book') as Saved));
    const note: Omit<ChatMessage, 'id'> = { ownerId: uid, role: 'assistant', text: wentBack[book.lang](said), at: now, restored: said, restorable: true };
    tx.set(line, note);
  });
  await pruneVersions(ref).catch(error => logger.warn('restore.prune', { error: String(error) }));
  return { ok: true };
});

/** The one direct edit: the maker retypes the words on a page. */
export const bookWords = onCall(guard, async request => {
  const uid = user(request);
  const id = bookId(request.data?.book);
  const spread = String(request.data?.spread ?? '');
  const words = typeof request.data?.words === 'string' ? request.data.words.trim() : '';
  if (!words || words.length > 400) throw new HttpsError('invalid-argument', 'Up to 400 characters on a page.');
  const db = getFirestore();
  const ref = db.doc(`${BOOKS}/${id}`);
  await db.runTransaction(async tx => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists || snapshot.get('ownerId') !== uid) throw new HttpsError('not-found', 'Book not found.');
    const patch = retype(snapshot.data() as Book, spread, words);
    if (patch) tx.update(ref, patch);
  });
  return { ok: true };
});

/** The maker retypes the title or the author name on the cover. */
export const bookCover = onCall(guard, async request => {
  const uid = user(request);
  const id = bookId(request.data?.book);
  const field = request.data?.field;
  const lines = typeof request.data?.value === 'string' ? request.data.value.split('\n').map((line: string) => line.trim()).filter(Boolean) : [];
  const value = lines.join(field === 'title' ? '\n' : ' ');
  const max = field === 'title' ? 60 : field === 'author' ? 40 : 0;
  if (!max || !value || value.length > max || lines.length > 3) throw new HttpsError('invalid-argument', 'A title of up to 60 characters on up to three lines, or an author name of up to 40.');
  await owned(uid, id);
  await getFirestore().doc(`${BOOKS}/${id}`).update({ [field]: value, updatedAt: Date.now() });
  return { ok: true };
});

const pdfName = (title: string, suffix = '') =>
  `${Array.from(title.replace(/\s+/g, ' ').replace(/[\\/:*?"<>|]/g, '').trim()).slice(0, 40).join('') || 'book'}${suffix}.pdf`;

export const bookExportPdf = onCall({
  ...guard, secrets: [r2AccessKey, r2SecretKey], memory: '1GiB', concurrency: 1, timeoutSeconds: 180,
}, async request => {
  const uid = user(request);
  const book = await owned(uid, bookId(request.data?.book));
  if (!book.order?.length || !book.order.every(id => book.pictures?.[id])) {
    throw new HttpsError('failed-precondition', 'The book is still missing illustrations.');
  }
  const storage = blobs();
  const name = pdfName(book.title);
  const key = await storePdf(storage, await buildBookPdf(book, storage));
  return { key, name, url: (await storage.link?.(key, name)) ?? null };
});

export const bookPrintLink = onCall({ ...guard, secrets: [r2AccessKey, r2SecretKey] }, async request => {
  const uid = user(request);
  const book = await owned(uid, bookId(request.data?.book));
  const file = request.data?.file === 'cover' ? 'cover' : 'interior';
  const key = book.print?.[file];
  if (!key || !PDF_KEY.test(key)) throw new HttpsError('not-found', 'No print files yet.');
  const name = pdfName(book.title, `-${file}`);
  return { key, url: (await blobs().link?.(key, name)) ?? null };
});

/** Hands-free: what the maker just said into the mic, as words for the chat. */
export const voiceHear = onCall({ ...guard, secrets: aiSecrets, timeoutSeconds: 60 }, async request => {
  const uid = user(request);
  const book = await owned(uid, bookId(request.data?.book));
  const mime = typeof request.data?.mime === 'string' ? request.data.mime.split(';')[0].trim() : '';
  const audio = typeof request.data?.audio === 'string' ? Buffer.from(request.data.audio, 'base64') : Buffer.alloc(0);
  if (!/^audio\/(webm|mp4|ogg|wav|mpeg)$/.test(mime) || !audio.length || audio.length > RECORDING_BYTES) throw new HttpsError('invalid-argument', 'A recording of up to a minute.');
  await countVoice(getFirestore(), uid, voicePerHour.value());
  try { return { text: (await hearingModel(ai()).hear({ audio, mime, lang: book.lang })).slice(0, 6000) }; }
  catch (error) {
    logger.error('voice.hear', { book: book.id, error: error instanceof Error ? error.message : String(error) });
    throw new HttpsError('unavailable', 'The recording could not be heard.');
  }
});

/** Hands-free: one of the character's replies, or the words of one spread, read aloud. The sound is sent as it is made, in base64 pieces of whole samples. */
export const voiceSay = onCall<{ book?: unknown; message?: unknown; spread?: unknown }, Promise<{ audio: string }>, string>({ ...guard, secrets: aiSecrets, timeoutSeconds: 120 }, async (request, response) => {
  const uid = user(request);
  const id = bookId(request.data?.book);
  const asked = request.data?.spread === undefined ? messagesOf(id).doc(bookId(request.data?.message)).get() : null;
  const [book, message] = await Promise.all([owned(uid, id), asked, countVoice(getFirestore(), uid, voicePerHour.value())]);
  // Only words already in the book or its chat are read, never text from the request.
  const said = message ? (message.get('role') === 'assistant' ? String(message.get('text') ?? '') : '') : book.spreads?.[String(request.data?.spread)]?.words ?? '';
  const text = said.replace(/\s+/g, ' ').trim().slice(0, SPOKEN_CHARS);
  if (!text) throw new HttpsError('not-found', 'Nothing to read aloud.');
  try {
    const spoken = await voiceModel(ai()).say({ text, voice: voiceName.value(), manner: `You are ${PERSONA.is}. Speak ${PERSONA.speaks}.` });
    const whole: Buffer[] = [];
    let held: Buffer = Buffer.alloc(0);
    // The first piece is longer so playback does not run dry while the rest is made.
    let wanted = SOUND_BYTES * 3;
    const pass = async (bytes: Buffer) => { if (request.acceptsStreaming && response) await response.sendChunk(bytes.toString('base64')); else whole.push(bytes); };
    for await (const chunk of spoken) {
      held = Buffer.concat([held, chunk]);
      if (held.length < wanted) continue;
      wanted = SOUND_BYTES;
      const even = held.length - (held.length % 2);
      await pass(held.subarray(0, even));
      held = held.subarray(even);
    }
    if (held.length) await pass(held);
    return { audio: Buffer.concat(whole).toString('base64') };
  } catch (error) {
    logger.error('voice.say', { book: book.id, error: error instanceof Error ? error.message : String(error) });
    throw new HttpsError('unavailable', 'The reply could not be read aloud.');
  }
});

export const bookDelete = onCall(guard, async request => {
  const uid = user(request);
  const id = bookId(request.data?.book);
  const ref = getFirestore().doc(`${BOOKS}/${id}`);
  const snapshot = await ref.get();
  // A repeated click lands after the first one finished: the book is already gone.
  if (!snapshot.exists) return { ok: true };
  if (snapshot.get('ownerId') !== uid) throw new HttpsError('not-found', 'Book not found.');
  await getFirestore().recursiveDelete(ref);
  return { ok: true };
});

export const picturePaint = onDocumentCreated(
  { document: `${JOBS}/{job}`, secrets: [...aiSecrets, r2AccessKey, r2SecretKey], memory: '1GiB', timeoutSeconds: 540, retry: true, concurrency: 2, maxInstances: 4 },
  event => paintJob(getFirestore(), event.params.job, imageModel(ai()), blobs()),
);

export const pictureRecover = onSchedule('every 15 minutes', () => recoverStale(getFirestore()));

// Exported only in the emulator, where it stands in for the assets domain; deployed projects serve pictures from the Worker.
export const localBlob = emulated ? onRequest(async (request, response) => {
  response.set('Access-Control-Allow-Origin', '*');
  const found = request.method === 'GET' ? await localBlobs().serve(request.path.replace(/^\/localBlob/, '')) : null;
  if (!found) { response.status(404).end(); return; }
  response.set('Content-Type', found.mime).set('Cache-Control', found.cache).status(200).send(found.bytes);
}) : undefined;
