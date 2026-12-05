import type { Card, Lang } from './book';
import { scenarios } from './scenarios';

export const PERSONA = {
  name: { ja: 'ぺた', en: 'Peta' },
  is: 'a friendly picture-book editor',
  speaks: 'warmly and clearly',
};

export const greeting: Record<Lang, string> = {
  ja: 'こんにちは、ぺたです。どんな絵本をつくりましょう？',
  en: 'Hi, I’m Peta. What kind of picture book shall we make?',
};
export function startCard(lang: Lang): Card {
  return {
    kind: 'start',
    options: [
      ...Object.values(scenarios).filter(scenario => scenario.audience !== 'child').map(scenario => ({ id: scenario.id, title: scenario.card.title[lang], sub: scenario.card.sub[lang], icon: scenario.card.icon })),
      { id: 'own', title: lang === 'ja' ? '自由にお話をつくる' : 'Start my own story', sub: lang === 'ja' ? '思いついたことを、ぺたと一緒に物語に' : 'Bring an idea or dream one up with Peta', icon: 'pencil' as const },
    ],
  };
}

/** Said by itself when drawings finish, to a maker who is talking and may not be watching the screen. */
export const drawn: Record<'hero' | 'heroes' | 'book' | 'page' | 'failed', Record<Lang, string>> = {
  hero: { ja: 'おまたせしました。主人公が描けました。この子で、絵本をぜんぶ描いていいですか？', en: 'Your main character is ready. Shall we use this version throughout the book?' },
  heroes: { ja: 'おまたせしました。主人公が描けました。何番の子がいいですか？', en: 'Here are the different looks for your character. Which number is your favorite?' },
  book: { ja: 'これで、絵がぜんぶそろいました。なおしたいところは、ありますか？ このままでよければ、「できあがり」と言ってください。', en: 'The illustrations are ready. Is there anything you’d like to change? If you’re happy with them, just say “all done.”' },
  page: { ja: '描きなおしました。こんどは、どうですか？', en: 'Here’s the new drawing. How does it look?' },
  failed: { ja: 'ごめんなさい。うまく描けない絵がありました。もういちど、描いてみましょうか？', en: 'One of the illustrations didn’t come through. Shall I try again?' },
};
