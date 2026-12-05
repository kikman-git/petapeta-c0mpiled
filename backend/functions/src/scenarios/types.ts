import type { Corner, Lang, Layout } from '../book';

export type L = Record<Lang, string>;

export interface Question {
  id: string;
  ask: L;
  example: L;
  count: number;
  maxLength?: number;
  /** Also saved as `<id>_en`, because picture prompts are written in English. */
  english?: boolean;
  /** `slots`: more words this choice decides, such as the hero's first-person word. */
  choices?: { id: string; name: L; en: string; slots?: Record<string, L> }[];
  /** Tappable ideas for a free answer; the maker may still type anything. */
  suggest?: Record<keyof L, string[]>;
  hint?: string;
  /** Never asked: the author's choice stands until the maker asks to change it. */
  hidden?: boolean;
  default?: L;
  /** This answer names a cast member (its label), described by the answer `look`. */
  character?: string;
  look?: string;
}

export interface Scene {
  id: string;
  title: string;
  layout: Layout;
  wordsAt?: Corner;
  needs: string[];
  /** The author's exact words with {slots}; without them the AI writes the page from `writing`. */
  words?: L;
  writing?: L;
  note?: L;
  noteWriting?: L;
  direction: string;
  /** Labels from the scenario's cast who appear in this picture; everyone else on the character sheet stays out. */
  cast: string[];
  handwritten?: boolean;
}

export interface Scenario {
  id: string;
  audience: 'adult' | 'child' | 'all';
  card: { title: L; sub: L; icon: 'letter' | 'pencil' };
  title: L;
  intro: L;
  questions: Question[];
  cast: string;
  /** English direction for the cover drawing, with {slots}. */
  cover: string;
  coverCast: string[];
  back: string;
  scenes: Scene[];
  guide: string;
}
