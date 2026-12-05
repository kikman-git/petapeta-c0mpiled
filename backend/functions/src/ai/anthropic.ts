import Anthropic from '@anthropic-ai/sdk';
import type { ChatModel, ChatReply, ChatRequest, Content, StopReason } from './types';
import { ModelError } from './types';

const STOPS: Record<string, StopReason> = { tool_use: 'tool', max_tokens: 'length', refusal: 'refusal' };

export class AnthropicChat implements ChatModel {
  private readonly client: Anthropic;
  constructor(apiKey: string, readonly id: string) { this.client = new Anthropic({ apiKey }); }
  async reply(request: ChatRequest): Promise<ChatReply> {
    const messages: Anthropic.MessageParam[] = request.messages.map(message => ({
      role: message.role,
      content: message.content.map((block): Anthropic.ContentBlockParam => {
        if (block.type === 'text') return { type: 'text', text: block.text };
        if (block.type === 'tool_call') return { type: 'tool_use', id: block.id, name: block.name, input: block.input ?? {} };
        return { type: 'tool_result', tool_use_id: block.callId, content: block.output, is_error: block.isError };
      }),
    }));
    let response: Anthropic.Message;
    try {
      response = await this.client.messages.create({
        model: this.id, max_tokens: 16000, system: request.system, messages,
        tools: request.tools.map((tool): Anthropic.Tool => ({ name: tool.name, description: tool.description, input_schema: tool.schema as Anthropic.Tool.InputSchema })),
      }, { signal: request.signal });
    } catch (error) {
      if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError) throw new ModelError('busy', error.message);
      if (error instanceof Anthropic.APIError) throw new ModelError((error.status ?? 0) === 529 ? 'busy' : 'failed', error.message);
      throw new ModelError('failed', error instanceof Error ? error.message : String(error));
    }
    const content: Content[] = response.content.flatMap((block): Content[] =>
      block.type === 'text' ? [{ type: 'text', text: block.text }]
        : block.type === 'tool_use' ? [{ type: 'tool_call', id: block.id, name: block.name, input: block.input }]
          : []);
    const text = content.filter(block => block.type === 'text').map(block => block.text).join('');
    if (text) request.onText?.(text);
    return { message: { role: 'assistant', content }, stop: STOPS[response.stop_reason ?? ''] ?? 'end', usage: { input: response.usage.input_tokens, output: response.usage.output_tokens } };
  }
}
