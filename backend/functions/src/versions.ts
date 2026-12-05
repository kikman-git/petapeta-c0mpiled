import { FieldValue, type DocumentReference } from 'firebase-admin/firestore';
import { fontOf } from './fonts';
import { VERSIONS_KEPT, type Book } from './book';

/** What "back to here" puts back; drawing progress, print files and the turn lock are about now, not then. */
const KEPT = ['scenario', 'theme', 'font', 'autoFont', 'deferredQuestions', 'title', 'author', 'authorInk', 'answers', 'cast', 'heroNotes', 'heroPeople', 'order', 'spreads', 'looks', 'look', 'pictures', 'history', 'cover', 'coverNote', 'backNote', 'format'] as const;
export type Saved = Partial<Pick<Book, typeof KEPT[number]>>;

export function savedOf(book: Partial<Book>): Saved {
  const saved: Record<string, unknown> = {};
  for (const key of KEPT) if (book[key] !== undefined) saved[key] = book[key];
  return saved as Saved;
}

export function restorePatch(current: Pick<Book, 'history' | 'font' | 'authorInk'>, saved: Saved): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const key of KEPT) patch[key] = saved[key] ?? FieldValue.delete();
  if (fontOf(current.font) !== fontOf(saved.font) || current.authorInk !== saved.authorInk) patch.print = FieldValue.delete();
  // Every picture drawn stays in its page's versions whichever way the book goes, so none is lost.
  const history: Record<string, string[]> = {};
  for (const source of [saved.history ?? {}, current.history ?? {}]) {
    for (const [target, refs] of Object.entries(source)) history[target] = [...new Set([...(history[target] ?? []), ...refs])];
  }
  // A picture still being drawn belongs to the book being left; settle() drops it when its job no longer matches.
  return { ...patch, history, pending: {}, drawing: {}, errors: {}, edits: {}, drawAll: false, updatedAt: Date.now() };
}

export const versionsOf = (book: DocumentReference) => book.collection('versions');

export async function pruneVersions(book: DocumentReference): Promise<void> {
  const old = await versionsOf(book).orderBy('at', 'desc').offset(VERSIONS_KEPT).get();
  await Promise.all(old.docs.map(row => row.ref.delete()));
}
