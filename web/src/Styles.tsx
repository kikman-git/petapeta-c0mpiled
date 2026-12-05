import { LOOKS } from '../../backend/functions/src/looks';
import { SAMPLES, samplePath } from '../../backend/functions/src/samples';
import { lines, sizeOf } from './BookView';
import type { Book } from './data';
import type { Strings } from './i18n';
import { Icon } from './ui/Icon';

/** A look (index into LOOKS) whose sample pages are open in the book, or null for all looks side by side. */
export interface Preview { look: number | null; scene: number }

const THUMB = SAMPLES[1].id;

export function StylesCard({ book, t, active, preview, setPreview, send, numbered }: {
  book: Book; t: Strings; active: boolean; preview: Preview | null; setPreview(preview: Preview | null): void; send(text: string): void;
  /** Numbers on the looks, for a maker who answers out loud. */
  numbered?: boolean;
}) {
  const scene = preview?.scene ?? 0;
  const open = preview && preview.look !== null ? LOOKS[preview.look] : null;
  return <div className="card styles-card">
    <div className="styles-grid">
      {LOOKS.map((look, index) => <button key={look.id} aria-pressed={preview?.look === index} onClick={() => setPreview({ look: index, scene })}>
        <span className="style-art">{preview?.look === index && <span aria-hidden="true" className="style-check">✓</span>}{numbered && <span className="look-number">{index + 1}</span>}<img src={samplePath(book.format, look.id, THUMB)} alt="" loading="lazy" /></span>
        <strong>{look.name[book.lang]}</strong>
      </button>)}
      <button className="compare-tile" aria-pressed={preview?.look === null} onClick={() => setPreview({ look: null, scene })}>
        <span className="style-art">{LOOKS.slice(0, 4).map((look) => <img key={look.id} src={samplePath(book.format, look.id, THUMB)} alt="" loading="lazy" />)}</span>
        <strong>{t.compareStyles}</strong>
      </button>
    </div>
    {numbered && open && <div className="style-pick">
      <span>{t.lookingAt(open.name[book.lang])}</span>
      <button className="primary" disabled={!active} onClick={() => { setPreview(null); send(t.tryStyle(open.name[book.lang])); }}>{t.useStyle}</button>
    </div>}
  </div>;
}

export function StylePreview({ book, t, preview, setPreview, openBook }: {
  book: Book; t: Strings; preview: Preview; setPreview(preview: Preview | null): void; openBook(): void;
}) {
  const sample = SAMPLES[preview.scene] ?? SAMPLES[0];
  const look = preview.look === null ? null : LOOKS[preview.look];
  const turn = (step: number) => setPreview({ ...preview, scene: (preview.scene + step + SAMPLES.length) % SAMPLES.length });
  const words = sample.words[book.lang];
  return <div className="style-preview">
    <div className="sample-head">
      <span>{look ? t.samplesOf(look.name[book.lang]) : t.oneScene}</span>
      <button className="quiet" onClick={() => setPreview(null)}><Icon name="close" size={15} />{t.backToBook}</button>
    </div>
    {look ? <>
      <div className="stage-book" onClick={openBook}>
        <div key={look.id} className="spread sample-spread" data-kind="classic">
          <div className="page"><div className="picture"><img src={samplePath(book.format, look.id, sample.id)} alt={sample.name[book.lang]} draggable={false} /></div><span className="sample-badge">{t.sample}</span></div>
          <div className="page"><div className="words" data-size={sizeOf(words, book.lang)}><p>{lines(words)}</p></div></div>
        </div>
      </div>
      <nav className="turner">
        <button className="quiet" aria-label={t.prev} onClick={() => turn(-1)}><Icon name="chevronLeft" size={18} /></button>
        <span>{preview.scene + 1} / {SAMPLES.length}・{sample.name[book.lang]}</span>
        <button className="quiet" aria-label={t.next} onClick={() => turn(1)}><Icon name="chevron" size={18} /></button>
      </nav>
    </> : <>
      <div className="sample-scenes">
        {SAMPLES.map((item, index) => <button key={item.id} className={index === preview.scene ? 'primary' : 'quiet'} onClick={() => setPreview({ ...preview, scene: index })}>{item.name[book.lang]}</button>)}
      </div>
      <div className="compare">
        {LOOKS.map((item, index) => <button key={item.id} onClick={() => setPreview({ look: index, scene: preview.scene })}>
          <span className="compare-art"><img src={samplePath(book.format, item.id, sample.id)} alt="" /></span>
          <strong>{item.name[book.lang]}</strong>
        </button>)}
      </div>
    </>}
  </div>;
}
