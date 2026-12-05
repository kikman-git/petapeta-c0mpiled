import { useEffect, useState } from 'react';
import { CreditBalance } from './CreditBalance';
import { signOut } from './cloud/session';
import { coverRef, createBook, deleteBook, pictureUrl, watchBooks, type Book } from './data';
import { strings, type Lang } from './i18n';
import { openBook } from './main';
import { Icon } from './ui/Icon';
import { scenarios } from '../../backend/functions/src/scenarios';
import { themes } from '../../backend/functions/src/themes';
import { canTalk, unlockSound } from './voice';

export function Shelf({ uid, name, lang, setLang }: { uid: string; name: string; lang: Lang; setLang: (lang: Lang) => void }) {
  const t = strings[lang];
  const [books, setBooks] = useState<Book[] | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [voice, setVoice] = useState(false);
  const starters = Object.values(scenarios).filter(item => item.audience !== 'child');
  const picker = books !== null && (!books.length || choosing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<string[]>([]);
  useEffect(() => watchBooks(uid, setBooks, () => setError(t.loadFailed)), [uid, t]);

  async function start(starter: string) {
    if (voice) unlockSound();
    setBusy(true);
    setError('');
    try { openBook(await createBook(lang, voice, starter)); }
    catch { setError(t.startFailed); setBusy(false); }
  }
  async function remove(book: Book) {
    if (removing.includes(book.id) || !window.confirm(t.removeAsk)) return;
    setError('');
    setRemoving((now) => [...now, book.id]);
    try { await deleteBook(book.id); }
    catch {
      setError(t.removeFailed);
      setRemoving((now) => now.filter((id) => id !== book.id));
    }
  }

  return <div className="shelf">
    <header className="bar">
      <span className="wordmark"><Icon name="book" size={26} />ぺたぺた</span>
      <div className="bar-actions">
        <CreditBalance key={uid} uid={uid} t={t} />
        <button className="quiet" onClick={() => setLang(lang === 'ja' ? 'en' : 'ja')} lang={lang === 'ja' ? 'en' : 'ja'}>{lang === 'ja' ? 'English' : '日本語'}</button>
        <button className="quiet" onClick={() => void signOut()} title={name}>{t.signOut}</button>
      </div>
    </header>
    <main>
      <section className="shelf-hero">
        <h1>{t.shelf}</h1>
        {books && !picker && <button className="primary" onClick={() => setChoosing(true)}><Icon name="plus" size={18} />{t.newBook}</button>}
        {picker && <>
          <p>{books.length ? t.pickCover : t.firstCover}</p>
          <div className="starter-covers">
            {starters.slice(0, 2).map(item => <button key={item.id} disabled={busy} className="starter" onClick={() => void start(item.id)}>
              <span className="starter-jacket" data-story={item.id}>
                <strong>{item.title[lang]}</strong>
                <img alt="" src="/illustrations/little-adventure.webp" />
              </span>
              <small>{item.card.sub[lang]}</small>
            </button>)}
          </div>
          <div className="starter-options">
            <button disabled={busy} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{t.moreThemes}<Icon name="chevronDown" size={16} /></button>
            {expanded && starters.slice(2).map(item => <button key={item.id} disabled={busy} onClick={() => void start(item.id)}>{item.card.title[lang]}<Icon name="chevron" size={16} /></button>)}
            {expanded && themes.map(item => <button key={item.id} disabled={busy} onClick={() => void start(item.id)}>{item.title[lang]}<Icon name="chevron" size={16} /></button>)}
            <button disabled={busy} onClick={() => void start('own')}><Icon name="brush" size={16} />{t.ownIdea}</button>
            {canTalk && <label><input type="checkbox" checked={voice} disabled={busy} onChange={event => setVoice(event.target.checked)} />{t.newBookTalking}</label>}
            {!!books.length && <button className="quiet" disabled={busy} onClick={() => setChoosing(false)}>{t.back}</button>}
          </div>
        </>}
        {(!books || busy) && !error && <p role="status">{busy ? t.opening : t.loading}</p>}
      </section>
      {error && <p role="alert" className="error">{error}</p>}
      <ul className="volumes">
        {(!picker ? books : [])?.map((book) => {
          const cover = pictureUrl(coverRef(book) ?? book.pictures.look0, 256);
          const drawn = book.order.filter((id) => book.pictures[id]).length;
          const ready = book.order.length > 0 && drawn === book.order.length;
          const going = removing.includes(book.id);
          return <li key={book.id} data-removing={going || undefined} aria-busy={going || undefined}>
            <button className="volume" disabled={going} onClick={() => openBook(book.id, ready)}>
              <span className="jacket">{cover ? <img src={cover} alt="" /> : <Icon name="book" size={36} />}</span>
              <strong>{book.title || t.untitled}</strong>
              <small>{going ? t.removing : ready ? t.read : t.resume}</small>
            </button>
            {!going && <button className="volume-remove quiet" aria-label={t.remove} title={t.remove} onClick={() => void remove(book)}><Icon name="trash" size={15} /></button>}
          </li>;
        })}
      </ul>
    </main>
  </div>;
}
