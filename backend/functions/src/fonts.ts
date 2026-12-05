export const bookFonts = {
  handwritten: { name: { ja: '手書き風', en: 'Handwritten' }, family: 'Klee One', regular: 'KleeOne-Regular.ttf', bold: 'KleeOne-SemiBold.ttf' },
  mincho: { name: { ja: '明朝体', en: 'Literary Mincho' }, family: 'Zen Old Mincho', regular: 'ZenOldMincho-Regular.woff2', bold: 'ZenOldMincho-Bold.woff2' },
  gothic: { name: { ja: 'ゴシック体', en: 'Clear Gothic' }, family: 'Zen Kaku Gothic New', regular: 'ZenKakuGothicNew-Regular.woff2', bold: 'ZenKakuGothicNew-Bold.woff2' },
} as const;

export type BookFont = keyof typeof bookFonts;
export const isBookFont = (value: unknown): value is BookFont => typeof value === 'string' && Object.hasOwn(bookFonts, value);
export const fontOf = (value: unknown): BookFont => isBookFont(value) ? value : 'handwritten';
