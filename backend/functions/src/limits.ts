import { FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

export interface Limits {
  turnsPerHour: number; picturesPerDay: number;
  creditsStart: number; creditsPerPicture: number; picturesTotalPerDay: number;
}

const HOUR = 3_600_000;
const today = (now = Date.now()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date(now));
const doc = (db: Firestore, uid: string) => db.doc(`limits/${uid}`);
const usage = (db: Firestore, day: string) => db.doc(`usage/${day}`);
const device = (db: Firestore, id: string) => db.doc(`devices/${id}`);
export const DEVICE = /^[\w-]{16,64}$/;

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

/** Gives a new account its starting credits, unless this browser already gave them to another account. Returns the balance. */
export async function openWallet(db: Firestore, uid: string, deviceId: unknown, limits: Limits): Promise<number> {
  return db.runTransaction(async tx => {
    const mine = (await tx.get(doc(db, uid))).data() ?? {};
    if (typeof mine.credits === 'number') return mine.credits;
    const id = typeof deviceId === 'string' && DEVICE.test(deviceId) ? deviceId : null;
    const owner = id ? (await tx.get(device(db, id))).get('uid') : undefined;
    const credits = owner && owner !== uid ? 0 : limits.creditsStart;
    if (id && !owner) tx.set(device(db, id), { uid, at: Date.now() });
    tx.set(doc(db, uid), { credits, ...(id ? { device: id } : {}) }, { merge: true });
    return credits;
  });
}

/** Counted inside the transaction that orders the pictures, so a refused order draws nothing and costs nothing. */
export async function countPictures(tx: Transaction, db: Firestore, uid: string, count: number, limits: Limits): Promise<void> {
  const day = today();
  const [mine, all] = await Promise.all([tx.get(doc(db, uid)), tx.get(usage(db, day))]);
  const data = mine.data() ?? {};
  const credits = typeof data.credits === 'number' ? data.credits : limits.creditsStart;
  const cost = count * limits.creditsPerPicture;
  if (cost > credits) {
    throw new HttpsError('resource-exhausted', `Not enough credits: this needs ${cost} (${count} picture${count > 1 ? 's' : ''} at ${limits.creditsPerPicture}) and the maker has ${credits}. Nothing was drawn.`, { reason: 'credits', credits, cost });
  }
  const pictures = data.day === day ? Number(data.pictures ?? 0) : 0;
  if (pictures + count > limits.picturesPerDay) throw new HttpsError('resource-exhausted', 'Today\'s drawing limit is reached.', { reason: 'pictures' });
  if (Number(all.get('pictures') ?? 0) + count > limits.picturesTotalPerDay) throw new HttpsError('resource-exhausted', 'Today\'s drawing for everyone is used up.', { reason: 'pictures' });
  tx.set(doc(db, uid), { day, pictures: pictures + count, credits: credits - cost, price: limits.creditsPerPicture }, { merge: true });
  tx.set(usage(db, day), { pictures: FieldValue.increment(count) }, { merge: true });
}

/** Gives back what failed pictures cost, at the price they were bought for. Read before any write in the transaction. */
export async function refundPictures(tx: Transaction, db: Firestore, uid: string): Promise<(count: number) => void> {
  const data = (await tx.get(doc(db, uid))).data() ?? {};
  return count => {
    if (count > 0 && typeof data.credits === 'number' && typeof data.price === 'number') tx.update(doc(db, uid), { credits: FieldValue.increment(count * data.price) });
  };
}
