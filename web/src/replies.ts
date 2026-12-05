import type { ChatMessage } from './data';

export function repliesFor(message: ChatMessage): string[] {
  if (message.role !== 'assistant') return [];
  if (message.replies?.length) return message.replies;
  if (message.card && ['start', 'format', 'looks', 'styles', 'font'].includes(message.card.kind)) return [];

  const text = message.text.trim();
  const question = text.match(/[^。.!！?？\n]+[?？]$/)?.[0]?.trim() ?? '';
  if (!/(?:どちら|どっち|どれ|どの|どこ|どんな|だれ|誰|いつ|なぜ|何|なに|どういう|どうして|それとも)/.test(question)
    && /(?:[よ宜]ろしい(?:ですか|でしょうか)|大丈夫(?:そう)?(?:ですか|でしょうか)?|(?:いい|よい)ですか)[?？]$/.test(question)) {
    return ['はい', 'いいえ'];
  }
  if (!/\bor\b/i.test(question)
    && /^(?:is (?:this|that|it) (?:okay|ok|all right)|does (?:that|this|it) (?:sound (?:okay|ok|good)|work)(?: for you)?|(?:would you like me to|shall (?:i|we)|should (?:i|we)|may i)\s+.+)\?$/i.test(question)) {
    return ['Yes', 'No'];
  }
  return [];
}
