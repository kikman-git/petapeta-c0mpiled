import type { Scenario } from './types';

// A small example of a ready-made book; real ones live in the production repo.

export const sample: Scenario = {
  id: 'sample',
  audience: 'all',
  card: {
    title: { ja: 'おでかけの絵本', en: 'A day out' },
    sub: { ja: 'いくつかの質問に答えるだけ', en: 'Answer a few questions and watch it fill in' },
    icon: 'pencil',
  },
  title: { ja: 'すてきな おでかけ', en: 'A Lovely Day Out' },
  intro: {
    ja: 'これは、主人公がおでかけする小さなお話です。いくつか質問をしますね。',
    en: 'This is a little story about a day out. I’ll ask you a few questions along the way.',
  },
  questions: [
    {
      id: 'animal', count: 1, english: true,
      ask: { ja: '主人公は、どんな動物にしますか？', en: 'What animal should the hero be?' },
      example: { ja: 'クマ', en: 'Bear' },
    },
    {
      id: 'hero_gender', count: 1,
      ask: { ja: '主人公は、男の子・女の子・どちらでもない、のどれで描きましょう？', en: 'Should we draw the hero as a boy, a girl, or neither?' },
      example: { ja: '女の子', en: 'A girl' },
      choices: [
        { id: 'boy', name: { ja: '男の子', en: 'a boy' }, en: 'a boy', slots: { me: { ja: 'ぼく', en: 'I' } } },
        { id: 'girl', name: { ja: '女の子', en: 'a girl' }, en: 'a girl', slots: { me: { ja: '私', en: 'I' } } },
        { id: 'neither', name: { ja: 'どちらでもない', en: 'neither' }, en: 'neither a boy nor a girl', slots: { me: { ja: '私', en: 'I' } } },
      ],
      default: { ja: 'neither', en: 'neither' },
    },
    {
      id: 'place', count: 1, english: true,
      ask: { ja: 'どこへ出かけましょう？', en: 'Where should the hero go?' },
      example: { ja: 'うみ', en: 'The sea' },
    },
    {
      id: 'friend', count: 1, english: true, character: 'FRIEND', look: 'friend_look',
      ask: { ja: 'そこで出会う友だちは、どんな動物？', en: 'Who does the hero meet there?' },
      example: { ja: 'ウサギ', en: 'Rabbit' },
      default: { ja: 'ウサギ', en: 'rabbit' },
    },
    { id: 'friend_look', count: 1, hidden: true, ask: { ja: '友だちの見た目', en: 'How the friend looks' }, example: { ja: '', en: '' }, default: { ja: 'a small white rabbit', en: 'a small white rabbit' } },
  ],
  cast: 'HERO: a {animal_en}, the hero, drawn as {hero_gender_en}.\nFRIEND: the {friend_en} the hero meets: {friend_look}.',
  cover: 'The {animal_en} setting off happily toward {place_en}.',
  coverCast: ['HERO'],
  back: 'A small footprint trail leading home.',
  scenes: [
    {
      id: 'morning', title: 'あさ', layout: 'classic', needs: ['animal', 'hero_gender'], cast: ['HERO'],
      writing: { ja: '{me}の いつもの あさを、一文で。', en: 'One sentence about an ordinary morning, in the first person ({me}).' },
      noteWriting: { ja: '{animal}が 目をさます 場面。', en: 'The {animal} waking up.' },
      direction: 'Morning light; the {animal_en} at home.',
    },
    {
      id: 'set-off', title: 'しゅっぱつ', layout: 'wide', wordsAt: 'top-left', needs: ['place'], cast: ['HERO'],
      words: { ja: '{me}は {place}へ でかけました。', en: 'So {me} set off for {place}.' },
      note: { ja: '{place}へ むかう {animal}', en: 'The {animal} on the way to {place}' },
      direction: 'The {animal_en} walking toward {place_en}.',
    },
    {
      id: 'meet', title: 'であい', layout: 'classic', needs: ['friend'], cast: ['HERO', 'FRIEND'],
      words: { ja: 'そこで、{friend}に であいました。', en: 'There, {me} met a {friend}.' },
      note: { ja: '{animal}と {friend}が であう', en: 'The {animal} meets the {friend}' },
      direction: 'At {place_en}, the {animal_en} and the {friend_en} meet.',
    },
    {
      id: 'together', title: 'いっしょに', layout: 'classic', needs: ['friend'], cast: ['HERO', 'FRIEND'],
      writing: { ja: 'ふたりで あそぶ 場面を 一文で。', en: 'One sentence about the two of them playing together.' },
      noteWriting: { ja: 'ふたりが あそぶ 場面。', en: 'The two of them playing.' },
      direction: 'The {animal_en} and the {friend_en} playing at {place_en}.',
    },
    {
      id: 'message', title: 'メッセージ', layout: 'classic', needs: [], cast: [], handwritten: true,
      note: { ja: '夕やけの 帰り道', en: 'The way home at sunset' },
      direction: 'A quiet sunset path home.',
    },
  ],
  guide: 'Ask the questions in order, then write the pages the answers need. Keep the last words page blank for handwriting.',
};
