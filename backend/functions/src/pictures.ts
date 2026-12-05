import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { HttpsError } from 'firebase-functions/v2/https';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { ModelError, type ImageModel } from './ai/types';
import { masterKey, REF, storePicture, type BlobStore } from './blobs';
import { BACK, COVER, LOOK_TARGETS, pageRatio, phrases, SHEET, shapeFor, unitScale, visibleOf, type Book, type Corner, type Format, type Point, type Shape } from './book';
import { countPictures, refundPictures, type Limits } from './limits';
import { lookOf } from './looks';
import { drawn } from './persona';
import { castText, fill, scenarios, slotsOf } from './scenarios';

export const BOOKS = 'picturebooks';
export const JOBS = 'pictureJobs';
/** A page waiting for the character sheet before its own job exists. */
export const QUEUED = 'queued';

export type Kind = 'look' | 'sheet' | 'page' | 'cover' | 'back' | 'change' | 'fix';
/** `withCover`: the maker explicitly chose the current front cover (e.g. one they already corrected) as a reference for the hero. */
export interface PictureRequest { target: string; kind: Kind; instruction?: string; points?: Point[]; withCover?: boolean }
interface Job extends PictureRequest {
  uid: string; book: string; prompt: string; refs: string[]; shape: Shape;
  /** The part of the picture the book shows; absent on jobs made before books had formats. */
  visible?: Point;
  status: 'queued' | 'working' | 'done' | 'failed'; createdAt: number; started?: number;
}

/** Rough drawing time in ms for the progress shown to the maker; tune it to your image model. */
export const takesFor = (_kind: Kind, _shape: Shape) => 60_000;

export const RULES = 'A picture-book illustration. No text anywhere in the picture.';
const OVERLAY = 'Do not draw any text or text boxes.';
const ONCE = 'The attached image is the character sheet: keep the characters consistent with it.';
/** The card a wide spread's words sit on, as fractions of the visible picture; mirrors the wide `.words` rules in web/src/app.css and sizeOf and useFit in BookView.tsx. */
export function wordsBox(words: string, lang: string, format?: Format): { width: number; height: number; lines: number } {
  // Measured in the book's unit (--u): a hundredth of the spread's width, times unitScale.
  const scale = unitScale(format);
  const widest = 46 / scale;
  const tall = 100 / scale / (pageRatio(format) * 2);
  const room = widest - 8;
  const length = words.length / (lang === 'en' ? 2.2 : 1);
  const font = length <= 64 ? 2.3 : length <= 120 ? 1.75 : 1.42;
  // Klee One sets kana and kanji an em wide and Latin letters about half that; .02em is the letter-spacing.
  const widthOf = (text: string) => [...text].reduce((sum, char) => sum + (char > '\u00ff' ? 1.02 : 0.56), 0) * font;
  let lines = 0;
  let longest = 0;
  for (const paragraph of words.split('\n')) {
    let line = 0;
    for (const phrase of phrases(paragraph)) {
      const width = widthOf(phrase);
      if (line && line + width > room) { lines++; longest = Math.max(longest, line); line = 0; }
      if (width > room) { lines += Math.ceil(width / room) - 1; longest = room; line = width % room; }
      else line += width;
    }
    lines++;
    longest = Math.max(longest, line);
  }
  return { width: Math.min(widest, longest + 8) * scale / 100, height: Math.min(tall, lines * font * 1.85 + 6.8) / tall, lines };
}

const CORNERS: Record<Corner, string> = { 'top-left': 'upper left', 'top-right': 'upper right', 'bottom-left': 'lower left', 'bottom-right': 'lower right' };

/** With `only`, just those cast lines ("HERO: ..."), so a character who is not in the scene is not even described. */
function castOf(book: Book, only?: string[]): string {
  const lines = castText(book).split('\n').filter(line => !only || only.some(label => line.startsWith(`${label}:`)));
  const withHero = !only || only.includes('HERO');
  const hero = withHero && book.heroNotes ? `HERO DETAILS: ${book.heroNotes}` : '';
  return [...lines, hero, withHero ? headcount(book.heroPeople) : ''].filter(Boolean).join('\n');
}

function headcount(people: number | undefined): string {
  if (!Number.isInteger(people) || !people || people < 1) return '';
  const count = `${people} ${people === 1 ? 'person' : 'people'}`;
  return `HERO HEADCOUNT: the hero is exactly ${count}. Wherever the hero appears, draw exactly ${count} of them: no more, no fewer, and no extra relatives or bystanders added to the group. Animals are not part of this count; draw an animal only if the cast names one.`;
}
const whoLine = (only: string[]) => `WHO IS IN THIS PICTURE: only ${only.join(' and ')} from the cast. No other character from the character sheet appears.`;

/** The cast a spread allows; a scenario page reads its scene, so books made before a label changed still match. */
export function castFor(book: Book, spread: Book['spreads'][string]): string[] | undefined {
  if (spread.custom) return undefined;
  const scene = book.scenario && spread.scene ? scenarios[book.scenario]?.scenes.find(item => item.id === spread.scene) : undefined;
  return scene?.cast ?? (spread.cast?.length ? spread.cast : undefined);
}

/** The scenario's own cover and back drawings, for books whose notes were never filled in. */
function coverScene(book: Book, side: 'cover' | 'back'): { note: string; only?: string[] } {
  const own = side === 'cover' ? book.coverNote : book.backNote;
  const scenario = book.scenario ? scenarios[book.scenario] : undefined;
  if (!scenario) return { note: own };
  const authors = fill(side === 'cover' ? scenario.cover : scenario.back, slotsOf(scenario, book));
  const note = own || authors;
  return { note, only: side === 'cover' && note === authors ? scenario.coverCast : undefined };
}
const storyOf = (book: Book) => book.order.map((id, index) => `${index + 1}. ${book.spreads[id].words.replace(/\s+/g, ' ')}`).join('\n').slice(0, 8000);

/** Where a point on the shown part of a picture falls on the whole picture, which the book crops to fit its pages. */
export const toPicture = (point: Point, visible: Point): Point =>
  ({ x: (1 - visible.x) / 2 + point.x * visible.x, y: (1 - visible.y) / 2 + point.y * visible.y });

/** What a book made before formats showed of a picture: a square page, or a 2:1 spread. */
const legacyVisible = (shape: Shape) => visibleOf(shape, shape === 'wide' ? 2 : 1);

const trimmedEdges = (visible: Point) => [
  visible.y < 0.97 && `The top and bottom ${Math.round((1 - visible.y) * 50)}% are each trimmed off in print`,
  visible.x < 0.97 && `The left and right ${Math.round((1 - visible.x) * 50)}% are each trimmed off in print`,
].filter(Boolean).map(line => `${line}, so keep everything important inside the rest.`).join(' ');

/** The exact area the printed words cover, so the illustrator keeps characters out of all of it, not just a corner. */
function wordsArea(spread: Book['spreads'][string], lang: string, format: Format | undefined, visible: Point): string {
  const corner = spread.wordsAt ?? 'top-left';
  const box = wordsBox(spread.words || 'x'.repeat(60), lang, format);
  const far = toPicture({ x: box.width, y: box.height }, visible);
  const across = Math.round(far.x * 100);
  const down = Math.round(far.y * 100);
  const top = corner.startsWith('top');
  const where = `The story text is printed over the ${CORNERS[corner]} of the picture, covering ${across}% of the width from the ${corner.endsWith('left') ? 'left' : 'right'} edge and ${down}% of the height from the ${top ? 'top' : 'bottom'} edge`;
  return `${where}. Keep that area calm and empty.`;
}

const SHAPE_WORDS: Record<Shape, string> = { square: 'a square picture', wide: 'a landscape picture (wider than tall)', tall: 'a portrait picture (taller than wide)' };

/** The shape to paint a book picture in and how much of it the page shows. */
function frameOf(book: Book, across: boolean): { shape: Shape; visible: Point } {
  const shape = shapeFor(book.format, across);
  return { shape, visible: book.format ? visibleOf(shape, pageRatio(book.format) * (across ? 2 : 1)) : legacyVisible(shape) };
}

export function plan(book: Book, request: PictureRequest): { prompt: string; refs: string[]; shape: Shape; visible: Point } {
  const { target, kind } = request;
  const instruction = request.instruction?.trim();
  const lookIndex = kind === 'look' ? LOOK_TARGETS.indexOf(target as typeof LOOK_TARGETS[number]) : book.look ?? -1;
  const look = lookOf(book.looks[lookIndex]?.id);
  if (!look) throw new HttpsError('failed-precondition', 'Choose a look first.');
  const style = `ART STYLE: ${look.prompt}`;
  const cast = `CAST:\n${castOf(book)}`;
  const current = book.pictures[target];
  const chosenCover = request.withCover ? book.pictures[book.cover || COVER] : undefined;
  if (request.withCover && !chosenCover) throw new HttpsError('failed-precondition', 'The front cover has no picture to use as a reference.');
  const coverLine = 'The last attached image is the front cover the maker chose as the reference: draw the hero as they appear there.';

  if (kind === 'look') {
    const redo = !!(instruction && current && !chosenCover);
    return {
      shape: 'square', visible: { x: 1, y: 1 }, refs: [...(redo ? [current] : []), ...(chosenCover ? [chosenCover] : [])],
      prompt: [RULES, style, book.heroPeople && book.heroPeople > 1 ? 'Draw the group together on a plain background.' : 'Draw the hero alone on a plain background.', cast,
        instruction && (redo ? `The ${chosenCover ? 'first ' : ''}attached image is the current hero. Apply this change: ${instruction}` : `Requested by the maker: ${instruction}`),
        chosenCover && coverLine].filter(Boolean).join('\n\n'),
    };
  }
  if (kind === 'sheet') {
    const hero = book.pictures[LOOK_TARGETS[lookIndex]];
    if (!hero) throw new HttpsError('failed-precondition', 'The hero is not drawn yet.');
    return {
      shape: 'wide', visible: { x: 1, y: 1 }, refs: [hero, ...(chosenCover ? [chosenCover] : [])],
      prompt: [RULES, style, `A character sheet of the whole cast. The hero looks like the ${chosenCover ? 'first ' : ''}attached picture.`, cast, chosenCover && coverLine].filter(Boolean).join('\n\n'),
    };
  }
  const sheet = book.pictures[SHEET];
  if (!sheet) throw new HttpsError('failed-precondition', 'The characters are not drawn yet.');
  const page = frameOf(book, false);
  if (kind === 'cover') {
    const redo = instruction && current;
    const cover = coverScene(book, 'cover');
    return {
      ...page, refs: redo ? [current, sheet] : [sheet],
      prompt: [RULES, style, redo
        ? `The attached images are the current cover and the character sheet. Apply this change: ${instruction}\n${OVERLAY}`
        : `The front cover of "${book.title}". ${ONCE}`,
      `SCENE: ${cover.note || 'The hero in a moment from the story.'}`,
      !redo && cover.only && whoLine(cover.only),
      `COMPOSITION: ${SHAPE_WORDS[page.shape]}. ${trimmedEdges(page.visible)} Keep the top centre quiet for the title and the bottom centre quiet for the author credit. Carry the scene’s background naturally through both areas, with faces, hands and ornaments clear of the lettering.`.trim(),
      `CAST:\n${castOf(book, redo ? undefined : cover.only)}`, !redo && instruction && `Requested by the maker: ${instruction}`, `THE STORY, for context:\n${storyOf(book)}`].filter(Boolean).join('\n\n'),
    };
  }
  if (kind === 'back') {
    const redo = instruction && current;
    return {
      ...page, refs: redo ? [current, sheet] : [sheet],
      prompt: [RULES, style, redo
        ? `The attached images are the current back cover and the character sheet. Apply this change: ${instruction}\n${OVERLAY}`
        : `A small closing picture for the back cover of "${book.title}". ${ONCE}`,
      `SCENE: ${coverScene(book, 'back').note || 'A small image from the end of the story.'}`,
      `COMPOSITION: ${SHAPE_WORDS[page.shape]}, a small vignette on a plain background.`,
      cast, !redo && instruction && `Requested by the maker: ${instruction}`, `THE STORY, for context:\n${storyOf(book)}`].filter(Boolean).join('\n\n'),
    };
  }
  const spread = book.spreads[target];
  if (!spread) throw new HttpsError('invalid-argument', 'Unknown page.');
  const across = spread.layout === 'wide';
  const { shape, visible } = across ? frameOf(book, true) : page;
  const composition = across
    ? `COMPOSITION: a wide picture across two pages. ${trimmedEdges(visible)} ${wordsArea(spread, book.lang, book.format, visible)}`
    : `COMPOSITION: ${SHAPE_WORDS[shape]}. ${trimmedEdges(visible)}`.trim();
  const only = castFor(book, spread);
  const scene = [`SCENE: ${spread.note}`, spread.direction && `ART DIRECTION: ${spread.direction}`, only && whoLine(only)].filter(Boolean).join('\n');
  const pageCast = `CAST:\n${castOf(book, only)}`;
  if (kind === 'page') {
    return {
      shape, visible, refs: [sheet],
      prompt: [RULES, style, `Illustrate this scene. ${ONCE}`, scene, composition, pageCast,
        instruction && `Requested by the maker: ${instruction}\n${OVERLAY}`, `THE STORY, for context:\n${storyOf(book)}`].filter(Boolean).join('\n\n'),
    };
  }
  if (!current) throw new HttpsError('failed-precondition', 'This page has no picture yet.');
  if (!instruction) throw new HttpsError('invalid-argument', 'Say what to change.');
  if (kind === 'change') {
    return {
      shape, visible, refs: [current, sheet],
      prompt: [RULES, style, `The attached images are the current picture and the character sheet. Apply this change: ${instruction}`, OVERLAY, scene, composition, pageCast].join('\n\n'),
    };
  }
  const points = (request.points ?? []).map(point => toPicture(point, visible));
  if (points.length < 3) throw new HttpsError('invalid-argument', 'Circle the spot first.');
  const percent = (values: number[]) => `${Math.round(Math.min(...values) * 100)}% to ${Math.round(Math.max(...values) * 100)}%`;
  return {
    shape, visible, refs: [current, sheet],
    prompt: [RULES, style, `The attached images are the current picture and the character sheet. Change only the area from ${percent(points.map(p => p.x))} of the width and ${percent(points.map(p => p.y))} of the height: ${instruction}`, OVERLAY, cast].join('\n\n'),
  };
}

function validPoints(points: unknown): Point[] {
  if (points == null) return [];
  if (!Array.isArray(points) || points.length > 400 || !points.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)) {
    throw new HttpsError('invalid-argument', 'The circled spot is not valid.');
  }
  return points.map(p => ({ x: p.x, y: p.y }));
}

/** Orders pictures in one step: either every job is created and counted, or none is. */
export async function orderPictures(db: Firestore, uid: string, bookId: string, requests: PictureRequest[], limits: Limits | null, also: Record<string, unknown> = {}, waiting: string[] = []): Promise<void> {
  const bookRef = db.doc(`${BOOKS}/${bookId}`);
  await db.runTransaction(async tx => {
    const snapshot = await tx.get(bookRef);
    const book = { ...snapshot.data(), ...also, id: bookId } as Book;
    if (!snapshot.exists || book.ownerId !== uid) throw new HttpsError('permission-denied', 'Book unavailable.');
    if (limits) await countPictures(tx, db, uid, requests.length + waiting.length, limits);
    const patch: Record<string, unknown> = { ...also, updatedAt: Date.now() };
    for (const request of requests) {
      const pending = snapshot.get(`pending.${request.target}`);
      if (pending && pending !== QUEUED) throw new HttpsError('already-exists', 'That picture is still being drawn.', { reason: 'drawing' });
      const jobId = randomUUID();
      const job: Job = { ...request, points: validPoints(request.points), instruction: (request.instruction ?? '').slice(0, 1500), uid, book: bookId, ...plan(book, request), status: 'queued', createdAt: Date.now() };
      if (job.refs.some(ref => !REF.test(ref))) throw new HttpsError('invalid-argument', 'Invalid reference.');
      tx.create(db.doc(`${JOBS}/${jobId}`), job);
      patch[`pending.${request.target}`] = jobId;
      patch[`drawing.${request.target}`] = FieldValue.delete();
      patch[`errors.${request.target}`] = FieldValue.delete();
    }
    for (const target of waiting) {
      patch[`pending.${target}`] = QUEUED;
      patch[`errors.${target}`] = FieldValue.delete();
    }
    tx.update(bookRef, patch);
  });
}

/** Puts only the circled area of the edited picture back onto the original, through a soft-edged mask, so nothing else moves. */
export async function pasteRegion(original: Buffer, edited: Buffer, points: Point[]): Promise<Buffer> {
  const { width = 0, height = 0 } = await sharp(original).metadata();
  const polygon = points.map(point => `${(point.x * width).toFixed(1)},${(point.y * height).toFixed(1)}`).join(' ');
  const feather = Math.round(Math.min(width, height) * 0.012);
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><filter id="f" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="${feather}"/></filter><polygon points="${polygon}" fill="white" filter="url(#f)"/></svg>`);
  const patch = await sharp(edited).resize(width, height, { fit: 'fill' }).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  return sharp(original).composite([{ input: patch }]).png().toBuffer();
}

async function paintWithPatience(images: ImageModel, request: Parameters<ImageModel['paint']>[0]) {
  for (let attempt = 0; ; attempt++) {
    try { return await images.paint(request); }
    catch (error) {
      if (!(error instanceof ModelError) || error.kind !== 'busy' || attempt >= 3) throw error;
      await new Promise(resolve => setTimeout(resolve, 15_000 * 2 ** attempt));
    }
  }
}

export async function paintJob(db: Firestore, jobId: string, images: ImageModel, blobs: BlobStore): Promise<void> {
  const ref = db.doc(`${JOBS}/${jobId}`);
  const started = Date.now();
  const job = await db.runTransaction(async tx => {
    const data = (await tx.get(ref)).data() as Job | undefined;
    if (!data || data.status !== 'queued') return null;
    const bookRef = db.doc(`${BOOKS}/${data.book}`);
    const book = await tx.get(bookRef);
    tx.update(ref, { status: 'working', started });
    if (book.get(`pending.${data.target}`) === jobId) tx.update(bookRef, { [`drawing.${data.target}`]: { at: started, takes: takesFor(data.kind, data.shape) } });
    return data;
  });
  if (!job) return;
  let result = '';
  let failure = '';
  try {
    const references = await Promise.all(job.refs.map(item => blobs.read(masterKey(item))));
    const painting = await paintWithPatience(images, { prompt: job.prompt, references, shape: job.shape });
    const png = job.kind === 'fix' ? await pasteRegion(references[0], painting.png, (job.points ?? []).map(point => toPicture(point, job.visible ?? legacyVisible(job.shape)))) : painting.png;
    result = await storePicture(blobs, png);
    logger.info('picture.done', { job: jobId, kind: job.kind, shape: job.shape, ms: Date.now() - started, model: images.id, tokens: painting.usage });
  } catch (error) {
    failure = error instanceof ModelError && error.kind === 'refused' ? 'refused' : 'failed';
    logger.error('picture.failed', { job: jobId, kind: job.kind, error: error instanceof Error ? error.message : String(error) });
  }
  await settle(db, jobId, job, result, failure);
}

/** What the character says when this job was the last drawing under way, or null while others are still coming. */
export function finishedLine(book: Book, job: Pick<Job, 'target' | 'kind'>, failed: boolean, more = false): { text: string; read?: string[] } | null {
  const left = Object.keys(book.pending ?? {}).filter(target => target !== job.target);
  if (more || left.length) return null;
  const say = (key: keyof typeof drawn) => ({ text: drawn[key][book.lang] });
  if (failed || Object.keys(book.errors ?? {}).some(target => target !== job.target)) return say('failed');
  if (job.kind === 'look') return say(book.looks.length > 1 ? 'heroes' : 'hero');
  if (job.kind === 'sheet') return null;
  if (book.pictures[job.target]) return say('page');
  return { ...say('book'), read: book.order.filter(id => book.spreads[id]?.words) };
}

/** Writes the outcome to the book; a finished character sheet releases the pages that were waiting for it. */
export async function settle(db: Firestore, jobId: string, job: Job, result: string, failure: string): Promise<void> {
  const bookRef = db.doc(`${BOOKS}/${job.book}`);
  let release: PictureRequest[] = [];
  await db.runTransaction(async tx => {
    const jobRef = db.doc(`${JOBS}/${jobId}`);
    const [current, snapshot, refund] = await Promise.all([tx.get(jobRef), tx.get(bookRef), refundPictures(tx, db, job.uid)]);
    if (current.get('status') !== 'working') return;
    tx.update(jobRef, { status: failure ? 'failed' : 'done', prompt: FieldValue.delete() });
    if (!snapshot.exists || snapshot.get(`pending.${job.target}`) !== jobId) return;
    const book = snapshot.data() as Book;
    const patch: Record<string, unknown> = { [`pending.${job.target}`]: FieldValue.delete(), [`drawing.${job.target}`]: FieldValue.delete(), updatedAt: Date.now() };
    let failed = failure ? 1 : 0;
    if (failure) patch[`errors.${job.target}`] = failure;
    else {
      patch[`pictures.${job.target}`] = result;
      patch[`history.${job.target}`] = FieldValue.arrayUnion(result);
    }
    if (job.kind === 'sheet' && book.drawAll) {
      const waiting = [...book.order, COVER, BACK].filter(id => book.pending?.[id] === QUEUED);
      patch.drawAll = false;
      if (failure) for (const id of waiting) { patch[`pending.${id}`] = FieldValue.delete(); patch[`errors.${id}`] = failure; failed++; }
      else release = waiting.map(target => ({ target, kind: target === COVER ? 'cover' as const : target === BACK ? 'back' as const : 'page' as const }));
    }
    tx.update(bookRef, patch);
    refund(failed);
    const line = book.talk ? finishedLine(book, job, !!failure, release.length > 0) : null;
    if (line) tx.set(bookRef.collection('messages').doc(), { ownerId: job.uid, role: 'assistant', at: Date.now(), ...line });
  });
  // null: the pages were already counted when the book was ordered.
  if (release.length) await orderPictures(db, job.uid, job.book, release, null);
}

/** Jobs whose worker died, or whose start signal never arrived, are failed so the page can be asked for again. */
export async function recoverStale(db: Firestore, olderThanMs = 600_000): Promise<void> {
  const cutoff = Date.now() - olderThanMs;
  const [working, queued] = await Promise.all(['working', 'queued'].map(status => db.collection(JOBS).where('status', '==', status).get()));
  for (const row of working.docs) {
    if ((row.get('started') ?? 0) < cutoff) await settle(db, row.id, row.data() as Job, '', 'failed');
  }
  for (const row of queued.docs) {
    if ((row.get('createdAt') ?? 0) >= cutoff) continue;
    await row.ref.update({ status: 'working', started: Date.now() });
    await settle(db, row.id, row.data() as Job, '', 'failed');
  }
}
