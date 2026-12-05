const topics = [
  { name: 'cover-credit', match: (text: string) => /著者|作者|作者名|著者名|クレジット|author|credit|byline/i.test(text) && /白|黒|色|インク|white|black|colou?r|ink/i.test(text) },
  { name: 'page-layout', match: (text: string) => /配置|見開き|右ページ|左ページ|右側|左側|レイアウト|改行|layout|right.hand page|left.hand page|line break/i.test(text) },
  { name: 'picture-edit', match: (text: string) => /描き直|描きなお|再描画|イラスト|挿絵|redraw|illustration|repaint/i.test(text) },
] as const;

type Topic = (typeof topics)[number]['name'];
const topicOf = (text: string) => topics.find(topic => topic.match(text))?.name;

export function completedEdit(tool: string, input: unknown): Topic | undefined {
  if (!input || typeof input !== 'object') return;
  if (tool === 'set_details' && 'author_colour' in input) return 'cover-credit';
  if (tool === 'write_spread' || tool === 'write_story' || tool === 'set_format' || (tool === 'set_details' && 'title' in input)) return 'page-layout';
  if (['redraw_picture', 'draw_cover', 'redraw_characters', 'revise_hero'].includes(tool)) return 'picture-edit';
}

const unchanged = /変わって(?:い)?(?:ない|ません)|反映されて(?:い)?(?:ない|ません)|まだ同じ|still (?:looks? (?:the )?same|unchanged|hasn.t changed|the same)|didn.t change/i;
const declined = /できません|できない|変えられません|対応していません|\b(?:cannot|can.t|can’t|unable to|not supported)\b/i;
const claimed = /変更しました|変えました|移動しました|描き直しました|描きなおしました|直しました|\b(?:I(?:.ve)?|we(?:.ve)?) (?:changed|moved|redrew|updated|fixed)\b/i;

export function editFeedback(ask: string, reply: string, priorAsk: string, priorReply: string, edits?: ReadonlySet<Topic>) {
  if (unchanged.test(ask)) {
    const topic = topicOf(ask) ?? topicOf(priorAsk) ?? topicOf(priorReply);
    if (topic) return { topic, reason: 'maker-reported-no-change' } as const;
  }
  const topic = topicOf(ask) ?? topicOf(reply);
  if (!topic || edits?.has(topic)) return;
  if (declined.test(reply)) return { topic, reason: 'declined' } as const;
  if (edits && claimed.test(reply)) return { topic, reason: 'claimed-without-edit' } as const;
}
