import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { downloadPrint, KDP_PAGES, LOOK_TARGETS, pictureUrl, SHEET, sizeLabel, TRIMS, VERSIONS_KEPT, type Book, type ChatMessage, type Format } from './data';
import type { Strings } from './i18n';
import { FontCard } from './FontCard';
import { Drawing } from './Progress';
import { Icon } from './ui/Icon';
import { Peta } from './ui/Peta';
import { LOOKS } from '../../backend/functions/src/looks';
import { StylesCard, type Preview } from './Styles';
import { themes } from '../../backend/functions/src/themes';
import { canTalk } from './voice';
import { repliesFor } from './replies';

export interface Live { user: string; text: string; step: string; base: number }

interface Previewing { preview: Preview | null; setPreview(preview: Preview | null): void }

export function ReplyPills({ message, send, talk }: { message: ChatMessage; send(text: string): void; talk?: boolean }) {
  const replies = repliesFor(message);
  if (!replies.length) return null;
  return <div className={talk ? 'replies talk-replies' : 'replies'}>
    {replies.map(reply => <button key={reply} onClick={() => send(reply)}>{reply}</button>)}
  </div>;
}

export function CardView({ message, book, t, active, send, previewing, numbered }: { message: ChatMessage; book: Book; t: Strings; active: boolean; send(text: string, pick?: string): void; previewing: Previewing; numbered?: boolean }) {
  const [showThemes, setShowThemes] = useState(false);
  const card = message.card;
  if (!card) return null;
  if (card.kind === 'font') return <FontCard book={book} card={card} active={active} send={send} />;
  if (card.kind === 'styles') return <StylesCard book={book} t={t} active={active} send={send} numbered={numbered} {...previewing} />;
  if (card.kind === 'start') {
    const open = active && !book.theme && !book.scenario && !book.order.length;
    return <div className="card start-card">
      {card.options.map((option) => <button key={option.id} disabled={!open} onClick={() => send(option.title, option.id)}>
        <span className="start-icon"><Icon name={option.icon === 'letter' ? 'heart' : 'brush'} size={22} /></span>
        <strong>{option.title}</strong><small>{option.sub}</small>
      </button>)}
      <button className="theme-toggle" disabled={!open} aria-expanded={showThemes} onClick={() => setShowThemes(!showThemes)}>
        <Icon name="book" size={18} /><strong>{t.moreThemes}</strong>
      </button>
      {showThemes && themes.map(theme => <button key={theme.id} disabled={!open} onClick={() => send(theme.title[book.lang], theme.id)}>
        <strong>{theme.title[book.lang]}</strong><small>{theme.sub[book.lang]}</small>
      </button>)}
    </div>;
  }
  if (card.kind === 'looks') {
    return <div className="card looks-card" data-count={book.looks.length}>
      {book.looks.map((look, index) => {
        const target = LOOK_TARGETS[index];
        const url = pictureUrl(book.pictures[target]);
        const chosen = book.look === index;
        return <button key={look.id} disabled={!active || !url || !!book.pending[target]} data-chosen={chosen || undefined} title={chosen ? t.chosen : t.choose}
          onClick={() => send(book.lang === 'ja' ? `「${look.name}」にします` : `I'll take "${look.name}"`)}>
          <span className="look-art"><span className="look-number">{index + 1}</span>{url && <img src={url} alt={look.name} />}<Drawing book={book} target={target} t={t} className="card-drawing" /></span>
          <strong>{look.name}</strong>
        </button>;
      })}
    </div>;
  }
  if (card.kind === 'format') {
    return <div className="card format-card">
      {(['landscape', 'portrait'] as Format[]).map((format) => {
        const chosen = book.format === format;
        return <button key={format} disabled={!active} data-chosen={chosen || undefined} title={chosen ? t.chosenFormat : t.choose}
          onClick={() => send(t.pickFormat(t.formats[format]))}>
          <span className="format-shape"><span style={{ '--w': TRIMS[format].width, '--h': TRIMS[format].height } as Record<string, number>} /></span>
          <strong>{t.formats[format]}</strong><small>{sizeLabel(format)}</small>
        </button>;
      })}
    </div>;
  }
  if (card.kind === 'print') return book.print ? <PrintCard book={book} t={t} /> : null;
  const sheet = pictureUrl(book.pictures[SHEET]);
  return <figure className="card sheet-card">
    <span className="sheet-art">{sheet && <img src={sheet} alt={t.cast} />}<Drawing book={book} target={SHEET} t={t} className="card-drawing" /></span>
    <figcaption>{t.cast}</figcaption>
  </figure>;
}

function PrintCard({ book, t }: { book: Book; t: Strings }) {
  const [failed, setFailed] = useState(false);
  const print = book.print!;
  const outside = print.pages < KDP_PAGES.min || print.pages > KDP_PAGES.max;
  const get = (file: 'interior' | 'cover') => { setFailed(false); downloadPrint(book.id, file).catch(() => setFailed(true)); };
  return <div className="card print-card">
    <p>{t.printLead(print.pages, `${t.formats[print.format]} ${sizeLabel(print.format)}`)}</p>
    {outside && <p className="warn">{t.printPages(KDP_PAGES.min, KDP_PAGES.max)}</p>}
    <div className="print-files">
      <button onClick={() => get('interior')}><Icon name="book" size={16} />{t.interiorPdf}</button>
      <button onClick={() => get('cover')}><Icon name="book" size={16} />{t.coverPdf}</button>
    </div>
    {book.updatedAt > print.at + 60_000 && <p>{t.printStale}</p>}
    {failed && <p className="warn" role="alert">{t.printFailed}</p>}
  </div>;
}

function BackHere({ t, open, busy, restore }: { t: Strings; open: boolean; busy: boolean; restore(): void }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => { if (!open) setAsking(false); }, [open]);
  if (!asking) return <button className="back-here quiet" disabled={busy} onClick={(event) => { event.stopPropagation(); setAsking(true); }}><Icon name="undo" size={13} />{t.backHere}</button>;
  return <div className="back-ask" onClick={(event) => event.stopPropagation()}>
    <span>{t.backAsk}</span>
    <button className="primary" disabled={busy} onClick={() => { setAsking(false); restore(); }}>{t.backGo}</button>
    <button className="quiet" onClick={() => setAsking(false)}>{t.backKeep}</button>
  </div>;
}

export function Chat({ book, messages, live, error, unsent, retry, t, chip, marked, clearMark, send, restore, restoring, previewing, talk }: {
  book: Book; messages: ChatMessage[]; live: Live | null; error: string; unsent: string | null; retry(): void; t: Strings;
  chip: string; marked: boolean; clearMark(): void; send(text: string, pick?: string): void;
  restore(message: string): void; restoring: boolean; previewing: Previewing; talk(): void;
}) {
  const [draft, setDraft] = useState('');
  const [opened, setOpened] = useState<string | null>(null);
  const followReplies = useRef(true);
  const end = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const selectedLook = previewing.preview?.look;
  const style = selectedLook != null ? LOOKS[selectedLook]?.name[book.lang] : null;
  const busy = !!live || restoring;
  // Mirrors pruneVersions: only the newest saved copies are kept on the server.
  const restorable = new Set(messages.filter((message) => message.restorable).slice(-VERSIONS_KEPT).map((message) => message.id));
  const showUser = live && messages.length < live.base + 1;
  const showReply = live && messages.length < live.base + 2;
  const lastId = messages.at(-1)?.id;
  useEffect(() => { if (followReplies.current) end.current?.scrollIntoView({ block: 'end' }); }, [messages.length, live?.text, live?.step, book.pictures, book.pending, error]);
  useLayoutEffect(() => {
    const area = field.current;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${Math.min(area.scrollHeight, 160)}px`;
  }, [draft]);

  function submit() {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft('');
    followReplies.current = true;
    send(text);
  }

  return <section className="chat" aria-label={t.chat}>
    <div className="thread" onScroll={event => {
      const thread = event.currentTarget;
      followReplies.current = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 48;
    }}>
      {messages.map((message) => message.restored !== undefined ? <div key={message.id} className="went-back" role="note">
        <span><Icon name="undo" size={13} />{message.text}</span>
        {message.id === lastId && restorable.has(message.id) && <button className="quiet" disabled={busy} onClick={() => restore(message.id)}>{t.undoBack}</button>}
      </div> : <article key={message.id} className={`message ${message.role}`} data-open={opened === message.id || undefined}
        onClick={message.role === 'user' && restorable.has(message.id) ? () => setOpened(opened === message.id ? null : message.id) : undefined}>
        {message.role === 'assistant' && <Peta />}
        <div className="said">
          <p>{message.text}</p>
          <CardView message={message} book={book} t={t} active={!busy && (message.card?.kind !== 'font' || message.id === lastId)} send={send} previewing={previewing} />
          {message.id === lastId && !busy && <ReplyPills message={message} send={send} />}
        </div>
        {message.role === 'user' && restorable.has(message.id) && <BackHere t={t} open={opened === message.id} busy={busy} restore={() => { setOpened(null); restore(message.id); }} />}
      </article>)}
      {showUser && <article className="message user"><div className="said"><p>{live.user}</p></div></article>}
      {showReply && <article className="message assistant" aria-live="polite">
        <Peta />
        <div className="said">
          {live.text && <p>{live.text}</p>}
          <p className="working"><span className="drawing-dot" />{live.step || t.thinking}</p>
        </div>
      </article>}
      {unsent && !live && <article className="message user unsent"><div className="said"><p>{unsent}</p></div></article>}
      {error && !live && <div className="chat-error" role="alert">
        <p>{error}</p>
        {unsent && <button className="quiet" onClick={retry}><Icon name="rotate" size={15} />{t.retry}</button>}
      </div>}
      <div ref={end} />
    </div>
    {style ? <div className="composer style-confirm">
      <button className="primary" disabled={busy} onClick={() => {
        followReplies.current = true;
        previewing.setPreview(null);
        send(t.tryStyle(style));
      }}>{t.confirmStyle(style)}</button>
      <button className="quiet" onClick={() => previewing.setPreview(null)}>{t.close}</button>
    </div> : <form className="composer" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <div className="chips">
        <span className="chip">{chip}</span>
        {marked && <span className="chip marked"><Icon name="loop" size={13} />{t.marked}<button type="button" aria-label={t.clearMark} onClick={clearMark}><Icon name="close" size={12} /></button></span>}
      </div>
      <div className="composer-row">
        <textarea ref={field} rows={1} value={draft} placeholder={t.placeholder} aria-label={t.placeholder} maxLength={6000}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); } }} />
        {canTalk && <button className="mic" type="button" aria-label={t.talk} title={t.talk} onClick={talk}><Icon name="mic" size={19} /></button>}
        <button className="send" type="submit" disabled={busy || !draft.trim()} aria-label={t.send}><Icon name="send" size={18} /></button>
      </div>
    </form>}
  </section>;
}
