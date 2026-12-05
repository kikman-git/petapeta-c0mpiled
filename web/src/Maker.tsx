import { CreditBalance } from './CreditBalance';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { BookProgress } from './Progress';
import { lastView, pageLabel, PageTurner, spreadOfView, SpreadView, Thumbs, type Editing, type Region } from './BookView';
import { Chat, type Live } from './Chat';
import { BACK, COVER, reasonOf, restoreBook, saveCover, saveWords, say, shapeStyle, watchBook, watchMessages, type Book, type ChatMessage, type Said } from './data';
import { strings, type Lang } from './i18n';
import { openBook } from './main';
import { Reader } from './Reader';
import { StylePreview, type Preview } from './Styles';
import { Talk } from './Talk';
import { Icon } from './ui/Icon';
import { bookFonts, fontOf } from '../../backend/functions/src/fonts';
import { canTalk, unlockSound } from './voice';

const viewOf = (book: Book, target: string, otherwise: number) =>
  target === COVER ? 0 : target === BACK ? lastView(book) : book.order.includes(target) ? book.order.indexOf(target) + 1 : otherwise;

export function Maker({ id, uid, lang }: { id: string; uid: string; lang: Lang }) {
  const [book, setBook] = useState<Book | null | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [live, setLive] = useState<Live | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [failed, setFailed] = useState<{ said: Said; base: number } | null>(null);
  const [view, setView] = useState(0);
  const [region, setRegion] = useState<Region | null>(null);
  const [reading, setReading] = useState(() => location.hash.endsWith('/read'));
  const [bookOpen, setBookOpen] = useState(false);
  const [talkChosen, setTalkChosen] = useState<boolean | null>(null);
  const current = useRef(book);
  current.current = book;
  const t = strings[book?.lang ?? lang];

  useEffect(() => watchBook(id, setBook, () => setBook(null)), [id]);
  useEffect(() => watchMessages(id, uid, setMessages, () => setError(t.loadFailed)), [id, uid, t]);
  useEffect(() => { if (book?.title) document.title = `${book.title.replace(/\s*\n\s*/g, ' ')}｜ぺたぺた`; }, [book?.title]);

  if (book === undefined) return <p className="loading" role="status">{t.opening}</p>;
  if (book === null) return <p className="loading" role="alert">{t.notFound} <button className="quiet" onClick={() => openBook(null)}>{t.back}</button></p>;

  const shown = Math.min(view, lastView(book));
  const focus = spreadOfView(book, shown);
  const mark = region && region.spread === focus ? region : null;
  const edit: Editing = { region: mark, setRegion, saveWords: (spread, words) => saveWords(book.id, spread, words), saveCover: (field, value) => saveCover(book.id, field, value) };
  const turnTo = (next: number) => { setView(next); setRegion(null); };

  async function deliver(said: Said) {
    if (live || restoring || !book) return;
    setError('');
    setFailed(null);
    setLive({ user: said.text, text: '', step: '', base: messages.length });
    try {
      await say(said, (chunk) => {
        if (chunk.type === 'text') setLive((now) => now && { ...now, text: now.text + chunk.delta, step: '' });
        else if (chunk.type === 'step') setLive((now) => now && { ...now, step: chunk.text });
        else setView((now) => viewOf(current.current ?? book, chunk.spread, now));
      });
      setRegion(null);
    } catch (problem) {
      const reason = reasonOf(problem) as keyof typeof t.errors;
      setError(t.errors[reason] ?? t.errors.fallback);
      setFailed({ said, base: messages.length });
    } finally {
      setLive(null);
    }
  }
  async function goBack(message: string) {
    if (live || restoring || !book) return;
    setError('');
    setFailed(null);
    setRestoring(true);
    try { await restoreBook(book.id, message); setRegion(null); }
    catch (problem) {
      const reason = reasonOf(problem) as keyof typeof t.errors;
      setError(t.errors[reason] ?? t.errors.fallback);
    } finally {
      setRestoring(false);
    }
  }
  const talking = canTalk && (talkChosen ?? !!book.talk);
  const send = (text: string, pick?: string) => void deliver({ book: book.id, text, pick, focus, region: mark?.points, talk: talking });
  const previewing = { preview, setPreview };
  // A dropped connection can still have been answered; then the reply is in the thread and there is nothing to resend.
  const unsent = failed && messages.length < failed.base + 2 ? failed.said : null;

  const complete = book.order.length > 0 && book.order.every((spread) => book.pictures[spread]);
  return <div className="maker" data-book-open={bookOpen || undefined} style={{ ...shapeStyle(book.format), '--book': `"${bookFonts[fontOf(book.font)].family}", serif` } as CSSProperties}>
    <header className="bar">
      <button className="quiet" onClick={() => openBook(null)}><Icon name="shelf" size={17} />{t.back}</button>
      <h1>{book.title || t.untitled}</h1>
      <div className="bar-actions"><CreditBalance key={uid} uid={uid} t={t} />
      <button className={complete ? 'primary' : 'quiet'} disabled={!book.order.length} onClick={() => setReading(true)}><Icon name="book" size={17} />{t.read}</button></div>
    </header>
    {talking ? <Talk book={book} messages={messages} live={live} error={error} restoring={restoring} t={t} send={send} previewing={previewing}
      show={(target) => { setPreview(null); turnTo(viewOf(book, target, shown)); }} leave={() => setTalkChosen(false)} />
      : <Chat book={book} messages={messages} live={live} error={unsent || !failed ? error : ''} t={t} send={send}
        unsent={unsent?.text ?? null} retry={() => unsent && void deliver(unsent)}
        chip={focus ? t.aboutPages(pageLabel(book, shown, t)) : pageLabel(book, shown, t)} marked={!!mark} clearMark={() => setRegion(null)}
        restore={(message) => void goBack(message)} restoring={restoring} previewing={previewing} talk={() => { unlockSound(); setTalkChosen(true); }} />}
    <section className="stage" aria-label={book.title || t.untitled}>
      <button className="stage-close quiet" onClick={() => setBookOpen(false)}><Icon name="close" size={18} />{t.close}</button>
      {preview ? <StylePreview book={book} t={t} preview={preview} setPreview={setPreview} openBook={() => setBookOpen(true)} /> : <>
        <div className="stage-book" onClick={() => setBookOpen(true)} title={t.openBook}>
          <SpreadView book={book} view={shown} t={t} edit={edit} />
        </div>
        <BookProgress book={book} t={t} />
        <PageTurner book={book} view={shown} setView={turnTo} t={t} />
        <Thumbs book={book} view={shown} setView={turnTo} t={t} />
      </>}
    </section>
    {reading && <Reader book={book} t={t} close={() => setReading(false)} />}
  </div>;
}
