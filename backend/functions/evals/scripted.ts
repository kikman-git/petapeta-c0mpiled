import type { ChatModel, Content } from '../src/ai/types';

export function scripted(calls: { name: string; input: Record<string, unknown> }[], closing = 'Done!'): ChatModel {
  let round = 0;
  return {
    id: 'scripted',
    async reply() {
      const call = calls[round++];
      const content: Content[] = call ? [{ type: 'tool_call', id: String(round), name: call.name, input: call.input }] : [{ type: 'text', text: closing }];
      return { message: { role: 'assistant', content }, stop: call ? 'tool' : 'end', usage: { input: 1, output: 1 } };
    },
  };
}
