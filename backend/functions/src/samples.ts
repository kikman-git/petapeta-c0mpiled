import type { Lang } from './book';

/** The scenes every look is drawn in once, as the free samples on the styles card; the same scenes in each look so they compare. */
export interface SampleScene { id: string; name: Record<Lang, string>; scene: string; words: Record<Lang, string> }

export const SAMPLE_CAST = 'HERO: a small brown bear cub.';

export const SAMPLES: SampleScene[] = [
  { id: 'home', name: { ja: 'おうち', en: 'At home' }, scene: 'The hero reading at home in the evening.', words: { ja: 'ブルーノは ほんを よみました。', en: 'Bruno read a book.' } },
  { id: 'meadow', name: { ja: 'はらっぱ', en: 'Meadow' }, scene: 'The hero flying a kite in a meadow.', words: { ja: 'ブルーノは たこを あげました。', en: 'Bruno flew a kite.' } },
  { id: 'night', name: { ja: 'よる', en: 'Night' }, scene: 'The hero looking at the stars.', words: { ja: 'ブルーノは ほしを みました。', en: 'Bruno looked at the stars.' } },
];

/** Where a look's sample picture is served from; books made before formats use the landscape ones. */
export const samplePath = (format: 'landscape' | 'portrait' | undefined, look: string, scene: string) => `/looks/${format ?? 'landscape'}/${look}-${scene}.webp`;
