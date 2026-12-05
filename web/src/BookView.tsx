import { bookDate } from '../../backend/functions/src/bookDate';
import { useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { BACK, COVER, coverRef, pictureUrl, type Book, type Point, type Spread } from './data';
import type { Strings } from './i18n';
import { Icon } from './ui/Icon';
import { Drawing } from './Progress';
import { blendOf, coverInk, INK_HEX, HAZE } from '../../backend/functions/src/tone';

export interface Region { spread: string; points: Point[] }
export interface Editing {
  region: Region | null; setRegion(region: Region | null): void;
  saveWords(spread: string, words: string): Promise<unknown>;
  saveCover(field: 'title' | 'author', value: string): Promise<unknown>;
}

/** View 0 is the cover, 1..n the spreads, n+1 the back cover. */
export const lastView = (book: Book) => book.order.length + 1;
export const spreadOfView = (book: Book, view: number): string | null => book.order[view - 1] ?? null;
export const pageLabel = (book: Book, view: number, t: Strings) =>
  view <= 0 ? t.cover : view > book.order.length ? t.backCover : `${view * 2 - 1}-${view * 2}`;

/** Japanese has no spaces, so a sentence is kept together and lines break between sentences; a quotation counts as one sentence. */
function phrases(line: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '「' || char === '『') depth++;
    else if (char === '」' || char === '』') depth = Math.max(0, depth - 1);
    const ends = depth === 0 && '。！？!?」』'.includes(char) && !'。！？!?」』'.includes(line[i + 1] ?? '');
    if (ends) { parts.push(line.slice(start, i + 1)); start = i + 1; }
  }
  if (start < line.length) parts.push(line.slice(start));
  return parts;
}
export const lines = (words: string) => words.split('\n').map((line, index) =>
  <span className="line" key={index}>{phrases(line).map((part, at) => <span key={at}>{part}</span>)}</span>);

export const sizeOf = (words: string, lang: string) => {
  const length = words.length / (lang === 'en' ? 2.2 : 1);
  return length <= 28 ? 'xl' : length <= 64 ? 'l' : length <= 120 ? 'm' : 's';
};

function Picture({ book, target, note, t, edit }: { book: Book; target: string; note: string; t: Strings; edit?: Editing }) {
  const url = pictureUrl(book.pictures[target]);
  const displayed = useRef({ target, url });
  useEffect(() => {
    if (displayed.current.target !== target) displayed.current = { target, url };
  }, [target, url]);
  const pending = book.pending[target];
  const error = book.errors[target];
  const [draft, setDraft] = useState<Point[] | null>(null);
  const points = draft ?? (edit?.region?.spread === target ? edit.region.points : null);
  const canMark = !!edit && !!url && !pending;

  function at(event: PointerEvent<SVGSVGElement>): Point {
    const box = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    return { x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) };
  }
  function finish() {
    if (!draft || !edit) return;
    const xs = draft.map((p) => p.x), ys = draft.map((p) => p.y);
    const big = draft.length >= 8 && Math.max(...xs) - Math.min(...xs) > 0.03 && Math.max(...ys) - Math.min(...ys) > 0.03;
    edit.setRegion(big ? { spread: target, points: draft } : null);
    setDraft(null);
  }

  return <div className="picture" data-pending={pending ? '' : undefined}>
    {url && <img key={url} src={url} alt={note} draggable={false} onLoad={event => {
      if (edit && displayed.current.target === target && displayed.current.url !== url) event.currentTarget.classList.add('fresh-illustration');
      displayed.current = { target, url };
    }} />}
    {!url && note && <div className="pencil-note"><small><Icon name="brush" size={13} />{t.note}</small><p>{note}</p></div>}
    <Drawing book={book} target={target} t={t} />
    {error && !pending && <p className="picture-error" role="alert">{error === 'refused' ? t.refused : t.failed}</p>}
    {canMark && <svg className="loop" viewBox="0 0 1 1" preserveAspectRatio="none" aria-label={t.loopHint}
      onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); setDraft([at(event)]); }}
      onPointerMove={(event) => { if (draft && event.currentTarget.hasPointerCapture(event.pointerId) && draft.length < 400) setDraft([...draft, at(event)]); }}
      onPointerUp={finish} onPointerCancel={() => setDraft(null)}>
      <title>{t.loopHint}</title>
      {points && points.length > 1 && <polygon points={points.map((p) => `${p.x},${p.y}`).join(' ')} />}
    </svg>}
  </div>;
}

const thumbs = new Map<string, Promise<HTMLImageElement>>();
function thumb(url: string): Promise<HTMLImageElement> {
  let loading = thumbs.get(url);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = url;
    });
    thumbs.set(url, loading);
  }
  return loading;
}

/** The picture's pixels under a box given as fractions of the spread, which crops the picture like object-fit: cover. */
function pixelsUnder(image: HTMLImageElement, frame: number, box: { x: number; y: number; width: number; height: number }): Uint8ClampedArray | null {
  const ratio = image.naturalWidth / image.naturalHeight;
  const shown = ratio > frame ? { x: frame / ratio, y: 1 } : { x: 1, y: ratio / frame };
  const canvas = document.createElement('canvas');
  canvas.width = HAZE.cols * HAZE.sample;
  canvas.height = HAZE.rows * HAZE.sample;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, ((1 - shown.x) / 2 + box.x * shown.x) * image.naturalWidth, ((1 - shown.y) / 2 + box.y * shown.y) * image.naturalHeight,
    box.width * shown.x * image.naturalWidth, box.height * shown.y * image.naturalHeight, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

function hazeUrl(cells: number[][]): string {
  const canvas = document.createElement('canvas');
  canvas.width = HAZE.cols;
  canvas.height = HAZE.rows;
  const context = canvas.getContext('2d');
  if (!context || !cells.length) return 'none';
  const image = context.createImageData(HAZE.cols, HAZE.rows);
  cells.forEach((cell, index) => image.data.set([...cell, 255], index * 4));
  context.putImageData(image, 0, 0);
  return `url(${canvas.toDataURL()})`;
}

function tintCover(element: HTMLElement, url: string | undefined, current: () => boolean) {
  const frame = element.offsetParent as HTMLElement | null;
  element.style.removeProperty('--ink-over');
  if (!url || !frame?.offsetWidth || !frame.offsetHeight) return;
  const pad = getComputedStyle(element);
  const x = parseFloat(pad.paddingLeft), y = parseFloat(pad.paddingTop);
  const area = {
    x: (element.offsetLeft + x) / frame.offsetWidth, y: (element.offsetTop + y) / frame.offsetHeight,
    width: (element.offsetWidth - x - parseFloat(pad.paddingRight)) / frame.offsetWidth,
    height: (element.offsetHeight - y - parseFloat(pad.paddingBottom)) / frame.offsetHeight,
  };
  if (area.width <= 0 || area.height <= 0) return;
  const ratio = frame.offsetWidth / frame.offsetHeight;
  thumb(url).then(image => {
    const pixels = current() ? pixelsUnder(image, ratio, area) : null;
    if (pixels) element.style.setProperty('--ink-over', coverInk(pixels));
  }).catch(() => undefined);
}

/** Takes an element's ink and the haze behind it (its ::before) from the picture that fills its offset parent. */
function tint(element: HTMLElement, url: string | undefined, current: () => boolean) {
  const frame = element.offsetParent as HTMLElement | null;
  if (!url || !frame) { element.style.removeProperty('--ink-over'); element.style.removeProperty('--haze'); return; }
  // offset* ignores the reader's page-turn transforms, which getBoundingClientRect would not.
  const haze = getComputedStyle(element, '::before');
  const area = {
    x: (element.offsetLeft + (parseFloat(haze.left) || 0)) / frame.offsetWidth, y: (element.offsetTop + (parseFloat(haze.top) || 0)) / frame.offsetHeight,
    width: (parseFloat(haze.width) || element.offsetWidth) / frame.offsetWidth, height: (parseFloat(haze.height) || element.offsetHeight) / frame.offsetHeight,
  };
  const shape = frame.offsetWidth / frame.offsetHeight;
  thumb(url).then((image) => {
    const pixels = current() ? pixelsUnder(image, shape, area) : null;
    if (!pixels) return;
    const { ink, cells } = blendOf(pixels);
    element.style.setProperty('--ink-over', `rgb(${ink.join(' ')})`);
    element.style.setProperty('--haze', hazeUrl(cells));
  }).catch(() => undefined);
}

/** Runs `blend` after every render, and again when the window resizes or a font arrives. */
function useReblend(blend: () => void) {
  useLayoutEffect(blend);
  useEffect(() => {
    window.addEventListener('resize', blend);
    document.fonts.addEventListener('loadingdone', blend);
    return () => { window.removeEventListener('resize', blend); document.fonts.removeEventListener('loadingdone', blend); };
  }, []);
}

/** Fits a wide spread's words box to its lines as they wrap, and takes the ink and the haze behind it from the picture underneath. */
function useBlend(box: RefObject<HTMLDivElement | null>, picture: string | undefined) {
  const latest = useRef(picture);
  latest.current = picture;
  useReblend(() => {
    const words = box.current;
    if (!words) return;
    words.style.removeProperty('--fit');
    const spread = words.closest<HTMLElement>(".spread[data-kind='wide']");
    const text = words.querySelector('p');
    const parts = text ? [...text.querySelectorAll<HTMLElement>('.line > span')] : [];
    if (!spread || !text || !parts.length) { tint(words, undefined, () => false); return; }
    const right = Math.max(...parts.map((part) => part.offsetLeft + part.offsetWidth));
    const padding = words.offsetWidth - text.offsetLeft - text.offsetWidth;
    words.style.setProperty('--fit', `${(((right + padding + 1) / spread.offsetWidth) * 100).toFixed(2)}cqw`);
    const url = latest.current;
    tint(words, url, () => latest.current === url && box.current === words);
  });
}

function Words({ book, id, spread, t, edit }: { book: Book; id: string; spread: Spread; t: Strings; edit?: Editing }) {
  const [text, setText] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useBlend(box, pictureUrl(book.pictures[id], 256));
  useEffect(() => { if (text !== null) field.current?.focus(); }, [text !== null]);
  // The box grows with the words, so nothing hides behind a scrollbar the maker may never see.
  useLayoutEffect(() => {
    const area = field.current;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
  });
  useEffect(() => { if (saving !== null && spread.words === saving) setSaving(null); }, [spread.words, saving]);
  // The maker's words stay on the page while they travel to the server, instead of the old ones blinking back.
  const shown = saving ?? spread.words;
  if (spread.handwritten) return <div ref={box} className="words handwritten">{edit && <p>{t.handwriting}</p>}</div>;
  if (!shown && !edit) return <div ref={box} className="words" />;
  if (!shown && text === null) return <div ref={box} className="words empty"><p>{t.emptyPage}</p></div>;
  const size = sizeOf(text ?? shown, book.lang);
  if (edit && text !== null) {
    const done = () => {
      const next = text.trim();
      setText(null);
      if (!next || (next === saving && !failed)) return;
      setFailed(false);
      if (next === spread.words) { setSaving(null); return; }
      setSaving(next);
      edit.saveWords(id, next).catch(() => setFailed(true));
    };
    return <div ref={box} className="words" data-size={size}>
      <textarea ref={field} aria-label={t.pageWords} value={text} maxLength={400} onChange={(event) => setText(event.target.value)} onBlur={done}
        onKeyDown={(event) => { if (event.key === 'Escape') setText(null); }} />
    </div>;
  }
  return <div ref={box} className="words" data-size={size}>
    {edit
      ? <p role="button" tabIndex={0} title={failed ? t.wordsFailed : t.editWords} data-failed={failed || undefined} onClick={() => setText(shown)}
          onKeyDown={(event) => { if (event.key === 'Enter') setText(shown); }}>{lines(shown)}</p>
      : <p>{lines(shown)}</p>}
  </div>;
}

/** One line on the cover the maker can click and retype; it keeps their text on screen while it saves. */
function CoverLine({ value, max, label, empty, t, save, render, multiline, art }: {
  value: string; max: number; label: string; empty: string; t: Strings; multiline?: boolean; art?: string;
  save?: (next: string) => Promise<unknown>;
  render(text: string, props: HTMLAttributes<HTMLElement> & { 'data-failed'?: boolean; 'data-empty'?: boolean; ref?: (node: HTMLElement | null) => void }): ReactNode;
}) {
  const [text, setText] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const line = useRef<HTMLElement | null>(null);
  const latest = useRef(art);
  latest.current = art;
  const ref = (node: HTMLElement | null) => { line.current = node; };
  useReblend(() => {
    const element = line.current;
    const url = latest.current;
    if (element) tintCover(element, url, () => latest.current === url && line.current === element);
  });
  useEffect(() => { if (saving !== null && value === saving) setSaving(null); }, [value, saving]);
  const shown = saving ?? value;
  if (!save) return shown ? render(shown, { ref }) : null;
  if (text !== null) {
    const done = () => {
      const next = text.split('\n').map((line) => line.trim()).filter(Boolean).join('\n');
      setText(null);
      if (!next || (next === saving && !failed)) return;
      setFailed(false);
      if (next === value) { setSaving(null); return; }
      setSaving(next);
      save(next).catch(() => setFailed(true));
    };
    // A title may break over lines like a printed one, so Enter is a new line there and clicking away saves.
    if (multiline) {
      return <textarea className="cover-input" autoFocus aria-label={label} value={text} maxLength={max} rows={Math.min(3, text.split('\n').length)}
        onChange={(event) => setText(event.target.value)} onBlur={done} onKeyDown={(event) => { if (event.key === 'Escape') setText(null); }} />;
    }
    return <input className="cover-input" autoFocus aria-label={label} value={text} maxLength={max} onChange={(event) => setText(event.target.value)} onBlur={done}
      onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur(); else if (event.key === 'Escape') setText(null); }} />;
  }
  return render(shown || empty, {
    ref, role: 'button', tabIndex: 0, title: failed ? t.wordsFailed : label, 'data-failed': failed || undefined, 'data-empty': !shown || undefined,
    onClick: () => setText(shown), onKeyDown: (event) => { if (event.key === 'Enter') setText(shown); },
  });
}


export function SpreadView({ book, view, t, edit }: { book: Book; view: number; t: Strings; edit?: Editing }) {
  if (view <= 0) {
    const art = pictureUrl(coverRef(book));
    const painting = !book.cover && book.pending[COVER];
    return <div className="spread" data-kind="cover">
      <div className="page cover" data-art={art ? '' : undefined}>
        {art && <img className="cover-art" src={art} alt="" draggable={false} />}
        {book.title
          ? <CoverLine multiline art={art && pictureUrl(coverRef(book), 256)} value={book.title} max={60} label={t.editTitle} empty="" t={t} save={edit && ((next) => edit.saveCover('title', next))}
              render={(text, props) => <h2 {...props} data-size={sizeOf(text, book.lang)}>{text}</h2>} />
          : <h2 data-size={sizeOf(t.emptyBook, book.lang)}>{edit ? t.emptyBook : ''}</h2>}
        {book.title && <CoverLine art={art && pictureUrl(coverRef(book), 256)} value={book.author} max={40} label={t.editAuthor} empty={t.addAuthor} t={t} save={edit && ((next) => edit.saveCover('author', next))}
          render={(text, props) => <p {...props} className="cover-author" style={book.authorInk && INK_HEX.test(book.authorInk) ? { color: book.authorInk } : undefined}>{props['data-empty'] ? text : `${t.author}　${text}`}</p>} />}
        {painting && <Drawing book={book} target={COVER} t={t} />}
      </div>
    </div>;
  }
  const id = spreadOfView(book, view);
  if (!id) {
    const hero = pictureUrl(book.look !== null ? book.pictures[`look${book.look}`] : undefined, 256);
    const art = pictureUrl(book.pictures[BACK]);
    return <div className="spread" data-kind="back">
      <div className="page cover back" data-art={art ? '' : undefined}>
        {art && <img className="cover-art" src={art} alt="" draggable={false} />}
        {!art && hero && <img className="medallion" src={hero} alt="" draggable={false} />}
        {!art && <p className="back-title">{book.title}</p>}
        <Drawing book={book} target={BACK} t={t} />
        <p className="colophon">{book.author && <span>{t.author}　{book.author}</span>}<span>{t.published}　{bookDate(book.updatedAt, book.lang)}</span></p>
        <p className="back-mark"><Icon name="book" size={14} />ぺたぺた</p>
      </div>
    </div>;
  }
  const spread = book.spreads[id];
  if (spread.layout === 'wide') {
    return <div className="spread" data-kind="wide" data-words-at={spread.wordsAt ?? 'top-left'} data-backing={spread.backing}>
      <div className="page across"><Picture book={book} target={id} note={spread.note} t={t} edit={edit} /></div>
      <Words book={book} id={id} spread={spread} t={t} edit={edit} />
    </div>;
  }
  return <div className="spread" data-kind="classic">
    <div className="page"><Picture book={book} target={id} note={spread.note} t={t} edit={edit} /></div>
    <div className="page"><Words book={book} id={id} spread={spread} t={t} edit={edit} /></div>
  </div>;
}

export function PageTurner({ book, view, setView, t }: { book: Book; view: number; setView(view: number): void; t: Strings }) {
  return <nav className="turner">
    <button className="quiet" aria-label={t.prev} disabled={view <= 0} onClick={() => setView(view - 1)}><Icon name="chevronLeft" size={18} /></button>
    <span>{pageLabel(book, view, t)}{view > 0 && view <= book.order.length && <small> / {book.order.length * 2}</small>}</span>
    <button className="quiet" aria-label={t.next} disabled={view >= lastView(book)} onClick={() => setView(view + 1)}><Icon name="chevron" size={18} /></button>
  </nav>;
}

export function Thumbs({ book, view, setView, t }: { book: Book; view: number; setView(view: number): void; t: Strings }) {
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => { current.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [view]);
  return <ol className="thumbs">
    {Array.from({ length: lastView(book) + 1 }, (_, index) => {
      const id = spreadOfView(book, index);
      const spread = id ? book.spreads[id] : null;
      const thumb = pictureUrl(id ? book.pictures[id] : index === 0 ? coverRef(book) : book.pictures[BACK], 256);
      return <li key={index}>
        <button ref={index === view ? current : undefined} aria-current={index === view ? 'page' : undefined} aria-label={pageLabel(book, index, t)}
          data-kind={!id ? 'cover' : spread!.layout} data-side={index === 0 ? 'front' : !id ? 'back' : undefined}
          data-written={spread && (spread.words || (spread.handwritten && spread.note)) ? '' : undefined} data-pending={id && book.pending[id] ? '' : undefined} onClick={() => setView(index)}>
          {thumb && <img src={thumb} alt="" />}
        </button>
      </li>;
    })}
  </ol>;
}
