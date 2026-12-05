import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { placeholder } from '../src/ai/fake';
import { masterKey, type BlobStore } from '../src/blobs';
import { BACK, COVER, shapeFor, TRIMS, type Book, type Format } from '../src/book';
import { buildBookPdf, buildPrint, checkPrintable } from '../src/print';
import { blankSpreads, scenarios } from '../src/scenarios';

const ref = (n: number) => `a/${n.toString(16).padStart(64, '0')}`;

async function printableBook(format: Format): Promise<{ book: Book; blobs: BlobStore }> {
  const scenario = scenarios.sample;
  let n = 0;
  const { order, spreads } = blankSpreads(scenario, () => `s${n++}`);
  const store = new Map<string, Buffer>();
  const blobs: BlobStore = { read: async key => store.get(key) ?? Promise.reject(new Error(key)), write: async (key, bytes) => { store.set(key, bytes); } };
  const pictures: Record<string, string> = {};
  const paint = async (target: string, across: boolean, shape = shapeFor(format, across)) => {
    const key = ref(Object.keys(pictures).length + 1);
    store.set(masterKey(key), await placeholder(target, shape));
    pictures[target] = key;
  };
  for (const id of order) {
    const spread = spreads[id];
    if (!spread.handwritten && !spread.words) spread.words = 'ある日、クマはひとりで森へ出かけました。\n「だれか、いないかな」';
    await paint(id, spread.layout === 'wide');
  }
  spreads[order[1]].backing = 'strong';
  await paint(COVER, false);
  await paint(BACK, false);
  await paint('look0', false, 'square');
  const book = {
    id: 'b', ownerId: 'u', lang: 'ja', scenario: scenario.id, title: 'ブルーノの\nおでかけ', author: 'ぺた', answers: {}, cast: '', heroNotes: '', order, spreads,
    looks: [{ id: 'watercolor', name: 'w' }], look: 0, pictures, history: {}, pending: {}, errors: {},
    cover: null, coverNote: '', backNote: '', drawAll: false, busy: 0, createdAt: 0, updatedAt: Date.UTC(2026, 11, 2), format,
  } as unknown as Book;
  return { book, blobs };
}

for (const format of ['landscape', 'portrait'] as Format[]) {
  test(`a ${format} book prints as a KDP interior with bleed and a wraparound cover`, { timeout: 120_000 }, async () => {
    const { book, blobs } = await printableBook(format);
    const files = await buildPrint(book, blobs);
    const { width, height } = TRIMS[format];
    assert.equal(files.pages, book.order.length * 2 + 2);
    const interior = await PDFDocument.load(files.interior);
    assert.equal(interior.getPageCount(), files.pages);
    for (const page of interior.getPages()) {
      assert.ok(Math.abs(page.getWidth() - (width + 0.125) * 72) < 0.01);
      assert.ok(Math.abs(page.getHeight() - (height + 0.25) * 72) < 0.01);
    }
    const cover = (await PDFDocument.load(files.cover)).getPage(0);
    assert.ok(Math.abs(cover.getWidth() - (0.25 + width * 2 + files.pages * 0.002347) * 72) < 0.01);
    assert.ok(Math.abs(cover.getHeight() - (height + 0.25) * 72) < 0.01);
    if (process.env.PRINT_OUT) {
      await writeFile(join(process.env.PRINT_OUT, `${format}-interior.pdf`), files.interior);
      await writeFile(join(process.env.PRINT_OUT, `${format}-cover.pdf`), files.cover);
    }
  });
}

test('a book without a print size, or with a page still undrawn, is not printable', async () => {
  const { book } = await printableBook('portrait');
  assert.match(checkPrintable({ ...book, format: undefined }) ?? '', /print size/);
  assert.match(checkPrintable({ ...book, pictures: { ...book.pictures, [book.order[2]]: '' } }) ?? '', /Spread 3/);
});

test('a legacy book exports two square covers and one PDF page per spread', async () => {
  const { book, blobs } = await printableBook('landscape');
  const classic = book.order.find(id => book.spreads[id].layout === 'classic')!;
  const wide = book.order.find(id => book.spreads[id].layout === 'wide')!;
  const bytes = await buildBookPdf({
    ...book, format: undefined, order: [classic, wide], pictures: { [classic]: book.pictures[classic], [wide]: book.pictures[wide] },
  }, blobs);
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getTitle(), book.title.replace(/\n/g, ' '));
  assert.deepEqual(pdf.getPages().map(page => page.getSize()), [
    { width: 576, height: 576 }, { width: 1152, height: 576 },
    { width: 1152, height: 576 }, { width: 576, height: 576 },
  ]);
});

for (const [font, family] of [['mincho', 'ZenOldMincho'], ['gothic', 'ZenKakuGothicNew']] as const) {
  test(`the reader PDF and print files embed ${family}`, async () => {
    const { book, blobs } = await printableBook('portrait');
    book.font = font;
    const print = await buildPrint(book, blobs);
    for (const file of [print.interior, print.cover, await buildBookPdf(book, blobs)]) {
      const doc = await PDFDocument.load(file);
      const names = doc.context.enumerateIndirectObjects().flatMap(([, obj]) =>
        obj instanceof PDFDict && obj.has(PDFName.of('BaseFont')) ? [String(obj.get(PDFName.of('BaseFont')))] : []);
      assert.ok(names.length && names.every(name => name.includes(family)), names.join(', '));
    }
  });
}

test('front-cover lettering preserves the illustration beneath the title and credit', async () => {
  const { book, blobs } = await printableBook('landscape');
  const pageId = book.order.find(id => book.spreads[id].layout === 'classic')!;
  book.order = [pageId];
  book.cover = pageId;
  const pdf = await PDFDocument.load(await buildBookPdf(book, blobs));
  const images = pdf.getPages().slice(0, 2).map(page => {
    const resources = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict);
    const image = resources.lookup(resources.keys()[0]);
    assert.ok(image instanceof PDFRawStream);
    return image.getContents();
  });
  assert.ok(Buffer.from(images[0]).equals(images[1]), 'Front-cover rendering changed the illustration behind the lettering');
});

test('front-cover export applies the chosen ink only to the author credit', async () => {
  const { book, blobs } = await printableBook('landscape');
  book.authorInk = '#ff00ff';
  const print = await buildPrint(book, blobs);
  for (const bytes of [print.cover, await buildBookPdf(book, blobs)]) {
    const doc = await PDFDocument.load(bytes);
    const contents = doc.getPage(0).node.Contents() as PDFArray;
    const operators = contents.asArray().map(ref => {
      const stream = doc.context.lookup(ref);
      assert.ok(stream instanceof PDFRawStream);
      return Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
    }).join('\n');
    assert.equal(operators.match(/^1 0 1 rg$/gm)?.length, 1);
  }
});
