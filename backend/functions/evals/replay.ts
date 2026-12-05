import { readFileSync } from 'node:fs';
import { noCrash, noToolErrors, replies, type Check, type EvalCase } from './cases';
import type { TurnInput } from './harness';

interface Replay extends TurnInput {
  id?: string;
  requirement?: string;
  expectedRedraw?: { target: string; instructionTerms: string[] };
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';

export function loadReplay(file: string | URL): EvalCase {
  const input: Replay = JSON.parse(readFileSync(file, 'utf8'));
  const checks: Check[] = [noCrash, noToolErrors, replies];
  if (input.expectedRedraw !== undefined) {
    const { target, instructionTerms } = input.expectedRedraw;
    if (!input.book.order?.includes(target) || !Array.isArray(instructionTerms) || !instructionTerms.length ||
        !instructionTerms.every(term => typeof term === 'string' && words(term))) {
      throw new Error('expectedRedraw needs a spread from the book and non-empty instructionTerms');
    }
    checks.push(trace => {
      const [job] = trace.pictureJobs;
      if (trace.pictureJobs.length !== 1 || job?.target !== target) {
        return `Expected one redraw of spread ${target}, got ${JSON.stringify(trace.pictureJobs.map(item => item.target))}`;
      }
      const instruction = ` ${words(String(job.instruction ?? ''))} `;
      const missing = instructionTerms.filter(term => !instruction.includes(` ${words(term)} `));
      return missing.length ? `Redraw instruction is missing: ${missing.join(', ')}` : null;
    });
  }
  return { ...input, id: input.id ?? `replay:${file}`, requirement: input.requirement ?? 'The saved turn completes cleanly.', checks };
}
