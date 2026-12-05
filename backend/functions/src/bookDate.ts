import type { Lang } from './book';

export function bookDate(ms: number, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === 'ja' ? 'ja-JP' : 'en-US', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: lang === 'ja' ? 'numeric' : 'long', day: 'numeric',
  }).format(ms);
}
