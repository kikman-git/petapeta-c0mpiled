import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { session, startSession } from './cloud/session';
import { useStore } from './cloud/store';
import { strings, type Lang } from './i18n';
import { Maker } from './Maker';
import { navigate, SIGN_IN, usePath } from './nav';
import { Shelf } from './Shelf';
import { initialLanguage, Landing, languageKey } from './ui/Landing';
import { SignInPage } from './ui/SignInPage';
import './app.css';

const bookInHash = () => /^#\/b\/([\w-]{1,64})(?:\/read)?$/.exec(location.hash)?.[1] ?? null;
export const openBook = (id: string | null, read = false) => { location.hash = id ? `/b/${id}${read ? '/read' : ''}` : ''; };

function App() {
  const account = useStore(session);
  const [book, setBook] = useState(bookInHash);
  const [lang, setLang] = useState<Lang>(initialLanguage);
  const path = usePath();
  useEffect(() => {
    startSession();
    const sync = () => setBook(bookInHash());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { if (account.signedIn && path !== '/') navigate('/', true); }, [account.signedIn, path]);
  const changeLang = (next: Lang) => {
    setLang(next);
    try { localStorage.setItem(languageKey, next); } catch { /* storage may be blocked */ }
  };
  if (!account.ready) return <p className="loading" role="status">{strings[lang].loading}</p>;
  if (!account.signedIn || !account.uid) return path === SIGN_IN ? <SignInPage language={lang} setLanguage={changeLang} /> : <Landing language={lang} setLanguage={changeLang} />;
  return book
    ? <Maker key={book} id={book} uid={account.uid} lang={lang} />
    : <Shelf uid={account.uid} name={account.displayName} lang={lang} setLang={changeLang} />;
}

createRoot(document.getElementById('root')!).render(<App />);
