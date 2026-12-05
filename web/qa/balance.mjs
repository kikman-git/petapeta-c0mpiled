import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';

const project = process.env.GCLOUD_PROJECT;
assert.match(project ?? '', /^demo-/);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8180');
const require = createRequire(new URL('../../backend/functions/package.json', import.meta.url));
require('firebase-admin/app').initializeApp({ projectId: project });
const db = require('firebase-admin/firestore').getFirestore();
const server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), server: { host: '127.0.0.1', port: 5198, strictPort: true } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  for (const [width, locale] of [[390, 'ja'], [1280, 'en']]) {
    const context = await browser.newContext({ viewport: { width, height: 820 }, locale });
    await context.addInitScript(lang => localStorage.setItem('ehon-landing-language', lang), locale);
    const page = await context.newPage();
    const subject = 'balance-' + width;
    const ja = locale === 'ja';
    const text = n => ja ? `のこり ${n} クレジット` : `${n} credits left`;
    let step = 0;
    const dir = process.env.FACTORY_SCREEN_DIR;
    const check = async n => {
      const checkpoint = [width, locale, ++step, n].join('/');

      const label = page.getByRole('banner').getByText(text(n), { exact: true });
      let issue = 'credit-balance';
      try {
        await expect(label).toBeInViewport({ ratio: 0.99, timeout: 12000 });
        await expect(label).toBeVisible();
        if (!page.url().includes('#/b/')) {
          issue = 'shelf-wordmark';
          const mark = page.getByRole('banner').getByText('ぺたぺた', {exact:true});
          await expect(mark).toBeInViewport({ratio:0.99});
          const lines = await mark.evaluate(el => {
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            const tops = new Set();
            while (walker.nextNode()) {
              if (!walker.currentNode.textContent.trim()) continue;
              const range = document.createRange();
              range.selectNodeContents(walker.currentNode);
              for (const rect of range.getClientRects()) tops.add(Math.round(rect.top));
            }
            return tops.size;
          });
          assert.equal(lines, 1, 'The bookshelf wordmark must fit on one line.');
        }
      } catch (error) {
        console.error('FACTORY_UI_REGRESSION ' + issue, { width, route: page.url().includes('#/b/') ? 'maker' : 'shelf', expected: issue === 'shelf-wordmark' ? 'one line' : n });
        if (dir && process.env.FACTORY_SCREEN_PHASE === 'before') {
          await page.screenshot({path:join(dir, 'before.png')});
          writeFileSync(join(dir, 'checkpoint.txt'), checkpoint);
        }
        throw error;
      }
      if (dir && process.env.FACTORY_SCREEN_PHASE === 'after' && existsSync(join(dir, 'checkpoint.txt')) && readFileSync(join(dir, 'checkpoint.txt'), 'utf8') === checkpoint) {
        await page.screenshot({path:join(dir, 'after.png')});
      }
    };
    await page.goto('http://127.0.0.1:5198/signin');
    await page.getByLabel(ja ? 'テスト用アカウント' : 'Test account').fill(subject);
    await page.getByRole('button', { name: ja ? 'テスト環境にログイン' : 'Sign in locally' }).click();
    await page.getByRole('heading', { name: ja ? 'わたしの本棚' : 'My bookshelf' }).waitFor();
    await check(100);
    const records = await require('firebase-admin/auth').getAuth().getUserByEmail(subject + '@example.invalid');
    const wallet = db.doc('limits/' + records.uid);
    assert.equal((await wallet.get()).get('credits'), 100);
    await wallet.update({ credits: 37 });
    await check(37);
    await page.getByRole('button', { name: ja ? '自分のアイデアからつくる' : 'Start with my own idea' }).click();
    await page.waitForURL(/#\/b\//);
    await check(37);
    await wallet.update({ credits: 0 });
    await check(0);
    await page.reload();
    await check(0);
    await context.close();
  }
  console.log('Verified first sign-in, balance changes, editor and zero after refresh in Japanese and English.');
} finally {
  await browser?.close();
  await server.close();
}
