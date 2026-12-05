import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

export interface Limits { turnsPerHour: number; picturesPerDay: number }

const HOUR = 3_600_000;
const today = (now = Date.now()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date(now));
const doc = (db: Firestore, uid: string) => db.doc(`limits/${uid}`);

const HOURLY = { turns: 'hourStart', voice: 'voiceStart' } as const;

async function countHourly(db: Firestore, uid: string, kind: keyof typeof HOURLY, max: number, now: number): Promise<void> {
  await db.runTransaction(async tx => {
    const data = (await tx.get(doc(db, uid))).data() ?? {};
    const start = data[HOURLY[kind]];
    const fresh = typeof start !== 'number' || now - start >= HOUR;
    const count = fresh ? 0 : Number(data[kind] ?? 0);
    if (count >= max) throw new HttpsError('resource-exhausted', 'Too much this hour.', { reason: kind });
    tx.set(doc(db, uid), { [HOURLY[kind]]: fresh ? now : start, [kind]: count + 1 }, { merge: true });
  });
}

export const countTurn = (db: Firestore, uid: string, limits: Limits, now = Date.now()) => countHourly(db, uid, 'turns', limits.turnsPerHour, now);
/** One recording heard or one reply read aloud. */
export const countVoice = (db: Firestore, uid: string, perHour: number, now = Date.now()) => countHourly(db, uid, 'voice', perHour, now);

/** Counted inside the transaction that orders the pictures, so a refused order draws nothing. */
export async function countPictures(tx: Transaction, db: Firestore, uid: string, count: number, limits: Limits): Promise<void> {
  const data = (await tx.get(doc(db, uid))).data() ?? {};
  const pictures = data.day === today() ? Number(data.pictures ?? 0) : 0;
  if (pictures + count > limits.picturesPerDay) throw new HttpsError('resource-exhausted', 'Today\'s drawing limit is reached.', { reason: 'pictures' });
  tx.set(doc(db, uid), { day: today(), pictures: pictures + count }, { merge: true });
}
