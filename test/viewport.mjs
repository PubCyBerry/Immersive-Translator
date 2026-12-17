import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { viewportLanguage } from '../extension/languages.js';

const browser = await chromium.launch(process.env.CHROMIUM_PATH
  ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'msedge' });
try {
  const page = await browser.newPage();
  await page.setContent(`
    <nav>Ignore navigation</nav>
    <p hidden>Hidden</p><p class="notranslate">Translation</p>
    <p>Bonjour tout le monde</p><textarea>Private draft</textarea>
    <p style="position:absolute;top:2000px">Below the fold</p>`);
  await page.evaluate(() => {
    window.chrome.i18n = { detectLanguage: async sample => {
      window.sample = sample;
      return { isReliable: true, languages: [
        { language: 'en', percentage: 21 }, { language: 'fr', percentage: 79 },
      ] };
    } };
  });
  assert.equal(await page.evaluate(viewportLanguage), 'fr');
  assert.equal(await page.evaluate(() => window.sample.trim()), 'Bonjour tout le monde');
  await page.evaluate(() => {
    window.chrome.i18n.detectLanguage = async () => ({
      isReliable: false, languages: [{ language: 'en', percentage: 100 }],
    });
  });
  assert.equal(await page.evaluate(viewportLanguage), '');
  // 이름과 짧은 항목이 섞여 전체 판정이 불확실해도, 과반인 언어를 확실하게 판정된 글이 뒷받침하면 받아들인다.
  await page.setContent('<h1>Sudachi</h1><p>日本語 README</p><p>Please read the migration guide before upgrading.</p>');
  await page.evaluate(() => {
    window.reliable = 'en';
    window.chrome.i18n.detectLanguage = async text => text.includes('\n')
      ? { isReliable: false, languages: [{ language: 'en', percentage: 89 }, { language: 'ja', percentage: 1 }] }
      : { isReliable: text.startsWith('Please'), languages: [{ language: text.startsWith('Please') ? window.reliable : 'zu', percentage: 100 }] };
  });
  assert.equal(await page.evaluate(viewportLanguage), 'en');
  await page.evaluate(() => { window.reliable = 'de'; });
  assert.equal(await page.evaluate(viewportLanguage), '');
} finally {
  await browser.close();
}
