import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blendOf, coverInk, HAZE } from '../src/tone';

const width = HAZE.cols * HAZE.sample, height = HAZE.rows * HAZE.sample;
const picture = (colourAt: (x: number, y: number) => number[]) =>
  Array.from({ length: width * height }, (_, index) => [...colourAt(index % width, Math.floor(index / width)), 255]).flat();
const light = (colour: number[]) => colour.reduce((sum, value, channel) => sum + [0.2126, 0.7152, 0.0722][channel] * (value / 255) ** 2.2, 0);

test('words on a pale sky keep dark ink and a haze of the sky itself, even where something dark is drawn across it', () => {
  const sky = [228, 214, 236];
  const { ink, cells } = blendOf(picture((x, y) => (x >= width - HAZE.sample && y >= height - HAZE.sample ? [60, 90, 40] : sky)));
  assert.ok(light(ink) < 0.06, `dark ink: ${ink}`);
  assert.deepEqual(cells[0], sky);
  assert.ok(light(cells.at(-1)!) > 0.38, `the cell under the dark leaves is lifted until the ink reads: ${cells.at(-1)}`);
});

test('words on a night sky turn pale and the haze stays as dark as the sky', () => {
  const { ink, cells } = blendOf(picture(() => [24, 30, 70]));
  assert.ok(light(ink) > 0.8, `pale ink: ${ink}`);
  assert.deepEqual(cells[5], [24, 30, 70]);
});

test('front-cover lettering uses pale ink on Christmas red and dark ink on turquoise paper', () => {
  assert.equal(coverInk(picture((x, y) => x < 3 && y < 5 ? [255, 240, 160] : [226, 66, 56])), '#fffdf8');
  assert.equal(coverInk(picture(() => [40, 206, 208])), '#352925');
});
