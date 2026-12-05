import type { BookFont } from './fonts';

export type Lang = 'ja' | 'en';
export type Layout = 'classic' | 'wide';
export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type Point = { x: number; y: number };
/** The printed book's shape, chosen before drawing; books made before it have none and stay square. */
export type Format = 'landscape' | 'portrait';
/** The shapes the image model can paint. */
export type Shape = 'square' | 'wide' | 'tall';

export interface Spread {
  layout: Layout;
  words: string;
  /** What the picture shows, in the maker's language; shown as a pencil note until it is drawn. */
  note: string;
  /** Extra art direction the maker never sees, from the scenario's storyboard. */
  direction?: string;
  /** The maker replaced the scenario's picture, so its storyboard direction no longer applies. */
  custom?: boolean;
  /** Someone rewrote the author's words on this page, so a changed answer updates them instead of restoring hers. */
  edited?: boolean;
  /** Cast labels ("HERO", "RABBIT") allowed in this picture; absent means whoever the scene names. */
  cast?: string[];
  wordsAt?: Corner;
  /** Wide only: the words sit on a solid pale panel instead of a soft glow, for a busy picture. */
  backing?: 'strong';
  /** The words page stays empty for a handwritten message. */
  handwritten?: boolean;
  scene?: string;
}

export interface Look { id: string; name: string }

export interface Book {
  id: string;
  ownerId: string;
  lang: Lang;
  scenario: string | null;
  theme?: string;
  deferredQuestions?: string[];
  title: string;
  author: string;
  authorInk?: string;
  font?: BookFont;
  autoFont?: boolean;
  answers: Record<string, string | string[]>;
  /** The characters as the image model should draw them. */
  cast: string;
  heroNotes: string;
  /** How many people the hero is, only when the maker said so (a real family drawn as a group); never guessed. */
  heroPeople?: number;
  order: string[];
  spreads: Record<string, Spread>;
  looks: Look[];
  look: number | null;
  /** Picture targets are spread ids, `look0`..`look2`, `sheet`, `cover` and `back`. */
  pictures: Record<string, string>;
  /** Spreads the maker retyped since the storyteller last answered, with the words before the first retype. */
  edits?: Record<string, string>;
  history: Record<string, string[]>;
  pending: Record<string, string>;
  /** Pictures the illustrator is working on now: when it started and how long such a picture usually takes, in ms. */
  drawing?: Record<string, { at: number; takes: number }>;
  errors: Record<string, string>;
  /** A spread whose picture is used on the cover; null uses the cover's own drawing. */
  cover: string | null;
  coverNote: string;
  backNote: string;
  drawAll: boolean;
  format?: Format;
  /** The maker is making this book by talking: replies are read aloud, and finished drawings are announced. */
  talk?: boolean;
  /** The last print files made for KDP, as blob keys. */
  print?: { format: Format; pages: number; interior: string; cover: string; at: number };
  /** A turn is running; the timestamp lets a crashed turn expire. */
  busy: number;
  createdAt: number;
  updatedAt: number;
}

export type Card =
  | { kind: 'start'; options: { id: string; title: string; sub: string; icon: 'letter' | 'pencil' }[] }
  | { kind: 'styles' }
  | { kind: 'font'; current: BookFont; suggested: BookFont; sample: string }
  | { kind: 'looks' }
  | { kind: 'sheet' }
  | { kind: 'format' }
  | { kind: 'print' };

export interface ChatMessage {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  text: string;
  at: number;
  card?: Card;
  replies?: string[];
  focus?: string;
  marked?: boolean;
  /** Spreads read aloud before this reply is spoken, when the maker is talking. */
  read?: string[];
  /** The book was saved just before this message, so the maker can go back to it. */
  restorable?: boolean;
  /** A "back to here" line: the words of the message the book went back to, or '' for undoing a go-back. */
  restored?: string;
}

export type ChatChunk =
  | { type: 'text'; delta: string }
  | { type: 'step'; text: string }
  | { type: 'show'; spread: string };

export const LOOK_TARGETS = ['look0', 'look1', 'look2'] as const;
export const SHEET = 'sheet';
export const COVER = 'cover';
export const BACK = 'back';
/** How many saved copies of a book are kept for "back to here". */
export const VERSIONS_KEPT = 30;

/** KDP paperback trim sizes in inches. */
// TODO: confirm marketplaces with the printer — on KDP 8.25x6 is listed for Amazon.com only and 7.17x10.12 (B5) for Amazon.co.jp only.
export const TRIMS: Record<Format, { width: number; height: number }> = {
  landscape: { width: 8.25, height: 6 },
  portrait: { width: 7.17, height: 10.12 },
};
/** The sizes as the print spec names them. */
export const SIZE_LABELS: Record<Format, string> = { landscape: '20.96 × 15.24 cm', portrait: '18.2 × 25.7 cm' };
export const SHAPE_RATIOS: Record<Shape, number> = { square: 1, wide: 1.5, tall: 2 / 3 };

/** Width over height of one page; a wide spread is twice as wide. */
export const pageRatio = (format: Format | undefined) => (format ? TRIMS[format].width / TRIMS[format].height : 1);

/** Text and padding shrink with a page that is wider than tall, so the words fit its height as they fit a square page. */
export const unitScale = (format: Format | undefined) => Math.min(1, 1 / pageRatio(format));

/** The shape to paint for one page (or both pages when `across`), whichever loses least when cropped to it. */
export function shapeFor(format: Format | undefined, across: boolean): Shape {
  const frame = pageRatio(format) * (across ? 2 : 1);
  const loss = (shape: Shape) => Math.max(frame / SHAPE_RATIOS[shape], SHAPE_RATIOS[shape] / frame);
  return (['square', 'wide', 'tall'] as Shape[]).reduce((best, shape) => (loss(shape) < loss(best) ? shape : best));
}

/** How much of a picture of `shape` shows in a frame of `frame` (width over height), centred like CSS object-fit: cover. */
export function visibleOf(shape: Shape, frame: number): Point {
  const picture = SHAPE_RATIOS[shape];
  return picture > frame ? { x: frame / picture, y: 1 } : { x: 1, y: picture / frame };
}

/** Mirrors phrases() in web/src/BookView.tsx: a Japanese sentence stays on one line when it fits. */
export function phrases(line: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '「' || char === '『') depth++;
    else if (char === '」' || char === '』') depth = Math.max(0, depth - 1);
    const ends = depth === 0 && '。！？!?」』'.includes(char) && !'。！？!?」』'.includes(line[i + 1] ?? '');
    if (ends) { parts.push(line.slice(start, i + 1)); start = i + 1; }
  }
  if (start < line.length) parts.push(line.slice(start));
  return parts;
}

/** Printed page numbers of a spread: the first spread is pages 1 and 2. */
export const pagesOf = (index: number) => `${index * 2 + 1}-${index * 2 + 2}`;
