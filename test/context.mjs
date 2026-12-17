import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch(process.env.CHROMIUM_PATH
  ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'msedge' });
try {
  const page = await browser.newPage();
  await page.setContent('<title>Guide</title><article><h2>Finance</h2><p>Bank</p><h2>Geography</h2><p>Bank</p></article>');
  await page.evaluate(() => {
    window.jobs = [];
    window.requests = [];
    window.chrome.runtime = {
      onMessage: { addListener(fn) { window.start = fn; } },
      sendMessage: async () => ({}),
      connect: () => ({
        onMessage: { addListener(fn) { window.receive = fn; } }, onDisconnect: { addListener() {} },
        disconnect() {},
        postMessage(job) { window.requests.push(job.id); if (job.text === 'Bank') window.jobs.push(job.context); },
      }),
    };
  });
  await page.addScriptTag({ path: 'extension/content.js' });
  await page.evaluate(() => window.start({ type: 'plamo-translate', lang: 'ko' }));
  await page.waitForFunction(() => window.jobs.length === 2, null, { timeout: 3000 });
  assert.deepEqual(await page.evaluate(() => window.jobs), ['Guide\nFinance', 'Guide\nGeography']);
  const toast = page.locator('div.notranslate[role=status]');
  assert.equal(await toast.count(), 0);
  await page.evaluate(() => {
    window.receive({ type: 'status', text: '모델 로드 중…' });
    for (const id of window.requests) window.receive({ id, text: '은행', backend: 'CPU' });
  });
  assert.equal(await toast.count(), 0);
  assert.ok(await page.locator('.plamo-translation').count());
  await page.evaluate(() => window.receive({ type: 'status', download: 'progress', text: '모델 다운로드 중 50%' }));
  assert.equal(await toast.innerText(), 'Immersive Translator: 모델 다운로드 중 50%');
  await page.evaluate(() => {
    window.receive({ type: 'status', download: 'complete', text: '모델 다운로드 완료' });
    window.receive({ type: 'status', text: '모델 로드 중…' });
  });
  assert.equal(await toast.innerText(), 'Immersive Translator: 모델 다운로드 완료');
  await toast.waitFor({ state: 'hidden', timeout: 6000 });
} finally {
  await browser.close();
}
