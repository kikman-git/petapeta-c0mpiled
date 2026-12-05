import { useEffect, useState } from 'react';
import { lastView, PageTurner, SpreadView } from './BookView';
import { downloadBookPdf, shapeStyle, type Book } from './data';
import type { Strings } from './i18n';
import { Icon } from './ui/Icon';

interface Turn { from: number; to: number }

const STACKED = '(max-width: 860px) and (orientation: portrait)';
const STILL = '(prefers-reduced-motion: reduce)';

function Half({ book, view, side, face, shade, t }: { book: Book; view: number; side: 'left' | 'right'; face?: 'front' | 'back'; shade?: 'revealed' | 'covered'; t: Strings }) {
  return <div className="half" data-side={side} data-face={face} data-shade={shade}><SpreadView book={book} view={view} t={t} /></div>;
}

export function Reader({ book, t, close }: { book: Book; t: Strings; close(): void }) {
  const [view, setView] = useState(0);
  const [turn, setTurn] = useState<Turn | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const last = lastView(book);
  const canExport = book.order.length > 0 && book.order.every(id => book.pictures[id]);

  async function exportPdf() {
    setExporting(true);
    setExportFailed(false);
    try { await downloadBookPdf(book.id); }
    catch { setExportFailed(true); }
    finally { setExporting(false); }
  }

  function go(to: number) {
    const next = Math.min(last, Math.max(0, to));
    if (turn || next === view) return;
    if (Math.abs(next - view) !== 1 || window.matchMedia(STACKED).matches || window.matchMedia(STILL).matches) setView(next);
    else setTurn({ from: view, to: next });
  }
  function land() {
    if (!turn) return;
    setView(turn.to);
    setTurn(null);
  }
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight' || (event.key === ' ' && !(event.target instanceof HTMLButtonElement))) go(view + 1);
      else if (event.key === 'ArrowLeft') go(view - 1);
      else if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const showing = turn?.to ?? view;
  const forward = !!turn && turn.to > turn.from;
  return <div className="reader" role="dialog" aria-modal="true" aria-label={book.title} style={shapeStyle(book.format)}>
    {canExport && <div className="reader-export">
      <button className="quiet" disabled={exporting} onClick={exportPdf}>
        <Icon name="download" size={18} />{exporting ? t.exportingPdf : t.exportPdf}
      </button>
      {exportFailed && <p role="alert">{t.printFailed}</p>}
    </div>}
    <button className="reader-close quiet" onClick={close}><Icon name="close" size={18} />{t.close}</button>
    <div className="reader-stage">
      <div className="flipbook" data-closed={showing <= 0 ? 'front' : showing >= last ? 'back' : undefined} key={turn ? 'turning' : view}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          go(view <= 0 ? 1 : view >= last ? last - 1 : view + (event.clientX < box.left + box.width / 2 ? -1 : 1));
        }}>
        {turn ? <>
          <Half book={book} t={t} side="left" view={forward ? turn.from : turn.to} shade={forward ? 'covered' : 'revealed'} />
          <Half book={book} t={t} side="right" view={forward ? turn.to : turn.from} shade={forward ? 'revealed' : 'covered'} />
          <div className={`leaf ${forward ? 'forward' : 'backward'}`} onAnimationEnd={(event) => { if (event.target === event.currentTarget) land(); }}>
            <Half book={book} t={t} face="front" side={forward ? 'right' : 'left'} view={turn.from} />
            <Half book={book} t={t} face="back" side={forward ? 'left' : 'right'} view={turn.to} />
          </div>
        </> : <SpreadView book={book} view={view} t={t} />}
      </div>
    </div>
    <PageTurner book={book} view={showing} setView={go} t={t} />
  </div>;
}
