import { useEffect, useRef, useState } from 'react';
import { BACK, COVER, QUEUED, SHEET, type Book } from './data';
import type { Strings } from './i18n';

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/** Linear to 90% at the usual time, then creeping toward 97%, so a slow picture never looks finished or stuck. */
const share = (elapsed: number, takes: number) =>
  elapsed < takes ? 0.9 * (elapsed / takes) : 0.9 + 0.07 * (1 - Math.exp(-(elapsed - takes) / takes));

/** The state of one picture being drawn: waiting its turn, or a bar with the time it usually still needs. */
export function Drawing({ book, target, t, className = 'drawing' }: { book: Book; target: string; t: Strings; className?: string }) {
  const pending = book.pending[target];
  const drawing = pending && pending !== QUEUED ? book.drawing?.[target] : undefined;
  const now = useNow(!!drawing);
  if (!pending) return null;
  if (!drawing) return <span className={className} role="status"><span className="drawing-dot" />{t.waiting}</span>;
  // A browser clock behind the server's would otherwise start below zero.
  const elapsed = Math.max(0, now - drawing.at);
  const left = Math.ceil((drawing.takes - elapsed) / 5000) * 5;
  return <span className={className} role="status">
    <span className="drawing-dot" />
    <span>{left > 5 ? t.drawingLeft(left) : t.almost}</span>
    <span className="drawing-bar" aria-hidden="true"><span style={{ width: `${share(elapsed, drawing.takes) * 100}%` }} /></span>
  </span>;
}

const bookTargets = (book: Book) => [SHEET, ...book.order, COVER, BACK];

/** While several pictures are on their way, how many of them are done; the total is the most seen pending since the run began. */
export function BookProgress({ book, t }: { book: Book; t: Strings }) {
  const pending = bookTargets(book).filter((target) => book.pending[target]).length;
  const total = useRef(0);
  if (!pending) total.current = 0;
  else total.current = Math.max(total.current, pending);
  if (total.current < 2) return null;
  const done = total.current - pending;
  return <div className="book-progress" role="status">
    <span className="drawing-dot" />
    <span>{t.bookProgress(done, total.current)}</span>
    <span className="drawing-bar" aria-hidden="true"><span style={{ width: `${(done / total.current) * 100}%` }} /></span>
  </div>;
}
