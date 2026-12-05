import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { shapeFor, visibleOf } from '../src/book';
import { pasteRegion, toPicture } from '../src/pictures';

const flat = (colour: string) => sharp({ create: { width: 300, height: 200, channels: 3, background: colour } }).png().toBuffer();
const pixel = async (png: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (y * info.width + x) * info.channels;
  return [data[at], data[at + 1], data[at + 2]];
};

test('a circled fix changes the circled area and nothing far from it', async () => {
  const square = [{ x: 0.4, y: 0.3 }, { x: 0.6, y: 0.3 }, { x: 0.6, y: 0.7 }, { x: 0.4, y: 0.7 }];
  const result = await pasteRegion(await flat('#ff0000'), await flat('#0000ff'), square);
  assert.deepEqual(await pixel(result, 150, 100), [0, 0, 255]);
  assert.deepEqual(await pixel(result, 20, 20), [255, 0, 0]);
  assert.deepEqual(await pixel(result, 280, 180), [255, 0, 0]);
});

test('a loop on a wide spread is mapped onto the taller picture behind it', () => {
  const wide = visibleOf('wide', 2);
  assert.deepEqual(toPicture({ x: 0.5, y: 0 }, wide), { x: 0.5, y: 0.125 });
  assert.deepEqual(toPicture({ x: 0.5, y: 1 }, wide), { x: 0.5, y: 0.875 });
  assert.deepEqual(toPicture({ x: 0.5, y: 0.3 }, visibleOf('square', 1)), { x: 0.5, y: 0.3 });
});

test('each print shape is painted in the image shape that loses least, and a loop maps through the crop', () => {
  assert.deepEqual([shapeFor(undefined, false), shapeFor(undefined, true)], ['square', 'wide']);
  assert.deepEqual([shapeFor('landscape', false), shapeFor('landscape', true)], ['wide', 'wide']);
  assert.deepEqual([shapeFor('portrait', false), shapeFor('portrait', true)], ['tall', 'wide']);
  const portraitSpread = visibleOf('wide', (7.17 / 10.12) * 2);
  assert.equal(portraitSpread.y, 1);
  assert.ok(portraitSpread.x > 0.9 && portraitSpread.x < 1);
  assert.equal(toPicture({ x: 0, y: 0.5 }, portraitSpread).x, (1 - portraitSpread.x) / 2);
});

test('a page names only its own characters, and a book made before spreads carried a cast falls back to the scenario', async () => {
  const { plan } = await import('../src/pictures');
  const { scenarios, blankSpreads } = await import('../src/scenarios');
  const scenario = scenarios.sample;
  let n = 0;
  const { order, spreads } = blankSpreads(scenario, () => `s${n++}`);
  delete spreads[order[0]].cast;
  const book = {
    id: 'b', ownerId: 'u', lang: 'ja', scenario: scenario.id, title: 't', author: '', answers: { animal: 'クマ', animal_en: 'bear', place: 'うみ', place_en: 'the sea' },
    cast: '', heroNotes: '', order, spreads,
    looks: [{ id: 'watercolor', name: 'w' }], look: 0, pictures: { sheet: 'a/' + '0'.repeat(64) }, history: {}, pending: {}, errors: {},
    cover: null, coverNote: '', backNote: '', drawAll: false, busy: 0, createdAt: 0, updatedAt: 0,
  } as never;
  const first = plan(book, { target: order[0], kind: 'page' }).prompt;
  assert.match(first, /WHO IS IN THIS PICTURE: only HERO from the cast/);
  assert.doesNotMatch(first, /FRIEND:/);
  assert.match(plan(book, { target: order[2], kind: 'page' }).prompt, /FRIEND: the rabbit/);
  const cover = plan(book, { target: 'cover', kind: 'cover' }).prompt;
  assert.match(cover, /setting off happily toward the sea/);
  assert.doesNotMatch(cover, /FRIEND/);
});

test('a change that mentions the page\'s words never asks for text in the picture, and keeps the corner the words moved to calm', async () => {
  const { plan, wordsBox } = await import('../src/pictures');
  const { scenarios, blankSpreads } = await import('../src/scenarios');
  const scenario = scenarios.sample;
  let n = 0;
  const { order, spreads } = blankSpreads(scenario, () => `w${n++}`);
  const wide = order[1];
  spreads[wide] = { ...spreads[wide], note: 'n', wordsAt: 'top-right' };
  const book = {
    id: 'b', ownerId: 'u', lang: 'ja', scenario: scenario.id, title: 't', author: '', answers: { animal: 'クマ', animal_en: 'bear', place: 'うみ', place_en: 'the sea' },
    cast: '', heroNotes: '', order, spreads, looks: [{ id: 'watercolor', name: 'w' }], look: 0,
    pictures: { sheet: 'a/' + '0'.repeat(64), [wide]: 'a/' + '1'.repeat(64) }, history: {}, pending: {}, errors: {},
    cover: null, coverNote: '', backNote: '', drawAll: false, busy: 0, createdAt: 0, updatedAt: 0,
  } as never;
  const change = plan(book, { target: wide, kind: 'change', instruction: 'Move the white text backing away from the face.' }).prompt;
  assert.match(change, /Do not draw any text or text boxes/);
  assert.match(change, /printed over the upper right of the picture, covering \d+% of the width from the right edge and \d+% of the height from the top edge/);
  const long = Array.from({ length: 12 }, () => 'あるひ、もりの なかで、').join('\n');
  const box = wordsBox(long, 'ja');
  assert.ok(box.lines >= 12 && box.height <= 1 && box.width < 0.5, JSON.stringify(box));
  assert.ok(wordsBox('ある日。', 'ja').height < 0.3);
});
