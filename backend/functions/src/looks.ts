import type { Lang } from './book';

export interface LookDef { id: string; name: Record<Lang, string>; prompt: string }

export const LOOKS: LookDef[] = [
  { id: 'gouache', name: { ja: 'やわらかガッシュ', en: 'Soft gouache' }, prompt: 'Gouache picture-book illustration.' },
  { id: 'pencil', name: { ja: '色えんぴつ', en: 'Coloured pencil' }, prompt: 'Coloured pencil picture-book illustration.' },
  { id: 'watercolor', name: { ja: '水彩とペン', en: 'Ink and watercolour' }, prompt: 'Ink and watercolour picture-book illustration.' },
  { id: 'paper', name: { ja: 'きり絵', en: 'Cut paper' }, prompt: 'Cut-paper collage picture-book illustration.' },
  { id: 'crayon', name: { ja: 'クレヨン', en: 'Crayon and pastel' }, prompt: 'Crayon picture-book illustration.' },
];

export const lookOf = (id: string | undefined) => LOOKS.find(look => look.id === id);
