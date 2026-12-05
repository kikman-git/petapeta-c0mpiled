import { useState } from 'react';
import { bookFonts, fontOf, type BookFont } from '../../backend/functions/src/fonts';
import type { Book, Card } from './data';

export function FontCard({ book, card, active, send }: {
  book: Book; card: Extract<Card, { kind: 'font' }>; active: boolean; send(text: string, pick: string): void;
}) {
  const [selected, select] = useState(card.suggested);
  const [more, expand] = useState(false);
  const current = fontOf(card.current);
  const ja = book.lang === 'ja';
  const sample = (id: BookFont, label: string) => <figure>
    <figcaption>{label} · {bookFonts[id].name[book.lang]}</figcaption>
    <blockquote style={{ fontFamily: `"${bookFonts[id].family}", serif` }}>{card.sample}</blockquote>
  </figure>;

  return <div className="card font-card">
    {sample(current, ja ? '現在の文字' : 'Current')}
    {selected !== current && sample(selected, ja ? 'プレビュー' : 'Preview')}
    {active && <>
      <button className="quiet" aria-expanded={more} onClick={() => expand(!more)}>{ja ? 'ほかの文字を見る' : 'Explore lettering'}</button>
      {more && <div className="font-options">{(Object.keys(bookFonts) as BookFont[]).map(id =>
        <button key={id} aria-pressed={id === selected} onClick={() => select(id)}>{bookFonts[id].name[book.lang]}</button>)}</div>}
      {selected !== current && <button className="primary" onClick={() => send(ja ? `絵本全体に${bookFonts[selected].name.ja}を使う` : `Use ${bookFonts[selected].name.en} throughout`, `font:${selected}`)}>{ja ? '絵本全体に使う' : 'Use throughout the book'}</button>}
      <button onClick={() => send(ja ? '今のまま' : 'Keep my lettering', 'font:keep')}>{ja ? '今のまま' : 'Keep current'}</button>
    </>}
  </div>;
}
