import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { toolCalls, type ChatModel, type ChatReply, type ChatRequest, type Message } from '../src/ai/types';
import type { Book } from '../src/book';
import { BOOKS, JOBS } from '../src/pictures';
import { runTurn, type Turn } from '../src/storyteller';

/** A whole book document as stored, before the turn runs. */
export type BookFixture = Partial<Book> & Pick<Book, 'lang'>;

export interface ToolUse { name: string; input: Record<string, unknown>; output: unknown; isError: boolean }

/** Everything one turn did, for checks to read; nothing here touches a real database or draws a picture. */
export interface Trace {
  said: string;
  tools: ToolUse[];
  pictureJobs: Record<string, unknown>[];
  book: Book;
  rounds: number;
  usage: { input: number; output: number };
  error?: string;
}

export function blankBook(fixture: BookFixture): Book {
  return {
    id: 'eval', ownerId: 'maker', scenario: null, title: '', author: '', answers: {}, cast: '', heroNotes: '',
    order: [], spreads: {}, looks: [], look: null, pictures: {}, history: {}, pending: {}, errors: {},
    cover: null, coverNote: '', backNote: '', drawAll: false, busy: 0, createdAt: 0, updatedAt: 0,
    ...fixture,
  } as Book;
}

const isDelete = (value: unknown) => value instanceof FieldValue && value.isEqual(FieldValue.delete());

function applyPatch(target: Record<string, unknown>, patch: Record<string, unknown>): void {
  for (const [path, value] of Object.entries(patch)) {
    const keys = path.split('.');
    let node = target;
    for (const key of keys.slice(0, -1)) node = (node[key] ??= {}) as Record<string, unknown>;
    const last = keys.at(-1)!;
    if (isDelete(value)) delete node[last];
    else if (value instanceof FieldValue) {
      // arrayUnion is the only other transform the turn path writes.
      const elements = (value as unknown as { elements?: unknown[] }).elements ?? [];
      node[last] = [...new Set([...((node[last] as unknown[]) ?? []), ...elements])];
    } else node[last] = structuredClone(value);
  }
}

/** Just enough of Firestore for one storyteller turn: documents in memory, transactions applied at once. */
export class MemoryDb {
  readonly docs = new Map<string, Record<string, unknown>>();

  private snapshot(path: string) {
    const data = this.docs.get(path);
    return {
      exists: !!data, id: path.split('/').at(-1),
      data: () => (data ? structuredClone(data) : undefined),
      get: (field: string) => field.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], data),
    };
  }

  doc(path: string): unknown {
    return {
      path, id: path.split('/').at(-1),
      get: async () => this.snapshot(path),
      set: async (data: Record<string, unknown>) => { this.docs.set(path, structuredClone(data)); },
      update: async (patch: Record<string, unknown>) => {
        const data = this.docs.get(path);
        if (!data) throw new Error(`No document at ${path}`);
        applyPatch(data, patch);
      },
      delete: async () => { this.docs.delete(path); },
      collection: (name: string) => this.collection(`${path}/${name}`),
    };
  }

  collection(path: string) {
    let next = 0;
    return { doc: (id?: string) => this.doc(`${path}/${id ?? `auto${next++}`}`) };
  }

  async runTransaction<T>(run: (tx: unknown) => Promise<T>): Promise<T> {
    const writes: (() => void)[] = [];
    const tx = {
      get: async (ref: { path: string }) => this.snapshot(ref.path),
      create: (ref: { path: string }, data: Record<string, unknown>) => writes.push(() => this.docs.set(ref.path, structuredClone(data))),
      set: (ref: { path: string }, data: Record<string, unknown>) => writes.push(() => this.docs.set(ref.path, structuredClone(data))),
      update: (ref: { path: string }, patch: Record<string, unknown>) => writes.push(() => applyPatch(this.docs.get(ref.path) ?? {}, patch)),
    };
    const result = await run(tx);
    for (const write of writes) write();
    return result;
  }
}

/** Wraps a model so the trace sees every tool call and its result, whatever the provider. */
function watched(model: ChatModel, trace: Trace): ChatModel {
  return {
    id: model.id,
    async reply(request: ChatRequest): Promise<ChatReply> {
      const last = request.messages.at(-1);
      const previous = request.messages.at(-2);
      if (last?.role === 'user' && previous?.role === 'assistant') {
        for (const call of toolCalls(previous)) {
          const result = last.content.find(block => block.type === 'tool_result' && block.callId === call.id);
          if (result?.type !== 'tool_result') continue;
          let output: unknown = result.output;
          try { output = JSON.parse(result.output); } catch { /* plain text result */ }
          trace.tools.push({ name: call.name, input: (call.input ?? {}) as Record<string, unknown>, output, isError: !!result.isError });
        }
      }
      trace.rounds++;
      const reply = await model.reply(request);
      trace.usage.input += reply.usage.input;
      trace.usage.output += reply.usage.output;
      return reply;
    },
  };
}

export interface TurnInput {
  book: BookFixture;
  /** Earlier messages, oldest first; the maker's new message goes last. */
  history?: Message[];
  say: string;
  focus?: string | null;
}

export async function playTurn(model: ChatModel, input: TurnInput): Promise<Trace> {
  const db = new MemoryDb();
  const path = `${BOOKS}/eval`;
  db.docs.set(path, blankBook(input.book) as unknown as Record<string, unknown>);
  const trace: Trace = { said: '', tools: [], pictureJobs: [], book: blankBook(input.book), rounds: 0, usage: { input: 0, output: 0 } };
  const turn = {
    db: db as unknown as Firestore, uid: 'maker', bookId: 'eval', book: blankBook(input.book), limits: null,
    focus: input.focus ?? null, region: [], send: () => {},
    blobs: () => { throw new Error('Print files are out of scope for evals.'); },
  } as unknown as Turn;
  const history: Message[] = [...(input.history ?? []), { role: 'user', content: [{ type: 'text', text: input.say }] }];
  try { trace.said = await runTurn(watched(model, trace), turn, history); }
  catch (error) { trace.error = error instanceof Error ? error.message : String(error); }
  trace.book = { ...(db.docs.get(path) as unknown as Book) };
  trace.pictureJobs = [...db.docs.entries()].filter(([key]) => key.startsWith(`${JOBS}/`)).map(([, job]) => job);
  return trace;
}
