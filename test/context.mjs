import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge' });
try {
  const page = await browser.newPage();
  await page.setContent('<title>Guide</title><article><h2>Finance</h2><p>Bank</p><h2>Geography</h2><p>Bank</p></article>');
  await page.evaluate(() => {
    window.jobs = [];
    window.chrome.runtime = {
      onMessage: { addListener(fn) { window.start = fn; } },
      sendMessage: async () => ({}),
      connect: () => ({
        onMessage: { addListener() {} }, onDisconnect: { addListener() {} },
        postMessage(job) { if (job.text === 'Bank') window.jobs.push(job.context); },
      }),
    };
  });
  await page.addScriptTag({ path: 'extension/content.js' });
  await page.evaluate(() => window.start({ type: 'plamo-translate', lang: 'ko' }));
  await page.waitForFunction(() => window.jobs.length === 2, null, { timeout: 3000 });
  assert.deepEqual(await page.evaluate(() => window.jobs), ['Guide\nFinance', 'Guide\nGeography']);
} finally {
  await browser.close();
}
