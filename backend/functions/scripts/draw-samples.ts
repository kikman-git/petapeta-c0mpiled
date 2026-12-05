// Draws the style samples into web/public/looks with IMAGE_PROVIDER (fake gives placeholders); delete a look's files to redraw them.
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { imageModel } from '../src/ai/registry';
import { shapeFor, type Format } from '../src/book';
import { LOOKS } from '../src/looks';
import { RULES } from '../src/pictures';
import { SAMPLE_CAST, SAMPLES, samplePath } from '../src/samples';

const env = process.env;
const images = imageModel({
  chatProvider: 'fake', chatModel: '', hearProvider: 'fake', hearModel: '', voiceProvider: 'fake', voiceModel: '',
  imageProvider: env.IMAGE_PROVIDER ?? 'fake', imageModel: env.IMAGE_MODEL ?? '',
  compatible: { baseUrl: env.COMPATIBLE_BASE_URL ?? '', key: env.COMPATIBLE_API_KEY ?? '' }, anthropicKey: '',
  gateway: { endpoint: env.AI_ENDPOINT ?? '', key: env.AI_API_KEY ?? '' }, lenient: false,
});
const root = resolve(__dirname, '../../../web/public');
const formats = (process.argv[2] ? [process.argv[2]] : ['landscape', 'portrait']) as Format[];

const jobs = formats.flatMap(format => LOOKS.flatMap(look => SAMPLES.map(sample => ({ format, look, sample, file: resolve(root, `.${samplePath(format, look.id, sample.id)}`) }))))
  .filter(job => !existsSync(job.file));

async function draw(job: typeof jobs[number]) {
  const prompt = [RULES, `ART STYLE: ${job.look.prompt}`, `SCENE: ${job.sample.scene}`, `CAST:\n${SAMPLE_CAST}`].join('\n\n');
  const { png } = await images.paint({ prompt, shape: shapeFor(job.format, false), references: [] });
  mkdirSync(resolve(job.file, '..'), { recursive: true });
  await sharp(png).resize({ width: job.format === 'portrait' ? 800 : 1100 }).webp({ quality: 80 }).toFile(job.file);
  console.log(`drawn ${job.format}/${job.look.id}-${job.sample.id}`);
}

(async () => {
  console.log(`${jobs.length} to draw`);
  const queue = [...jobs];
  let failed = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await draw(job).catch(error => { failed++; console.log(`FAILED ${job!.format}/${job!.look.id}-${job!.sample.id}: ${error.message}`); });
  }));
  console.log(failed ? `${failed} failed; run again to retry them` : 'all drawn');
})();
