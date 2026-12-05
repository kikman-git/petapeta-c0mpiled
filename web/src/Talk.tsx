import { CardView, ReplyPills, type Live } from './Chat';
import type { Book, ChatMessage } from './data';
import type { Strings } from './i18n';
import type { Preview } from './Styles';
import { Icon } from './ui/Icon';
import { Peta } from './ui/Peta';
import { useTalk } from './voice';

/** The maker's side of the book when they make it by talking: the character, what it just said, the choices on offer, and one big mic. */
export function Talk({ book, messages, live, error, restoring, t, send, show, leave, previewing }: {
  book: Book; messages: ChatMessage[]; live: Live | null; error: string; restoring: boolean; t: Strings;
  send(text: string, pick?: string): void; show(target: string): void; leave(): void;
  previewing: { preview: Preview | null; setPreview(preview: Preview | null): void };
}) {
  const busy = !!live || restoring;
  const voice = useTalk({ book: book.id, messages, busy, failed: !!error, send, show });
  const last = messages.at(-1);
  const reply = [...messages].reverse().find((message) => message.role === 'assistant');
  const mine = live?.user ?? (last?.role === 'user' ? last.text : '');
  const page = voice.reading ? book.spreads[voice.reading]?.words ?? '' : null;
  const words = page ?? (live ? live.text : reply?.text ?? '');
  const status = {
    resting: t.tapToTalk, listening: t.listening, hearing: t.hearing, waiting: live?.step || t.thinking,
    speaking: voice.reading ? t.readingPages : t.speaking,
  }[voice.phase];
  const problem = voice.problem === 'mic' ? t.micBlocked : voice.problem === 'voice' ? t.errors.voice : voice.problem ? t.notHeard : '';
  const label = voice.phase === 'listening' ? t.micClose : voice.phase === 'speaking' ? t.answerNow : t.tapToTalk;

  return <section className="chat talk" aria-label={t.talk}>
    <div className="talk-top"><button className="quiet" onClick={leave}><Icon name="text" size={14} />{t.typeInstead}</button></div>
    <div className="talk-scene">
      <span className="talk-peta" data-phase={voice.phase}><Peta size={92} /></span>
      {mine && <p className="talk-mine">{mine}</p>}
      {words && <p className="talk-words" data-page={page !== null || undefined} aria-live="polite">{words}</p>}
      {!live && page === null && reply && <CardView key={reply.id} message={reply} book={book} t={t} active={!busy && (reply.card?.kind !== 'font' || reply.id === last?.id)} send={send} previewing={previewing} numbered />}
      {!busy && page === null && reply && reply.id === last?.id && <ReplyPills message={reply} send={send} talk />}
      {error && !live && <p className="chat-error" role="alert">{error}</p>}
    </div>
    <div className="talk-foot">
      {problem && <p className="voice-problem" role="alert">{problem}</p>}
      <button className="talk-mic" data-phase={voice.phase} disabled={voice.phase === 'hearing' || voice.phase === 'waiting'} aria-label={label} title={label} onClick={voice.tap}>
        <Icon name={voice.phase === 'speaking' ? 'speaker' : 'mic'} size={34} />
      </button>
      <p className="talk-status" role="status">{status}</p>
    </div>
  </section>;
}
