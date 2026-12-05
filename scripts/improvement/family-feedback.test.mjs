import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverFamilyCorrection, familyFeedback } from './family-feedback.mjs';

test('receives an explicit family mismatch report, including after a successful reply', () => {
  assert.equal(familyFeedback('Our family has extra children in the picture.')?.reason, 'maker-reported-extra-cast');
  assert.equal(familyFeedback('表紙だけ直って、中のページはまだ前のままです。', 'お母さんの髪を直して')?.reason, 'maker-reported-cover-only-correction');
  assert.equal(familyFeedback('The inside pages still have the old drawing.', 'Please fix my sister.', 'I changed only the cover.')?.topic, 'family-continuity');
});

test('a family mention or an intentional cover-only choice is insufficient evidence', () => {
  for (const ask of ['家族', 'Draw our family and our dog.', 'For my sister, change only the cover, keep the inside pages unchanged.', 'Please add an extra child to our family.']) {
    assert.equal(familyFeedback(ask), undefined);
  }
});

test('a character correction acknowledged only as a cover repaint is a candidate for repeat detection', () => {
  assert.equal(coverFamilyCorrection('お姉さんは眼鏡をかけています。', '表紙を描き直しました。'), true);
  assert.equal(coverFamilyCorrection('My sister has braids.', 'I updated the cover.'), true);
  assert.equal(coverFamilyCorrection('My sister has braids. Only change the cover.', 'I updated the cover.'), false);
  assert.equal(coverFamilyCorrection('My sister has braids.', 'I updated the character reference.'), false);
});
