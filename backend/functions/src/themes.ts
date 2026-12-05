import type { Lang } from './book';

type Copy = Record<Lang, string>;

interface Theme {
  id: string;
  title: Copy;
  sub: Copy;
  questions: Copy[];
  direction: string;
}

// One example theme; the production themes live in the private repo.
export const themes: Theme[] = [
  {
    id: 'pet',
    title: { ja: 'うちの子絵本', en: 'Life with my pet' },
    sub: { ja: 'ペットとの毎日を一冊に', en: 'A book about your pet' },
    questions: [
      { ja: 'どんな子と暮らしていますか？', en: 'Tell me about your pet.' },
      { ja: 'その子の好きなことは？', en: 'What do they love to do?' },
    ],
    direction: 'Keep the pet’s appearance the same on every page.',
  },
];

export function themeInterview(theme: Theme, lang: Lang): string {
  return [
    'Ask these questions one at a time, then write the book with write_story.',
    ...theme.questions.map(question => question[lang]),
    theme.direction,
  ].join('\n');
}
