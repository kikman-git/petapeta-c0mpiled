import type { Book, Spread } from '../book';
import { sample } from './sample';
import type { Question, Scenario, Scene } from './types';

export const scenarios: Record<string, Scenario> = { [sample.id]: sample };

const known = (value: unknown) => (Array.isArray(value) ? value.length > 0 : typeof value === 'string' && value.trim() !== '');

export function slotsOf(scenario: Scenario, book: Pick<Book, 'answers' | 'lang'>): Record<string, string> {
  const slots: Record<string, string> = {};
  for (const question of scenario.questions) {
    const given = book.answers[question.id];
    const value = typeof given === 'string' ? given : question.default?.[book.lang];
    if (typeof value !== 'string') continue;
    const choice = question.choices?.find(item => item.id === value);
    slots[question.id] = choice ? choice.name[book.lang] : value;
    for (const [key, word] of Object.entries(choice?.slots ?? {})) slots[key] = word[book.lang];
    const english = choice ? choice.en : typeof given === 'string' ? book.answers[`${question.id}_en`] : question.default?.en;
    slots[`${question.id}_en`] = typeof english === 'string' && english ? english : slots[question.id];
  }
  return slots;
}

/** The cast as the illustrator should draw it: a scenario's is rebuilt from the answers, so a changed character always shows. */
export function castText(book: Pick<Book, 'scenario' | 'answers' | 'lang' | 'cast'>): string {
  const scenario = book.scenario ? scenarios[book.scenario] : undefined;
  return scenario ? fill(scenario.cast, slotsOf(scenario, book)) : book.cast;
}

export const fill = (template: string, slots: Record<string, string>) => template.replace(/\{(\w+)\}/g, (whole, key: string) => slots[key] ?? whole);

export const nextQuestion = (scenario: Scenario, book: Pick<Book, 'answers' | 'deferredQuestions'>): Question | null => {
  const pending = scenario.questions.filter(question => !question.hidden && !known(book.answers[question.id]));
  const deferred = book.deferredQuestions ?? [];
  return pending.find(question => !deferred.includes(question.id))
    ?? deferred.map(id => pending.find(question => question.id === id)).find(Boolean) ?? null;
};

/** `update`: the page already has words or a picture sentence someone chose, so only what the changed answer touches is rewritten. */
type Write = false | 'new' | 'update';
export interface ToWrite { index: number; scene: Scene; words: Write; note: Write }
export interface Unfolded { spreads: Record<string, Spread>; filled: number[]; toWrite: ToWrite[] }

/** Every answer a scene depends on: the ones it waits for, and the slots its words, notes and direction use. */
function usesOf(scenario: Scenario, scene: Scene): string[] {
  const text = [scene.words?.ja, scene.words?.en, scene.writing?.ja, scene.writing?.en, scene.note?.ja, scene.note?.en, scene.direction].join(' ');
  const owner = (slot: string) => scenario.questions.find(question => question.choices?.some(choice => choice.slots && slot in choice.slots))?.id ?? slot;
  return [...new Set([...scene.needs, ...[...text.matchAll(/\{(\w+?)(?:_en)?\}/g)].map(match => owner(match[1]))])];
}

/** The story appears in page order: it stops at the first spread that still waits for an answer or for the AI's writing. */
export function unfold(scenario: Scenario, book: Pick<Book, 'answers' | 'lang' | 'order' | 'spreads'>, changed: string[] = []): Unfolded {
  const slots = slotsOf(scenario, book);
  const result: Unfolded = { spreads: {}, filled: [], toWrite: [] };
  for (const [index, scene] of scenario.scenes.entries()) {
    const id = book.order[index];
    if (!id || scene.needs.some(key => !known(book.answers[key]))) break;
    const spread: Spread = { ...book.spreads[id] };
    if (!spread.custom) { spread.direction = fill(scene.direction, slots); spread.cast = scene.cast; }
    const touched = usesOf(scenario, scene).some(key => changed.includes(key));
    const ownWords = !!spread.words && (!scene.words || !!spread.edited);
    const ownNote = !!spread.note && (!scene.note || !!spread.custom);
    let wrote = false;
    if (scene.words && !ownWords && (!spread.words || touched)) { spread.words = fill(scene.words[book.lang], slots); wrote = true; }
    if (scene.note && !ownNote && (!spread.note || touched)) { spread.note = fill(scene.note[book.lang], slots); wrote = true; }
    result.spreads[id] = spread;
    if (wrote) result.filled.push(index);
    const words: Write = scene.handwritten ? false : ownWords ? touched && 'update' : !scene.words && !spread.words && 'new';
    const note: Write = ownNote ? touched && 'update' : !scene.note && !spread.note && 'new';
    if (words || note) result.toWrite.push({ index, scene, words, note });
    if (!scene.words && !scene.handwritten && !spread.words) break;
  }
  return result;
}

export function blankSpreads(scenario: Scenario, id: () => string): { order: string[]; spreads: Record<string, Spread> } {
  const order: string[] = [];
  const spreads: Record<string, Spread> = {};
  for (const scene of scenario.scenes) {
    const key = id();
    order.push(key);
    spreads[key] = { layout: scene.layout, words: '', note: '', scene: scene.id, cast: scene.cast, ...(scene.wordsAt ? { wordsAt: scene.wordsAt } : {}), ...(scene.handwritten ? { handwritten: true } : {}) };
  }
  return { order, spreads };
}
