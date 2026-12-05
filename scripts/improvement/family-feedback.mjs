const family = /家族|父親|母親|パパ|ママ|お父さん|お母さん|お姉さん|お兄さん|祖父|祖母|娘|息子|きょうだい|姉妹|兄弟|\b(?:family|father|mother|dad|mum|mom|sisters?|brothers?|daughter|son|grandma|grandpa|aunts?)\b/i;
const coverOnly = /表紙(?:だけ|しか)|only (?:on )?(?:the )?cover|cover only/i;
const interior = /中(?:の|身|ページ)|本文|ほかのページ|他のページ|見開き|\b(?:interior|inside|other pages|rest of the book|spreads)\b/i;
const mismatch = /違[いうっ]|別人|変わって(?:い)?(?:ない|ません)|反映されて(?:い)?(?:ない|ません)|まだ.{0,12}(?:前|昔|同じ)|\b(?:wrong|different|still|unchanged|old|don't match|doesn't match|didn't change)\b/i;
const invented = /知らない(?:人|子|犬|猫)|(?:頼んで|言って|いって)(?:い)?ない.{0,10}(?:家族|人|子|犬|猫)|(?:勝手に|余計な).{0,8}(?:人|子|犬|猫)|\b(?:invented|made up|extra|unrequested)\s+(?:(?:a|an|another)\s+)?(?:family|relatives?|children|child|kids?|people|person|dog|cat|pets?)\b/i;

const explicitlyLocal = /(?:表紙|この絵)(?:だけ|のみ)(?:を|で|に)|中(?:のページ|身)はそのまま|(?:only (?:change|edit|redraw|update) (?:the )?cover|(?:change|update|edit|redraw) (?:only )?(?:the )?cover only|keep (?:the )?(?:inside|interior|other pages).{0,20}(?:unchanged|as (?:it is|they are)))/i;
const wantsExtra = /(?:加えて|追加して)|\b(?:add|include|draw) (?:an? )?extra\b/i;
const appearance = /髪|眼鏡|メガネ|肌|歳|人家族|ヘア|ドレッド|\b(?:hair|braids?|locs|glasses|skin|years? old)\b/i;
const coverAction = /表紙.{0,55}(?:描き直|描きなお|直し|修正|変更|反映|更新)|(?:直し|描き直し).{0,20}表紙|(?:redraw|redrew|redrawing|updated|changed|fixed|repainted).{0,28}\bcover\b/i;

export function coverFamilyCorrection(ask, reply) {
  return !explicitlyLocal.test(ask) && family.test(ask) && appearance.test(ask) && coverAction.test(reply);
}

export function familyFeedback(ask, previousAsk = '', previousReply = '') {
  if (explicitlyLocal.test(ask)) return;
  if (!family.test(ask) && !family.test(previousAsk + '\n' + previousReply)) return;
  if (invented.test(ask) && !wantsExtra.test(ask)) return { topic: 'family-continuity', reason: 'maker-reported-extra-cast' };
  if (interior.test(ask) && mismatch.test(ask) && coverOnly.test(ask + '\n' + previousReply)) {
    return { topic: 'family-continuity', reason: 'maker-reported-cover-only-correction' };
  }
}
