import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FieldValue } from 'firebase-admin/firestore';
import { countPictures, openWallet, refundPictures, type Limits } from '../src/limits';

const limits: Limits = { turnsPerHour: 40, picturesPerDay: 40, creditsStart: 100, creditsPerPicture: 4, picturesTotalPerDay: 30 };

function fakeDb() {
  const docs = new Map<string, Record<string, unknown>>();
  const apply = (path: string, patch: Record<string, unknown>, base: Record<string, unknown>) => {
    const next = { ...base };
    for (const [key, value] of Object.entries(patch)) {
      next[key] = value instanceof FieldValue ? Number(next[key] ?? 0) + (value as unknown as { operand: number }).operand : value;
    }
    docs.set(path, next);
  };
  const tx = {
    get: async (ref: { path: string }) => {
      const data = docs.get(ref.path);
      return { exists: !!data, data: () => data, get: (key: string) => data?.[key] };
    },
    set: (ref: { path: string }, patch: Record<string, unknown>, options?: { merge?: boolean }) => apply(ref.path, patch, options?.merge ? docs.get(ref.path) ?? {} : {}),
    update: (ref: { path: string }, patch: Record<string, unknown>) => apply(ref.path, patch, docs.get(ref.path) ?? {}),
  };
  const db = { doc: (path: string) => ({ path }), runTransaction: <T>(run: (t: typeof tx) => Promise<T>) => run(tx) };
  return { db: db as never, tx: tx as never, docs };
}

const reason = (error: unknown) => (error as { details?: { reason?: string } }).details?.reason;

test('a new account gets its credits once per browser', async () => {
  const { db } = fakeDb();
  const device = 'a'.repeat(32);
  assert.equal(await openWallet(db, 'first', device, limits), 100);
  assert.equal(await openWallet(db, 'second', device, limits), 0);
  assert.equal(await openWallet(db, 'third', 'b'.repeat(32), limits), 100);
  assert.equal(await openWallet(db, 'first', 'c'.repeat(32), limits), 100);
});

test('pictures spend credits, and an order larger than the balance draws nothing', async () => {
  const { db, tx, docs } = fakeDb();
  await openWallet(db, 'u', 'a'.repeat(32), limits);
  await countPictures(tx, db, 'u', 15, limits);
  assert.equal(docs.get('limits/u')?.credits, 40);
  await assert.rejects(countPictures(tx, db, 'u', 11, limits), error => reason(error) === 'credits');
  assert.equal(docs.get('limits/u')?.credits, 40);
  await countPictures(tx, db, 'u', 10, limits);
  assert.equal(docs.get('limits/u')?.credits, 0);
});

test('a failed picture gives its credits back', async () => {
  const { db, tx, docs } = fakeDb();
  await openWallet(db, 'u', undefined, limits);
  await countPictures(tx, db, 'u', 3, limits);
  (await refundPictures(tx, db, 'u'))(2);
  assert.equal(docs.get('limits/u')?.credits, 96);
});

test('the day stops for everyone at the total cap', async () => {
  const { db, tx } = fakeDb();
  for (const uid of ['a', 'b', 'c']) await openWallet(db, uid, undefined, limits);
  await countPictures(tx, db, 'a', 20, limits);
  await assert.rejects(countPictures(tx, db, 'b', 11, limits), error => reason(error) === 'pictures');
  await countPictures(tx, db, 'c', 10, limits);
});
