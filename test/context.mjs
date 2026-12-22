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
      sendMessage: async msg => { window.sent = msg; return {}; },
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
  // 모델을 불러오는 동안 스피너만 표시하고, 불러오기가 끝나면 숨긴다.
  await page.evaluate(() => window.receive({ type: 'status', state: 'loading', text: '모델 로드 중…' }));
  assert.ok(await toast.isVisible());
  assert.equal(await toast.innerText(), '');
  assert.equal(await toast.getAttribute('aria-label'), 'Immersive Translator: 모델 로드 중…');
  await page.evaluate(() => {
    window.receive({ type: 'status', state: 'ready' });
    for (const id of window.requests) window.receive({ id, text: '은행', backend: 'CPU' });
  });
  assert.ok(await toast.isHidden());
  assert.ok(await page.locator('.plamo-translation').count());
  // 모델을 내려받는 동안에는 스피너 옆에 진행률을 표시한다.
  await page.evaluate(() => window.receive({ type: 'status', download: 'progress', text: '모델 다운로드 중 50%' }));
  assert.equal(await toast.innerText(), 'Immersive Translator: 모델 다운로드 중 50%');
  await page.evaluate(() => {
    window.receive({ type: 'status', download: 'complete', text: '모델 다운로드 완료' });
    window.receive({ type: 'status', state: 'loading', text: '모델 로드 중…' });
  });
  assert.equal(await toast.innerText(), '');
  await page.evaluate(() => window.receive({ type: 'status', state: 'ready' }));
  assert.ok(await toast.isHidden());

  // 뒤로 가기 캐시에서 돌아온 페이지는 번역문을 그대로 쓰고, 그사이 원문 보기를 눌렀으면 지운다.
  const translated = page.locator('.plamo-translation');
  const count = await translated.count();
  const requested = await page.evaluate(() => {
    for (const type of ['pagehide', 'pageshow']) dispatchEvent(new PageTransitionEvent(type, { persisted: true }));
    return window.requests.length;
  });
  assert.deepEqual(await page.evaluate(() => [window.sent.type, window.sent.shown.lang]), ['plamo-pageshow', 'ko']);
  await page.evaluate(() => window.start({ type: 'plamo-translate', lang: 'ko', resume: true }));
  await page.waitForTimeout(300);
  assert.equal(await translated.count(), count);
  assert.equal(await page.evaluate(() => window.requests.length), requested);
  // 페이지를 이동하면서 body를 교체하는 사이트에서도 번역을 이어간다.
  await page.evaluate(() => {
    const body = document.createElement('body');
    body.innerHTML = '<article><p id="swapped">Harbor</p></article>';
    document.body.replaceWith(body);
  });
  await page.waitForFunction(count => window.requests.length > count, requested, { timeout: 3000 });
  await page.evaluate(() => window.receive({ id: window.requests.at(-1), text: '항구', backend: 'CPU' }));
  await page.locator('#swapped .plamo-translation').waitFor({ timeout: 3000 });
  await page.evaluate(() => window.start({ type: 'plamo-restore', resume: true }));
  assert.equal(await translated.count(), 0);

  // 기본 설정은 화면에 보이는 메뉴와 버튼까지 번역하고, 본문 우선은 본문만 번역한다.
  const around = await browser.newPage();
  await around.setContent(`<title>Guide</title>
    <header><input id="search" placeholder="Search docs" style="width:300px"><button id="go"
      style="display:flex;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Find</button></header>
    <nav><div id="beside">Contents</div><div id="below" style="width:90px"><a href="https://example.com/4" style="display:inline-block">Narrow items</a></div><div aria-hidden="true">Languages</div>
      <button style="width:22px;height:22px;overflow:hidden"><span
        style="position:absolute;width:1px;height:1px;overflow:hidden">Toggle section</span></button>
      <i style="font-family:'Material Icons'">menu</i></nav>
    <div style="width:100px;margin-left:8px"><div id="wide" style="margin-right:-40px">Top of page</div></div>
    <div style="display:flex;width:200px"><b style="flex:none">Someone</b><div id="and">and</div><span style="flex:none;width:90px">Others</span></div>
    <div id="row" style="display:flex;align-items:flex-start;width:300px;line-height:20px">Row</div>
    <div style="display:flex;height:21px"><span id="tab" style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Insights</span></div>
    <div class="CommitAttributionContainer__x"><span>and</span></div>
    <table><tr><td><div class="react-directory-filename-column"><a href="https://example.com/tree/main/examples">examples</a></div></td><td>Add examples</td></tr></table>
    <ul role="tree" aria-label="Files"><li>licenses</li></ul><div data-testid="breadcrumbs-filename">scripts</div>
    <div id="host">Fallback date</div><div style="display:flex;width:90px;height:20px;white-space:nowrap">
      <div style="display:contents"><span id="crowded" style="flex:none">Products</span><i style="flex:none;width:30px"></i></div></div>
    <main><article><p><a href="https://example.com/1">[Docs] Update guide (</a><a href="https://example.com/2">#12</a><a href="https://example.com/1">)</a></p>
      <p id="muted" style="color:rgb(0,0,0)"><span style="color:rgb(90,90,90);font-weight:600;font-size:13px;opacity:.8">Muted note</span></p>
      <p id="black"><a href="https://example.com/3" style="color:rgb(10,10,10);text-decoration:none">Plain link</a></p>
      <p id="note">Noted<sup style="font-size:10px;line-height:1"><a href="https://example.com/#n3" style="color:rgb(1,2,3)"><span>[</span>Note 3<span>]</span></a></sup> claim</p>
      <p>Open the <ruby>project<rt>reading</rt></ruby>.</p><pre>const a = 1;</pre></article></main>`);
  await around.evaluate(() => {
    document.querySelector('#host').attachShadow({ mode: 'open' }).textContent = 'last month';
    window.chrome.runtime = {
      onMessage: { addListener(fn) { window.start = fn; } }, sendMessage: async () => ({}),
      connect: () => ({
        onMessage: { addListener(fn) { window.receive = fn; } }, onDisconnect: { addListener() {} }, disconnect() {},
        postMessage(job) {
          if (!job.text) return;
          window.texts.push(job.text);
          const result = '번역 ' + window.texts.length + (job.text.startsWith('Noted') ? '[주석 3]' : '');
          setTimeout(() => window.receive({ id: job.id, text: job.text.startsWith('[Plain') ? `[${result}](1)` : result, backend: 'CPU' }));
        },
      }),
    };
  });
  await around.addScriptTag({ path: 'extension/content.js' });
  const run = async settings => {
    await around.evaluate(settings => {
      window.texts = [];
      window.start({ type: 'plamo-translate', lang: 'ko', settings });
    }, settings);
    await around.waitForFunction(() => document.querySelector('p .plamo-translation'), null, { timeout: 3000 });
    await around.waitForTimeout(300);
    return around.evaluate(() => window.texts);
  };
  const texts = await run({});
  const article = ['[Docs] Update guide ([#12](1))', 'Muted note', '[Plain link](1)', 'Noted[Note 3] claim', 'Open the project.'];
  assert.deepEqual(texts.slice(0, 5), article, '본문을 메뉴보다 먼저 번역');
  assert.deepEqual([...texts].sort(), [...article, 'Add examples', 'Contents', 'Find', 'Insights', 'Languages', 'Narrow items', 'Others', 'Products', 'Row', 'Search docs', 'Someone', 'Top of page', 'and'].sort());
  assert.ok((await around.locator('#and').boundingBox()).height < 30, '좁은 항목에서 글자마다 줄을 바꾸지 않음');
  assert.match(await around.locator('#search').getAttribute('placeholder'), /^Search docs \(번역 \d+\)$/);
  assert.ok((await around.locator('#go .plamo-translation').boundingBox()).width > 10);
  assert.ok(await around.locator('#wide .plamo-translation').isVisible());
  assert.ok((await around.locator('#tab .plamo-translation').boundingBox()).width > 10);
  assert.equal(await around.locator('#crowded .plamo-translation').evaluate(el => el.style.display), 'none', '이웃을 행 밖으로 밀어내는 번역문은 숨김');
  // 메뉴는 번역문을 오른쪽에 놓고, 폭이 모자라면 아래에 놓는다.
  assert.equal(await around.locator('#beside .plamo-translation').evaluate(el => getComputedStyle(el).display), 'inline');
  assert.deepEqual(await around.locator('#below .plamo-translation').evaluate(el => [el.style.display, el.style.marginInlineStart, el.style.textDecorationLine]),
    ['block', '0px', '']);
  const [row, beside] = await Promise.all(['#row', '#row .plamo-translation'].map(selector => around.locator(selector).boundingBox()));
  assert.equal(beside.y, row.y, '가로 배치에서는 번역문을 원문과 같은 높이에 놓음');
  // 번역문은 원문 글자의 색, 굵기, 크기, 밑줄을 따른다.
  const look = (selector, keys) => around.locator(selector).evaluate((el, keys) => keys.map(key => getComputedStyle(el)[key]), keys);
  const text = ['color', 'fontWeight', 'fontSize', 'fontFamily', 'opacity'];
  assert.deepEqual(await look('#muted .plamo-translation', text), await look('#muted > span:not(.plamo-translation)', text));
  const link = ['color', 'fontWeight', 'fontSize', 'textDecorationLine'];
  assert.deepEqual(await look('#black .plamo-translation a', link), await look('#black > a', link));
  // 각주 번호는 원문과 같은 위 첨자와 주소로 표시한다.
  const note = around.locator('#note .plamo-translation sup');
  assert.equal(await note.textContent(), '[주석 3]');
  assert.deepEqual(await look('#note .plamo-translation sup a', link), await look('#note > sup a', link));
  assert.ok((await note.locator('a').getAttribute('href')).endsWith('#n3'));
  await around.evaluate(() => window.start({ type: 'plamo-restore' }));
  assert.equal(await around.locator('#search').getAttribute('placeholder'), 'Search docs');
  assert.equal(await around.locator('.plamo-translation').count(), 0);
  assert.deepEqual(await run({ scope: 'main' }), article);
} finally {
  await browser.close();
}
