import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completedEdit, editFeedback } from '../src/feedback';

test('a completed chat can decline a supported edit or claim an edit it never performed', () => {
  const ask = '著者名の色を白にしてください';
  assert.deepEqual(editFeedback(ask, '変更できません。', '', '', new Set()), { topic: 'cover-credit', reason: 'declined' });
  assert.deepEqual(editFeedback(ask, '変更しました。', '', '', new Set()), { topic: 'cover-credit', reason: 'claimed-without-edit' });
  assert.equal(completedEdit('set_details', { title: 'Sample' }), 'page-layout');
  const edit = completedEdit('set_details', { author_colour: '#ffffff' });
  assert.equal(edit, 'cover-credit');
  assert.equal(editFeedback(ask, '変更しました。', '', '', new Set([edit!])), undefined);
  assert.equal(editFeedback(ask, 'どの表紙ですか？', '', '', new Set()), undefined);
});

test('a later complaint can identify an unsuccessful edit even when the first reply sounded helpful', () => {
  assert.deepEqual(editFeedback('まだ変わっていません。', '', '挿絵を描き直して', '', new Set()), { topic: 'picture-edit', reason: 'maker-reported-no-change' });
  assert.equal(editFeedback('ありがとう', 'どういたしまして', '挿絵を描き直して', '', new Set()), undefined);
  assert.equal(editFeedback('Make the author credit white', 'I changed it.', '', ''), undefined);
});
