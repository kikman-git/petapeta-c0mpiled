import { bookDate } from './bookDate';
import { bookFonts, fontOf } from './fonts';
import fontkit from '@pdf-lib/fontkit';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PDFDocument, rgb, setCharacterSpacing, type PDFFont, type PDFPage } from 'pdf-lib';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import { masterKey, type BlobStore } from './blobs';
import { BACK, COVER, LOOK_TARGETS, phrases, TRIMS, unitScale, type Book, type Format, type Spread } from './book';
import { blendOf, HAZE, HAZE_EDGE, HAZE_FADE } from './tone';

// KDP paperback, premium colour on white paper. Lengths are in inches unless named otherwise.
const DPI = 300;
const BLEED = 0.125;
const SPINE_PER_PAGE = 0.002347;
const BARCODE = { width: 2, height: 1.2, inset: 0.25 };
export const KDP_PAGES = { min: 24, max: 40 };

const PAPER = '#fffdf8';
const INK = '#353d32';
const LABELS = { ja: { author: 'さく', published: '発行' }, en: { author: 'By', published: 'Published' } };

export interface PrintFiles { interior: Buffer; cover: Buffer; pages: number; notes: string[] }
interface Fonts { regular: PDFFont; bold: PDFFont }
interface Size { width: number; height: number }
interface Box extends Size { x: number; y: number }
interface Text { font: PDFFont; size: number; spacing: number; lineHeight: number }

const pt = (inches: number) => inches * 72;
const px = (inches: number) => Math.round(inches * DPI);
const hex = (colour: string) => rgb(...([1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16) / 255) as [number, number, number]));

const widthOf = (text: string, style: Text) => style.font.widthOfTextAtSize(text, style.size) + style.spacing * [...text].length;

/** Splits a phrase wider than the line: at spaces when it has them, else between any two characters. */
function breakApart(phrase: string, room: number, style: Text): string[] {
  const pieces = phrase.includes(' ') ? phrase.split(/(?<= )/) : [...phrase];
  const lines: string[] = [];
  let line = '';
  for (const piece of pieces) {
    if (line && widthOf(line + piece, style) > room) { lines.push(line.trimEnd()); line = piece.trimStart(); }
    else line += piece;
    if (widthOf(line, style) <= room) continue;
    const clusters = [...line];
    line = '';
    for (const char of clusters) {
      if (line && widthOf(line + char, style) > room) { lines.push(line); line = ''; }
      line += char;
    }
  }
  return [...lines, line.trimEnd()];
}

function wrap(words: string, room: number, style: Text): string[] {
  const lines: string[] = [];
  for (const paragraph of words.split('\n')) {
    let line = '';
    for (const phrase of phrases(paragraph)) {
      if (widthOf(line + phrase, style) <= room) { line += phrase; continue; }
      if (line) lines.push(line);
      if (widthOf(phrase, style) <= room) { line = phrase; continue; }
      const broken = breakApart(phrase, room, style);
      lines.push(...broken.slice(0, -1));
      line = broken.at(-1) ?? '';
    }
    lines.push(line);
  }
  return lines;
}

/** Draws lines top-down from `top` (inches from the page's bottom edge), centred in `box` when `centre` is set. */
function drawLines(page: PDFPage, lines: string[], left: number, top: number, room: number, style: Text, colour: string, centre = false) {
  const size = pt(style.size);
  const full = style.font.heightAtSize(size);
  const ascent = style.font.heightAtSize(size, { descender: false });
  const lineHeight = pt(style.size * style.lineHeight);
  page.pushOperators(setCharacterSpacing(pt(style.spacing)));
  lines.forEach((line, index) => {
    if (!line) return;
    const offset = centre ? (room - widthOf(line, style)) / 2 : 0;
    const baseline = pt(top) - index * lineHeight - (lineHeight - full) / 2 - ascent;
    page.drawText(line, { x: pt(left + offset), y: baseline, size, font: style.font, color: hex(colour) });
  });
  page.pushOperators(setCharacterSpacing(0));
}

/** Shrinks the text until it fits the box; print never clips words the way the screen might. */
function fit(words: string, room: number, height: number, style: Text, notes: string[], where: string): { lines: string[]; style: Text } {
  let current = style;
  for (let tries = 0; ; tries++) {
    const lines = wrap(words, room, current);
    if (lines.length * current.size * current.lineHeight <= height || tries >= 12) {
      if (tries) notes.push(`${where}: the words were set ${Math.round((1 - current.size / style.size) * 100)}% smaller than on screen to fit the page.`);
      return { lines, style: current };
    }
    current = { ...current, size: current.size * 0.94, spacing: current.spacing * 0.94 };
  }
}

/** Mirrors sizeOf in web/src/BookView.tsx. */
const sizeOf = (words: string, lang: string) => {
  const length = words.length / (lang === 'en' ? 2.2 : 1);
  return length <= 28 ? 'xl' : length <= 64 ? 'l' : length <= 120 ? 'm' : 's';
};

async function picture(blobs: BlobStore, ref: string | undefined, what: string): Promise<Buffer> {
  if (!ref) throw new Error(`${what} has no picture yet.`);
  return blobs.read(masterKey(ref));
}

/** Crops the picture to cover the box like CSS object-fit: cover, at print resolution, with any overlay painted on. */
async function render(master: Buffer, [width, height]: [number, number], overlay?: string): Promise<Buffer> {
  // TODO: replace the plain resize with an AI upscaler; pictures are stretched about 2x to reach 300 dpi.
  const image = sharp(master).resize(width, height, { fit: 'cover', position: 'centre', kernel: 'lanczos3' });
  if (overlay) image.composite([{ input: Buffer.from(overlay) }]);
  return image.flatten({ background: PAPER }).jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer();
}

const pixels = (width: number, height: number): [number, number] => [px(width), px(height)];
/** An overlay drawn in inches at the given pixel size. */
const svg = (width: number, height: number, body: string, [w, h] = pixels(width, height)) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">${body}</svg>`;

async function placeImage(page: PDFPage, doc: PDFDocument, jpeg: Buffer, box: Box) {
  const image = await doc.embedJpg(jpeg);
  page.drawImage(image, { x: pt(box.x), y: pt(box.y), width: pt(box.width), height: pt(box.height) });
}


/** Every character the book prints, so the embedded fonts carry only those. */
const textOf = (book: Book) => [book.title, book.author, ...book.order.map(id => book.spreads[id].words), ...Object.values(LABELS[book.lang]), bookDate(book.updatedAt, book.lang), 'ぺたぺた　0123456789.'].join('');

async function loadFonts(doc: PDFDocument, book: Book): Promise<Fonts> {
  doc.registerFontkit(fontkit);
  const dir = resolve(__dirname, '..', 'fonts');
  const text = textOf(book);
  // pdf-lib's own subsetting drops CJK glyphs, so HarfBuzz subsets the font and pdf-lib embeds the result whole.
  const face = bookFonts[fontOf(book.font)];
  const [regular, bold] = await Promise.all([face.regular, face.bold].map(async file => subsetFont(await readFile(resolve(dir, file)), text, { targetFormat: 'truetype' })));
  return { regular: await doc.embedFont(regular), bold: await doc.embedFont(bold) };
}

export function checkPrintable(book: Book): string | null {
  if (!book.format) return 'The book has no print size yet.';
  const missing = book.order.findIndex(id => !book.pictures[id]);
  if (missing >= 0) return `Spread ${missing + 1} has no picture yet.`;
  if (!book.pictures[COVER] && !book.cover) return 'The front cover has no picture yet.';
  if (!book.pictures[BACK]) return 'The back cover has no picture yet.';
  if (book.look === null || !book.pictures[LOOK_TARGETS[book.look]]) return 'The hero has no picture yet.';
  if (Object.keys(book.pending ?? {}).length) return 'Some pictures are still being drawn.';
  return null;
}

/** Interior pages: a title page on the first right-hand page, every spread on facing pages, and a colophon on the last left-hand page. */
export const pageCount = (book: Book) => book.order.length * 2 + 2;

/** The KDP interior and wraparound cover PDFs for a book drawn in a print format. */
export async function buildPrint(book: Book, blobs: BlobStore): Promise<PrintFiles> {
  const problem = checkPrintable(book);
  if (problem) throw new Error(problem);
  const format = book.format as Format;
  const notes: string[] = [];
  const pages = pageCount(book);
  if (pages < KDP_PAGES.min || pages > KDP_PAGES.max) notes.push(`The book has ${pages} pages; KDP needs ${KDP_PAGES.min} to ${KDP_PAGES.max} for this product.`);
  const interior = await buildInterior(book, format, blobs, notes);
  const cover = await buildCover(book, format, pages, blobs);
  return { interior, cover, pages, notes };
}

export async function buildBookPdf(book: Book, blobs: BlobStore): Promise<Buffer> {
  const trim = book.format ? TRIMS[book.format] : { width: 8, height: 8 };
  const { width, height } = trim;
  const u = Math.min(width, height) / 50;
  const doc = await PDFDocument.create();
  doc.setTitle(book.title.replace(/\n/g, ' '));
  if (book.author) doc.setAuthor(book.author);
  const fonts = await loadFonts(doc, book);
  const coverBox = { x: 0, y: 0, ...trim };
  const front = doc.addPage([pt(width), pt(height)]);
  const frontRef = (book.cover ? book.pictures[book.cover] : book.pictures[COVER]) ?? book.pictures[book.order[0]];
  await drawFrontCover(front, doc, book, blobs, frontRef, trim, fonts, u, coverBox, 0, 0);

  const notes: string[] = [];
  for (const [index, id] of book.order.entries()) {
    const spread = book.spreads[id];
    const master = await picture(blobs, book.pictures[id], `Spread ${index + 1}`);
    if (spread.layout === 'wide') {
      await wideSpread(doc, book, spread, master, trim, fonts, u, null, notes, `Spread ${index + 1}`);
    } else {
      const page = doc.addPage([pt(width * 2), pt(height)]);
      drawPaper(page, { x: width, y: 0, ...trim });
      await placeImage(page, doc, await render(master, pixels(width, height)), coverBox);
      wordsPage(page, book, spread, trim, fonts, u, width, notes, `Spread ${index + 1}`, 0);
    }
  }

  const back = doc.addPage([pt(width), pt(height)]);
  await drawBackCover(back, doc, book, blobs, trim, fonts, u, coverBox, 0, u * 8);
  return Buffer.from(await doc.save());
}

function drawPaper(page: PDFPage, box: Box) {
  page.drawRectangle({ x: pt(box.x), y: pt(box.y), width: pt(box.width), height: pt(box.height), color: hex(PAPER) });
}

async function buildInterior(book: Book, format: Format, blobs: BlobStore, notes: string[]): Promise<Buffer> {
  const { width: W, height: H } = TRIMS[format];
  const doc = await PDFDocument.create();
  doc.setTitle(book.title.replace(/\n/g, ' '));
  const fonts = await loadFonts(doc, book);
  const label = LABELS[book.lang];
  const pageSize: [number, number] = [pt(W + BLEED), pt(H + BLEED * 2)];
  // An odd page sits on the right: its trim starts at the left edge and the bleed runs off the right. An even page is the mirror.
  const trimLeft = (number: number) => (number % 2 ? 0 : BLEED);
  const blank = () => {
    const page = doc.addPage(pageSize);
    page.drawRectangle({ x: 0, y: 0, width: pageSize[0], height: pageSize[1], color: hex(PAPER) });
    return page;
  };
  // The book's unit (--u in app.css): a hundredth of the spread's width, scaled for pages wider than tall.
  const u = (W / 50) * unitScale(format);

  // Page 1: the hero, the title and the author, on paper.
  {
    const page = blank();
    const hero = await picture(blobs, book.pictures[LOOK_TARGETS[book.look ?? 0]], 'The hero');
    const size = W * 0.3;
    const ring = u * 0.75;
    const circle = await sharp(hero).resize(px(size), px(size), { fit: 'cover' })
      .composite([{ input: Buffer.from(svg(size, size, `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/>`)), blend: 'dest-in' }]).png().toBuffer();
    const title: Text = { font: fonts.bold, size: u * 2.6, spacing: u * 2.6 * 0.04, lineHeight: 1.5 };
    const author: Text = { font: fonts.regular, size: u * 1.6, spacing: u * 1.6 * 0.08, lineHeight: 1.6 };
    const room = W * 0.8;
    const titleLines = wrap(book.title, room, title);
    const height = size + u * 4 + titleLines.length * title.size * title.lineHeight + (book.author ? u * 2 + author.size * author.lineHeight : 0);
    const top = BLEED + H / 2 + height / 2;
    const centre = W / 2;
    page.drawCircle({ x: pt(centre), y: pt(top - size / 2), size: pt(size / 2 + ring), color: hex('#e0d0b0') });
    page.drawCircle({ x: pt(centre), y: pt(top - size / 2), size: pt(size / 2 + u * 0.6), color: hex(PAPER) });
    page.drawImage(await doc.embedPng(circle), { x: pt(centre - size / 2), y: pt(top - size), width: pt(size), height: pt(size) });
    const titleTop = top - size - u * 4;
    drawLines(page, titleLines, centre - room / 2, titleTop, room, title, '#4d4a3d', true);
    if (book.author) drawLines(page, [`${label.author}　${book.author}`], centre - room / 2, titleTop - titleLines.length * title.size * title.lineHeight - u * 2, room, author, '#6f6753', true);
  }

  for (const [index, id] of book.order.entries()) {
    const spread = book.spreads[id];
    const left = index * 2 + 2;
    const master = await picture(blobs, book.pictures[id], `Spread ${index + 1}`);
    if (spread.layout === 'wide') await wideSpread(doc, book, spread, master, TRIMS[format], fonts, u, pageSize, notes, `Pages ${left}-${left + 1}`);
    else {
      const art = doc.addPage(pageSize);
      await placeImage(art, doc, await render(master, pixels(W + BLEED, H + BLEED * 2)), { x: 0, y: 0, width: W + BLEED, height: H + BLEED * 2 });
      wordsPage(blank(), book, spread, TRIMS[format], fonts, u, trimLeft(left + 1), notes, `Page ${left + 1}`);
    }
  }

  // The last page: a colophon low on the page, as Japanese picture books end.
  {
    const page = blank();
    const x = trimLeft(pageCount(book));
    const room = W * 0.7;
    const small: Text = { font: fonts.regular, size: u * 1.45, spacing: u * 1.45 * 0.08, lineHeight: 1.9 };
    const heading: Text = { font: fonts.bold, size: u * 1.8, spacing: u * 1.8 * 0.04, lineHeight: 1.6 };
    const lines = [book.author && `${label.author}　${book.author}`, `${label.published}　${bookDate(book.updatedAt, book.lang)}`, 'ぺたぺた'].filter(Boolean) as string[];
    const titleLines = wrap(book.title, room, heading);
    const bottom = BLEED + H * 0.14;
    const blockTop = bottom + lines.length * small.size * small.lineHeight + u * 2.4 + titleLines.length * heading.size * heading.lineHeight;
    const start = x + (W - room) / 2;
    drawLines(page, titleLines, start, blockTop, room, heading, '#4d4a3d', true);
    const ruleY = blockTop - titleLines.length * heading.size * heading.lineHeight - u * 1.2;
    page.drawLine({ start: { x: pt(x + W * 0.3), y: pt(ruleY) }, end: { x: pt(x + W * 0.7), y: pt(ruleY) }, thickness: 0.5, color: hex('#d8c9ae') });
    drawLines(page, lines, start, ruleY - u * 1.2, room, small, '#6a624f', true);
  }
  return Buffer.from(await doc.save());
}

function wordsPage(page: PDFPage, book: Book, spread: Spread, { width: W, height: H }: Size, fonts: Fonts, u: number, x: number, notes: string[], where: string, bleed = BLEED) {
  const pad = u * 6;
  const room = W - pad * 2;
  if (spread.handwritten) {
    for (let y = pad + u * 5.4; y <= H - pad; y += u * 5.5) {
      const at = bleed + H - y;
      page.drawLine({ start: { x: pt(x + pad), y: pt(at) }, end: { x: pt(x + W - pad), y: pt(at) }, thickness: pt(u * 0.1), color: hex('#eadfca') });
    }
    return;
  }
  if (!spread.words) return;
  const size = { xl: 3.3, l: 2.7, m: 2.15, s: 1.75 }[sizeOf(spread.words, book.lang)] * u;
  const base: Text = { font: fonts.regular, size, spacing: size * 0.02, lineHeight: sizeOf(spread.words, book.lang) === 's' ? 1.9 : 2 };
  const { lines, style } = fit(spread.words, room, H - pad * 2, base, notes, where);
  const height = lines.length * style.size * style.lineHeight;
  drawLines(page, lines, x + pad, bleed + H / 2 + height / 2, room, style, INK);
}

interface Patch { left: number; top: number; width: number; height: number; fades: { left?: number; right?: number; top?: number; bottom?: number } }

/** A patch's opacity as an SVG in pixels: full, fading to nothing over the given length at each side it names, like the masks on `::before` in app.css. */
function feather({ width, height, fades }: Patch): string {
  const stops = HAZE_FADE.map(([at, opacity]) => `<stop offset="${at}" stop-color="#fff" stop-opacity="${opacity}"/>`).join('');
  const runs = [
    fades.right && [width - fades.right, 0, width, 0], fades.left && [fades.left, 0, 0, 0],
    fades.bottom && [0, height - fades.bottom, 0, height], fades.top && [0, fades.top, 0, 0],
  ].filter((run): run is number[] => !!run);
  const gradients = runs.map(([x1, y1, x2, y2], index) => `<linearGradient id="g${index}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops}</linearGradient>`);
  // Each fade masks the one before it, so they multiply.
  const layer = (index: number) => `<rect width="100%" height="100%" fill="${runs.length ? `url(#g${index})` : '#fff'}"${index + 1 < runs.length ? ` mask="url(#m${index + 1})"` : ''}/>`;
  const masks = runs.slice(1).map((_, index) => `<mask id="m${index + 1}">${layer(index + 1)}</mask>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs>${gradients.join('')}${masks.join('')}</defs><g opacity="${HAZE.opacity}">${layer(0)}</g></svg>`;
}

/** The picture at print size with a haze of its own background colours where text goes, like the `::before` hazes in app.css, and the ink for each. */
async function hazed(master: Buffer, [width, height]: [number, number], patches: Patch[]): Promise<{ jpeg: Buffer; inks: string[] }> {
  const { data, info } = await sharp(master).resize(width, height, { fit: 'cover', position: 'centre', kernel: 'lanczos3' }).flatten({ background: PAPER }).raw().toBuffer({ resolveWithObject: true });
  const art = () => sharp(data, { raw: info });
  const inks: string[] = [];
  const hazes = await Promise.all(patches.map(async patch => {
    const region = { left: patch.left, top: patch.top, width: patch.width, height: patch.height };
    const pixels = await art().extract(region).resize(HAZE.cols * HAZE.sample, HAZE.rows * HAZE.sample, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
    const { ink, cells } = blendOf(pixels);
    inks[patches.indexOf(patch)] = `#${ink.map(value => value.toString(16).padStart(2, '0')).join('')}`;
    const input = await sharp(Buffer.from(cells.flat()), { raw: { width: HAZE.cols, height: HAZE.rows, channels: 3 } })
      .resize(patch.width, patch.height, { fit: 'fill', kernel: 'cubic' }).ensureAlpha().composite([{ input: Buffer.from(feather(patch)), blend: 'dest-in' }]).png().toBuffer();
    return { input, left: patch.left, top: patch.top };
  }));
  return { jpeg: await art().composite(hazes).jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer(), inks };
}

/** A patch from inch edges, kept inside a picture of the given pixel size. */
function patchOf(x0: number, y0: number, x1: number, y1: number, [width, height]: [number, number], fades: Patch['fades']): Patch {
  const left = Math.max(0, px(x0)), top = Math.max(0, px(y0));
  return { left, top, width: Math.min(width, px(x1)) - left, height: Math.min(height, px(y1)) - top, fades };
}

/** One picture across two pages with the words over a corner, set straight on the picture or on a solid panel, like the wide `.words` rules in app.css. */
async function wideSpread(doc: PDFDocument, book: Book, spread: Spread, master: Buffer, { width: W, height: H }: Size, fonts: Fonts, u: number, pageSize: [number, number] | null, notes: string[], where: string) {
  const bleed = pageSize ? BLEED : 0;
  const words = spread.words;
  const tier = sizeOf(words, book.lang);
  const fontSize = (tier === 'xl' || tier === 'l' ? 2.3 : tier === 'm' ? 1.75 : 1.42) * u;
  const base: Text = { font: fonts.regular, size: fontSize, spacing: fontSize * 0.02, lineHeight: 1.85 };
  const strong = spread.backing === 'strong';
  const margin = strong ? u * 1.6 : 0;
  const padX = strong ? u * 2.4 : u * 4, padY = strong ? u * 1.8 : u * 3.4;
  const { lines, style } = fit(words, W * 2 * 0.46 - (margin + padX) * 2, H - (margin + padY) * 2, base, notes, where);
  // The box hugs the lines as they wrapped, like useBlend in web/src/BookView.tsx.
  const box: Box = { x: 0, y: 0, width: Math.max(0, ...lines.map(line => widthOf(line, style))) + padX * 2, height: lines.length * style.size * style.lineHeight + padY * 2 };
  const corner = spread.wordsAt ?? 'top-left';
  const atLeft = corner.endsWith('left'), atTop = corner.startsWith('top');
  // In trim coordinates of the whole spread, measured from its top-left corner.
  box.x = atLeft ? margin : W * 2 - margin - box.width;
  box.y = atTop ? margin : H - margin - box.height;

  const full = { width: W * 2 + bleed * 2, height: H + bleed * 2 };
  const halfPixels = px(W + bleed);
  const size: [number, number] = [halfPixels * 2, px(full.height)];
  const shifted = { ...box, x: box.x + bleed, y: box.y + bleed };
  let jpeg: Buffer;
  let ink = INK;
  if (!words) jpeg = await render(master, size);
  else if (strong) {
    const card = (attributes: string) => `<rect x="${shifted.x}" y="${shifted.y}" width="${box.width}" height="${box.height}" rx="${u * 1.4}" ${attributes}/>`;
    const shade = `<defs><filter id="shade" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${u * 0.8}"/></filter></defs><g transform="translate(0 ${u * 0.3})">${card('fill="#5d4a2c" fill-opacity="0.12" filter="url(#shade)"')}</g>`;
    jpeg = await render(master, size, svg(full.width, full.height, shade + card(`fill="${PAPER}" fill-opacity="0.95"`), size));
  } else {
    // The haze runs off the page through the bleed on the corner's sides and reaches past the box on the others.
    const reach = u * HAZE_EDGE.reach, fade = px(u * HAZE_EDGE.fade);
    const patch = patchOf(atLeft ? 0 : shifted.x - reach, atTop ? 0 : shifted.y - reach, atLeft ? shifted.x + box.width + reach : full.width, atTop ? shifted.y + box.height + reach : full.height, size,
      { ...(atLeft ? { right: fade } : { left: fade }), ...(atTop ? { bottom: fade } : { top: fade }) });
    const result = await hazed(master, size, [patch]);
    jpeg = result.jpeg;
    ink = result.inks[0];
  }
  if (!pageSize) {
    const page = doc.addPage([pt(full.width), pt(full.height)]);
    await placeImage(page, doc, jpeg, { x: 0, y: 0, ...full });
    if (words) drawLines(page, lines, box.x + padX, H - box.y - padY, box.width - padX * 2, style, ink);
    return;
  }
  const halves = await Promise.all([0, 1].map(side => sharp(jpeg)
    .extract({ left: side * halfPixels, top: 0, width: halfPixels, height: size[1] }).jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer()));
  const [leftPage, rightPage] = [doc.addPage(pageSize), doc.addPage(pageSize)];
  await placeImage(leftPage, doc, halves[0], { x: 0, y: 0, width: W + BLEED, height: full.height });
  await placeImage(rightPage, doc, halves[1], { x: 0, y: 0, width: W + BLEED, height: full.height });
  if (!words) return;
  const onLeft = box.x + box.width <= W;
  // The left page's trim starts after its bleed; the right page's trim starts at its edge.
  const x = onLeft ? BLEED + box.x : box.x - W;
  drawLines(onLeft ? leftPage : rightPage, lines, x + padX, BLEED + H - box.y - padY, box.width - padX * 2, style, ink);
}

async function buildCover(book: Book, format: Format, pages: number, blobs: BlobStore): Promise<Buffer> {
  const { width: W, height: H } = TRIMS[format];
  const spine = pages * SPINE_PER_PAGE;
  const total = { width: BLEED * 2 + W * 2 + spine, height: H + BLEED * 2 };
  const doc = await PDFDocument.create();
  doc.setTitle(book.title.replace(/\n/g, ' '));
  const fonts = await loadFonts(doc, book);
  const page = doc.addPage([pt(total.width), pt(total.height)]);
  const u = (W / 50) * unitScale(format);
  const half = BLEED + W + spine / 2;
  const frontLeft = BLEED + W + spine;
  const coverRef = book.cover ? book.pictures[book.cover] : book.pictures[COVER];
  if (!coverRef || !book.pictures[BACK]) throw new Error('The book is missing cover art.');
  const trim = TRIMS[format];
  await drawFrontCover(page, doc, book, blobs, coverRef, trim, fonts, u, { x: half, y: 0, width: total.width - half, height: total.height }, frontLeft, BLEED);
  const bottom = Math.max(u * 8, BARCODE.inset + BARCODE.height + 0.2);
  await drawBackCover(page, doc, book, blobs, trim, fonts, u, { x: 0, y: 0, width: half, height: total.height }, BLEED, bottom);
  return Buffer.from(await doc.save());
}

async function drawFrontCover(page: PDFPage, doc: PDFDocument, book: Book, blobs: BlobStore, coverRef: string, { width: W, height: H }: Size, fonts: Fonts, u: number, art: Box, trimLeft: number, bleed: number) {
  const label = LABELS[book.lang];
  const title = book.title;
  const tier = sizeOf(title, book.lang);
  const titleStyle: Text = { font: fonts.bold, size: (tier === 'xl' ? 3.6 : tier === 'l' ? 3 : 2.5) * u, spacing: 0, lineHeight: 1.45 };
  titleStyle.spacing = titleStyle.size * 0.04;
  const titleRoom = W * 0.92 - u * 6.8;
  const titleLines = wrap(title, titleRoom, titleStyle);
  const titleWidth = Math.min(W * 0.92, Math.max(...titleLines.map(line => widthOf(line, titleStyle))) + u * 6.8);
  const titleBox: Box = { x: (W - titleWidth) / 2, y: u * 3.2, width: titleWidth, height: titleLines.length * titleStyle.size * titleStyle.lineHeight + u * 3.2 };
  const authorText = book.author ? `${label.author}　${book.author}` : '';
  const authorStyle: Text = { font: fonts.regular, size: u * 1.7, spacing: u * 1.7 * 0.08, lineHeight: 1.6 };
  const authorRoom = W - u * 6;
  if (widthOf(authorText, authorStyle) > authorRoom) {
    const scale = authorRoom / widthOf(authorText, authorStyle);
    authorStyle.size *= scale;
    authorStyle.spacing *= scale;
  }
  const authorWidth = authorText ? widthOf(authorText, authorStyle) + u * 4.4 : 0;
  const authorBox: Box = { x: (W - authorWidth) / 2, y: H - u * 3.2 - (authorStyle.size * authorStyle.lineHeight + u), width: authorWidth, height: authorStyle.size * authorStyle.lineHeight + u };

  // The front art carries the hazes behind the title and the author; boxes shift by the bleed above and the art's own left edge.
  const offset = trimLeft - art.x;
  const shift = (box: Box): Box => ({ ...box, x: box.x + offset, y: box.y + bleed });
  const frontSize = pixels(art.width, art.height);
  const titleAt = shift(titleBox), authorAt = shift(authorBox);
  // The title's haze runs off the top of the cover; the author's is a small patch around the name, as in app.css.
  const front = await hazed(await picture(blobs, coverRef, 'The front cover'), frontSize, [
    patchOf(titleAt.x - u * 2.5, 0, titleAt.x + titleAt.width + u * 2.5, titleAt.y + titleAt.height + u * 3.4, frontSize, { left: px(u * 5), right: px(u * 5), bottom: px(u * 5) }),
    ...(authorText ? [patchOf(authorAt.x - u * 0.4, authorAt.y - u * 2.2, authorAt.x + authorAt.width + u * 0.4, authorAt.y + authorAt.height + u * 2.2, frontSize, { left: px(u * 2.2), right: px(u * 2.2), top: px(u * 2.2), bottom: px(u * 2.2) })] : []),
  ]);
  await placeImage(page, doc, front.jpeg, art);
  drawLines(page, titleLines, trimLeft + (W - titleRoom) / 2, bleed + H - titleBox.y - u * 1.6, titleRoom, titleStyle, front.inks[0], true);
  if (authorText) drawLines(page, [authorText], trimLeft + authorBox.x + u * 2.2, bleed + H - authorBox.y - u * 0.5, authorBox.width - u * 4.4, authorStyle, front.inks[1]);
}

async function drawBackCover(page: PDFPage, doc: PDFDocument, book: Book, blobs: BlobStore, { width: W, height: H }: Size, fonts: Fonts, u: number, art: Box, bleed: number, bottom: number) {
  const label = LABELS[book.lang];
  const colophon: Text = { font: fonts.regular, size: u * 1.55, spacing: u * 1.55 * 0.08, lineHeight: 1.6 };
  const room = W * 0.6;
  const lines = [book.author && `${label.author}　${book.author}`, `${label.published}　${bookDate(book.updatedAt, book.lang)}`]
    .filter(Boolean).flatMap(line => wrap(line, room, colophon));
  const top = bleed + bottom + lines.length * colophon.size * colophon.lineHeight;
  const mark: Text = { font: fonts.bold, size: u * 1.5, spacing: -u * 1.5 * 0.04, lineHeight: 1 };
  let ink = '#6a624f';
  let markInk = '#b79a78';
  const ref = book.pictures[BACK];
  if (!ref) drawPaper(page, art);
  else {
    const master = await picture(blobs, ref, 'The back cover');
    const size = pixels(art.width, art.height);
    if (bleed) await placeImage(page, doc, await render(master, size), art);
    else {
      const textWidth = Math.max(widthOf('ぺたぺた', mark), ...lines.map(line => widthOf(line, colophon)));
      const left = (W - textWidth) / 2 - u * 5;
      const patch = patchOf(left, H - top - u * 4, W - left, H, size, { left: px(u * 3.5), right: px(u * 3.5), top: px(u * 3.5) });
      const back = await hazed(master, size, [patch]);
      await placeImage(page, doc, back.jpeg, art);
      ink = markInk = back.inks[0];
    }
  }
  drawLines(page, lines, bleed + (W - room) / 2, top, room, colophon, ink, true);
  drawLines(page, ['ぺたぺた'], bleed + (W - room) / 2, bleed + u * 3.5 + mark.size, room, mark, markInk, true);
}
