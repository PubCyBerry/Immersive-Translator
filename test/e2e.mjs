// Edge에 확장 프로그램을 올려 실제 모델로 페이지를 번역해 본다. 첫 실행은 모델(약 570MB)을 내려받는다.
import assert from 'node:assert/strict';
import { cp, readFile, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const root = join(import.meta.dirname, '..');
const ext = join(tmpdir(), 'immersive-translator-e2e-ext');
const profile = join(tmpdir(), 'immersive-translator-e2e-profile'); // 모델 캐시를 다음 실행에 다시 쓴다.

// 실제 확장과 동일한 사이트 접근 권한으로 페이지 이동을 확인한다.
await rm(ext, { recursive: true, force: true });
await cp(join(root, 'extension'), ext, { recursive: true });
// 테스트 사본에서만 마지막 응답의 실행 장치를 기록한다.
const content = join(ext, 'content.js');
const flush = 'if (mounts.length) flushMounts();';
const script = await readFile(content, 'utf8');
assert.ok(script.includes(flush));
await writeFile(content, script.replace(flush,
  flush + ' document.documentElement.dataset.finishedBackend = msg.backend;'));

const manifest = JSON.parse(await readFile(join(ext, 'manifest.json'), 'utf8'));
assert.deepEqual(manifest.host_permissions, ['http://*/*', 'https://*/*']);

const html = await readFile(join(import.meta.dirname, 'page.html'));
const server = createServer((_req, res) => res.setHeader('content-type', 'text/html').end(html));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;

const context = await chromium.launchPersistentContext(profile, {
  channel: 'msedge',
  headless: false,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
try {
  const previous = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 30_000 }));
  // 영구 프로필에 등록된 이전 버전의 백그라운드 스크립트를 교체한다.
  const next = context.waitForEvent('serviceworker', { timeout: 30_000 });
  await previous.evaluate(() => chrome.runtime.reload());
  const worker = await next;
  const page = await context.newPage();
  page.on('console', (m) => console.log('[page]', m.text()));
  await page.goto(url);
  const original = await page.locator('body').innerHTML();

  const controller = await context.newPage();
  await controller.goto(new URL('options.html', worker.url()).href);
  await controller.waitForFunction(async () =>
    (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length === 1,
    null, { timeout: 5000 });
  await controller.goto(new URL('popup.html', worker.url()).href);
  // 본문 추출을 보는 검사는 본문 우선으로, 기본값인 주변 영역 포함은 아래에서 따로 확인한다.
  await controller.evaluate(() => {
    localStorage.clear();
    localStorage.scope = 'main';
  });
  await controller.reload();
  assert.equal(await controller.inputValue('#source'), '');
  await controller.selectOption('#lang', 'ko');
  const settingsTab = context.waitForEvent('page');
  await controller.click('#options');
  const settings = await settingsTab;
  await settings.waitForURL(new URL('options.html', worker.url()).href);
  assert.equal(await settings.inputValue('[name="keepTranslation"]'), 'on');
  // 설정은 저장 단추를 눌러야 적용된다.
  async function saveSettings(changes = {}) {
    for (const [name, value] of Object.entries(changes)) {
      const field = settings.locator(`[name="${name}"]`);
      if (await field.evaluate(el => el.tagName) === 'SELECT') await field.selectOption(value);
      else await field.fill(value);
    }
    await settings.click('#save');
    assert.equal(await settings.locator('#save.primary').count(), 0);
  }
  async function clickPopup(button, wait = 0) {
    if (button === '#translate') await page.evaluate(() => delete document.documentElement.dataset.finishedBackend);
    await page.bringToFront();
    await worker.evaluate(async () => chrome.action.openPopup({ windowId: (await chrome.windows.getLastFocused()).id }));
    const options = { timeout: 5000, polling: 100 };
    await controller.waitForFunction(
      () => chrome.extension.getViews({ type: 'popup' })[0]?.document.querySelector('#lang option'),
      null, options,
    );
    if (wait) await page.waitForTimeout(wait);
    const start = await controller.evaluate((button) => {
      const [popup] = chrome.extension.getViews({ type: 'popup' });
      const time = Date.now();
      popup.document.querySelector(button).click();
      return time;
    }, button);
    await controller.waitForFunction(() => !chrome.extension.getViews({ type: 'popup' }).length, null, options);
    return start;
  }

  async function waitForTranslation(timeout = 30_000) {
    await page.waitForFunction(() => document.documentElement.dataset.finishedBackend, null, { timeout });
  }

  // 모델을 불러오는 동안 오른쪽 아래에 스피너를 표시하고, 다 불러오면 숨긴다.
  await page.evaluate(() => {
    window.spinner = [];
    new MutationObserver(() => {
      const toast = document.querySelector('div.notranslate[role=status][aria-label*="모델 로드"]');
      if (!toast || toast.style.display === window.spinner.at(-1)?.display) return;
      const { right, bottom } = toast.getBoundingClientRect();
      const { clientWidth, clientHeight } = document.documentElement;
      window.spinner.push({ display: toast.style.display, right: clientWidth - right, bottom: clientHeight - bottom });
    }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
  });
  const started = Date.now();
  await clickPopup('#translate');
  await waitForTranslation(20 * 60_000);
  assert.deepEqual(await page.evaluate(() => spinner.map(({ display }) => display)), ['flex', 'none']);
  assert.deepEqual(await page.evaluate(() => [spinner[0].right, spinner[0].bottom]), [16, 16]);
  const backendUsed = () => page.locator('html').getAttribute('data-finished-backend');
  console.log(`소요 시간 ${((Date.now() - started) / 1000).toFixed(1)}s`);

  const translations = page.locator('.plamo-translation');
  const ids = ['#title', '#para', '#ja', '#package', '#feature', '#names', '#cloud', '#variants'];
  assert.equal(await translations.count(), ids.length);
  assert.equal(await page.locator('table .plamo-translation, aside .plamo-translation').count(), 0);
  for (const id of ids) {
    const result = page.locator(`${id} > .plamo-translation[lang="ko"]`);
    assert.equal(await result.count(), 1);
    assert.ok(await result.isVisible());
    console.log(id, '=>', await page.locator(id).innerText());
    assert.match(await result.textContent(), /[가-힣]/);
    assert.equal(await result.evaluate(el => getComputedStyle(el).display), id === '#title' ? 'inline' : 'block');
  }
  assert.match(await page.locator('#title').innerText(), /^Get Started/);
  assert.match(await page.locator('#para').innerText(), /^For an advanced example.*WebLLM Chat\.\n/);
  assert.equal(await page.locator('#para .plamo-translation a').getAttribute('href'), 'https://example.com/dashboard');
  assert.equal(await page.locator('#package .plamo-translation code').textContent(), '@openuidev/channels');
  for (const [id, terms] of Object.entries({
    names: ['Claude', 'Qwen', 'Nemotron', 'Inkling'],
    cloud: ['클라우드', 'Claude'],
    variants: ['claude', 'Inkling-2-Mini', 'Qwen3.5-7B'],
  })) {
    const translated = await page.locator(`#${id} .plamo-translation`).textContent();
    for (const term of terms) assert.ok(translated.includes(term), translated);
  }
  assert.match(await page.locator('#feature .plamo-translation strong').textContent(), /[가-힣]/);
  assert.equal(await page.locator('#feature .plamo-translation a').getAttribute('href'), url + '#benchmarks');
  const source = await page.locator('body').evaluate((body) => {
    const copy = body.cloneNode(true);
    copy.querySelectorAll('.plamo-translation').forEach((node) => node.remove());
    return copy.innerHTML;
  });
  assert.equal(source, original, '번역 중에도 원문과 링크 보존');
  assert.equal(await backendUsed(), 'WebGPU', 'GPU로 실행되지 않음');

  assert.equal(await page.locator('.plamo-translation:visible').count(), ids.length, '완료 전에 모든 번역문 배치');
  const first = await translations.first().elementHandle();
  await clickPopup('#translate');
  await page.waitForFunction((node) => !node.isConnected, first);
  await waitForTranslation();
  assert.equal(await translations.count(), ids.length);
  await clickPopup('#restore');
  await translations.first().waitFor({ state: 'detached' });
  assert.equal(await page.locator('body').innerHTML(), original);

  await clickPopup('#translate');
  await waitForTranslation();
  await page.locator('article').evaluate(el => el.insertAdjacentHTML('beforeend','<section id="end"></section>'));
  const added = page.locator('#dynamic .plamo-translation');
  await page.locator('#end').evaluate(el => el.insertAdjacentHTML('beforeend','<p id="dynamic">Select project 2345 to begin.</p>'));
  await added.waitFor({ timeout: 6000 });
  assert.match(await added.innerText(), /2345/);
  await page.locator('#dynamic').evaluate(el => el.firstChild.data = 'Select project 9876 to continue.');
  await page.waitForFunction(() => document.querySelector('#dynamic .plamo-translation')?.innerText.includes('9876'));
  assert.equal(await added.count(), 1);
  await page.evaluate(() => {
    history.pushState({}, '', '/other');
    document.querySelector('article').outerHTML = '<article class="markdown-body"><p id="new">The meeting will start tomorrow.</p></article>';
  });
  await page.locator('#new .plamo-translation').waitFor({timeout:6000});
  await clickPopup('#restore');
  await page.goto(url);

  // 일반 문서에서 본문과 도구 모음이 같은 main 안에 있는 경우
  await page.locator('main').evaluate(main => main.removeAttribute('id'));
  await page.locator('article').evaluate(article => {
    article.className = 'prose';
    article.innerHTML = '<h2>Get Started</h2><h3 style="width:140px">Allow connections from the gateway</h3>' +
      '<div role="alert"><p>Please check your settings.</p></div><table><tr><td>Details</td></tr></table>';
    article.after(Object.assign(document.createElement('div'), { id: 'toc', textContent: 'On this page' }));
  });
  await controller.selectOption('#source', 'en');
  await controller.reload();
  assert.equal(await controller.inputValue('#source'), 'en');
  assert.equal(await controller.inputValue('#lang'), 'ko');
  await clickPopup('#translate');
  await waitForTranslation();
  assert.equal(await translations.count(), 4);
  assert.equal(await page.locator('h3 .plamo-translation').evaluate(el => el.style.display), 'block');
  assert.equal(await page.locator('[role=alert] .plamo-translation').count(), 1);
  assert.equal(await page.locator('aside .plamo-translation,#toc .plamo-translation,nav .plamo-translation').count(), 0);
  // 저장하지 않은 변경은 적용하지 않고, 저장한 값과 다를 때만 저장 단추를 강조한다.
  assert.equal(await settings.locator('#save.primary').count(), 0);
  await settings.selectOption('[name="scope"]', 'page');
  assert.equal(await settings.locator('#save.primary').count(), 1);
  await settings.selectOption('[name="scope"]', 'main');
  assert.equal(await settings.locator('#save.primary').count(), 0);
  await settings.selectOption('[name="scope"]', 'page');
  await settings.reload();
  assert.equal(await settings.inputValue('[name="scope"]'), 'main');
  await saveSettings({ scope: 'page', tables: 'skip', headings: 'below', size: '90', gap: '0.8' });
  await settings.reload();
  assert.equal(await settings.inputValue('[name="scope"]'), 'page');
  await clickPopup('#translate');
  await waitForTranslation();
  assert.ok(await page.locator('#toc .plamo-translation').isVisible());
  assert.equal(await page.locator('table .plamo-translation').count(), 0);
  assert.ok(await page.locator('nav .plamo-translation').isVisible());
  assert.equal(await page.locator('h2 .plamo-translation').evaluate(el => el.style.display), 'block');
  assert.deepEqual(await page.locator('p .plamo-translation').evaluate(el => [el.style.fontSize, el.style.marginBlockStart]), ['90%', '0.8em']);
  // 기본값 복원도 저장해야 적용된다.
  await settings.click('button[type="reset"]');
  assert.equal(await settings.locator('#save.primary').count(), 1);
  assert.equal(await settings.evaluate(() => localStorage.tables), 'skip');
  await saveSettings();
  await settings.reload();
  assert.equal(await settings.inputValue('[name="scope"]'), 'page');
  assert.match(await settings.inputValue('[name="instruction"]'), /^고유명사는 .*유지하세요\.$/);
  assert.equal(await settings.evaluate(() => localStorage.length), 2, '팝업에서 고른 언어만 남음');
  // 저장된 값이 없으면 번역할 때 모델을 불러오고 쓰지 않으면 해제한다.
  assert.equal(await settings.inputValue('[name="preload"]'), 'idle');
  await clickPopup('#restore');
  await translations.first().waitFor({ state: 'detached' });

  // 저장된 설정이 없으면 메뉴, 버튼, 입력란 안내 문구까지 번역한다.
  await page.goto(url);
  await page.locator('nav').evaluate(nav => nav.insertAdjacentHTML('beforeend',
    '<button id="save">Save changes</button><input id="search" placeholder="Search the documentation">'));
  await clickPopup('#translate');
  await waitForTranslation();
  for (const selector of ['nav', '#save', 'td', 'aside', '#para']) {
    assert.match(await page.locator(`${selector} > .plamo-translation`).first().innerText(), /[가-힣]/, selector);
  }
  assert.match(await page.locator('#search').getAttribute('placeholder'), /^Search the documentation \(.*[가-힣].*\)$/);
  await clickPopup('#restore');
  await translations.first().waitFor({ state: 'detached' });
  assert.equal(await page.locator('#search').getAttribute('placeholder'), 'Search the documentation');
  await saveSettings({ scope: 'main' });

  // 번역 옵션은 모델 카드의 예문으로 확인한다.
  async function translateWith({ source, lang, text, ...options }) {
    await controller.selectOption('#source', source);
    await controller.selectOption('#lang', lang);
    await saveSettings(options);
    await page.locator('article').evaluate((article, text) => {
      article.replaceChildren(Object.assign(document.createElement('p'), { id: 'option', textContent: text }));
    }, text);
    await clickPopup('#translate');
    await waitForTranslation();
    const result = await page.locator('#option .plamo-translation').textContent();
    await clickPopup('#restore');
    await translations.first().waitFor({ state: 'detached' });
    console.log(JSON.stringify(options), '=>', result);
    return result;
  }
  const term = { source: 'ja', lang: 'en', text: 'プロジェクトの管理画面を開いてください。' };
  assert.match(await translateWith({ ...term, glossary: '管理画面 = dashboard' }), /dashboard/i);
  assert.match(await translateWith({ ...term, glossary: '管理画面 = control center' }), /control center/i);
  const paper = { source: 'ja', lang: 'en', text: 'かみを切りました。', glossary: '' };
  // 양자화한 0.8B 모델은 지침을 참고만 하므로, 지침이 전달돼 결과가 달라지는지만 본다.
  assert.notEqual(await translateWith({ ...paper, instruction: '工作で折り紙を作っています。' }),
    await translateWith({ ...paper, instruction: '' }));
  await settings.click('button[type="reset"]');
  await saveSettings({ scope: 'main' });
  await controller.selectOption('#source', 'en');
  await controller.selectOption('#lang', 'ko');

  await page.locator('article').evaluate(el => {
    el.innerHTML = '<p id="new">The meeting will start tomorrow.</p>';
  });
  await page.locator('#new').evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  const bubble = page.locator('[aria-label="선택 영역 번역"]');
  await page.locator('#new').hover();
  await page.waitForTimeout(500);
  assert.equal(await bubble.count(), 0);
  assert.equal(await controller.locator('#hover, #selection').count(), 0);
  // 브라우저 메뉴는 페이지 DOM 밖에 있으므로 클릭 이벤트와 같은 입력으로 처리기를 호출한다.
  const selected = await page.evaluate(() => getSelection().toString());
  assert.ok(selected);
  await worker.evaluate(async ({ url, selected }) => {
    const [tab] = await chrome.tabs.query({ url });
    chrome.contextMenus.onClicked.dispatch({ menuItemId: 'plamo-selection', selectionText: selected, frameId: 0 }, tab);
  }, { url, selected });
  await bubble.filter({ hasText: '회의' }).waitFor({ timeout: 6000 });
  assert.equal(await bubble.getAttribute('lang'), 'ko');
  assert.equal(await translations.count(), 0);
  await page.mouse.click(5, 5);
  assert.equal(await bubble.count(), 0);

  assert.deepEqual(await worker.evaluate(() => chrome.storage.session.getKeys()), []);

  // 선택한 글이 없을 때의 메뉴 항목은 보이는 탭의 상태에 따라 번역과 원문 보기로 바뀐다.
  await worker.evaluate(() => {
    const update = chrome.contextMenus.update.bind(chrome.contextMenus);
    chrome.contextMenus.update = (id, props) => {
      if (id === 'plamo-translate') globalThis.pageTitle = props.title;
      return update(id, props);
    };
  });
  async function pageMenu(expected) {
    let title;
    for (let i = 0; i < 50 && title !== expected; i++) {
      await page.waitForTimeout(100);
      title = await worker.evaluate(() => globalThis.pageTitle);
    }
    assert.equal(title, expected);
  }
  const clickPageMenu = () => worker.evaluate(async url => {
    const [tab] = await chrome.tabs.query({ url });
    chrome.contextMenus.onClicked.dispatch({ menuItemId: 'plamo-translate' }, tab);
  }, url);
  // 자동이면 화면에서 감지한 언어를 싣지 않고 모델이 문단마다 판단한다.
  await controller.selectOption('#source', '');
  await worker.evaluate(() => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = (id, message, ...rest) => {
      if (message.type === 'plamo-translate') globalThis.request = message;
      return send(id, message, ...rest);
    };
  });
  await clickPageMenu();
  await page.locator('#new .plamo-translation').waitFor({ timeout: 6000 });
  assert.deepEqual(await worker.evaluate(() => [request.source, request.lang]), ['', 'ko']);
  await controller.selectOption('#source', 'en');
  await pageMenu('원문 보기');
  await controller.bringToFront();
  await pageMenu('번역');
  await page.bringToFront();
  await pageMenu('원문 보기');
  await clickPageMenu();
  await translations.first().waitFor({ state: 'detached' });
  await pageMenu('번역');
  await clickPageMenu();
  await page.locator('#new .plamo-translation').waitFor({ timeout: 6000 });
  await pageMenu('원문 보기');
  await page.reload();
  await pageMenu('원문 보기');
  await page.locator('#title .plamo-translation').waitFor({ timeout: 8000 });

  const other = url.replace('127.0.0.1', 'localhost') + 'second';
  const onPage = async () => {
    await page.locator('#title .plamo-translation[lang="ko"]').waitFor({ timeout: 8000 });
    assert.equal(await page.locator('#title .plamo-translation').count(), 1);
  };
  await page.goto(other);
  await onPage();
  await page.goBack();
  await onPage();
  await page.goForward();
  await onPage();
  const separate = await context.newPage();
  await separate.goto(other);
  await separate.waitForTimeout(500);
  assert.equal(await separate.locator('.plamo-translation').count(), 0);
  await separate.close();
  assert.equal((await controller.evaluate(() => chrome.storage.session.getKeys())).length, 1);
  await clickPopup('#restore');
  await page.goBack();
  assert.deepEqual(await controller.evaluate(() => chrome.storage.session.getKeys()), []);
  await pageMenu('번역');
  await page.waitForTimeout(500);
  assert.equal(await translations.count(), 0);

  await clickPopup('#translate');
  await onPage();
  await page.goto(other);
  await onPage();
  await saveSettings({ keepTranslation: 'off' });
  await settings.reload();
  assert.equal(await settings.inputValue('[name="keepTranslation"]'), 'off');
  await page.goto(url);
  await pageMenu('번역');
  await clickPopup('#translate');
  await onPage();
  await page.reload();
  await pageMenu('번역');
  await page.waitForTimeout(500);
  assert.equal(await translations.count(), 0);
  await saveSettings({ keepTranslation: 'on' });
  console.log('페이지 이동 후 번역 유지 검사 통과');

  // 고정 높이 링크, 말줄임 열, 좁은 행과 스크롤 영역을 함께 확인한다.
  await page.locator('article').evaluate(article => {
    article.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;width:360px">
        <span id="clip" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Allow connections from the gateway</span>
        <a href="/rank" id="badge" style="display:flex;flex:none;align-items:center;height:19px;font:13px/16px Arial"><span>Leaderboard</span></a>
      </div>
      <div id="row" style="display:flex;white-space:nowrap;align-items:center;width:50vw;height:28px">
        <div>Allow connections from the gateway</div>
      </div>
      <div id="scroll" style="height:40px;overflow:auto"><p style="margin-top:90px">Please check your settings.</p></div>`;
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await clickPopup('#translate');
  await waitForTranslation();
  assert.equal(await page.locator('#badge').evaluate(el => el.scrollHeight), 19);
  assert.ok(await page.locator('#badge .plamo-translation').isVisible());
  assert.ok(await page.locator('#clip .plamo-translation').evaluate(el =>
    el.title === el.textContent && el.clientWidth <= el.parentElement.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis'));
  // 스크롤 영역에 가려진 문단도 스크롤하지 않고 번역한다.
  assert.equal(await page.locator('#scroll .plamo-translation').count(), 1);
  const rowText = page.locator('#row .plamo-translation');
  await rowText.waitFor({ state: 'visible' });
  await page.setViewportSize({ width: 540, height: 720 });
  await rowText.waitFor({ state: 'hidden', timeout: 3000 });
  assert.ok(await page.locator('#row').evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
  await page.setViewportSize({ width: 1280, height: 720 });
  await rowText.waitFor({ state: 'visible', timeout: 3000 });
  await clickPopup('#restore');
  await translations.first().waitFor({ state: 'detached' });

  // 넘친 항목을 사이트가 숨기는 탭 메뉴에서 번역문 때문에 표시와 숨김이 반복되지 않아야 한다.
  await page.locator('article').evaluate(article => {
    article.innerHTML = `
      <div id="tabs" style="width:max-content;height:80px;overflow:hidden">
        <ul style="display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none;font:14px/20px Arial">
          <li style="height:80px">코드</li><li id="tab" style="height:80px;white-space:nowrap">Security and quality</li>
        </ul>
      </div>`;
    const tabs = article.querySelector('#tabs');
    const tab = article.querySelector('#tab');
    tabs.style.width = tabs.offsetWidth + 10 + 'px';
    window.toggles = 0;
    new IntersectionObserver(([entry]) => {
      toggles++;
      tab.style.visibility = entry.isIntersecting ? '' : 'hidden';
      tab.ariaHidden = String(!entry.isIntersecting);
    }, { root: tabs }).observe(tab);
  });
  await clickPopup('#translate');
  await page.locator('#tab[aria-hidden="true"] .plamo-translation').waitFor({ state: 'attached', timeout: 6000 });
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => toggles), 2);
  await clickPopup('#restore');
  await translations.first().waitFor({ state: 'detached' });

  // 클릭부터 첫 번역문, 화면의 네 항목, 번역 도중 멀리 스크롤한 곳의 네 항목, 스크롤하지 않은 나머지 페이지가
  // 표시될 때까지 잰다. rest가 있으면 그만큼 쉬었다가 팝업을 열고 사람이 누르는 속도에 맞춰 0.3초 뒤에 번역을 누른다.
  // 이름이 같으면 같은 글이 되어 이전 결과를 재사용하고, 다르면 모델로 번역한다.
  async function measure(rest, name) {
    await page.goto(page.url());
    await page.locator('main').evaluate((main, name) => {
      main.removeAttribute('id');
      document.title = name;
      const middle = Array.from({ length: 60 }, (_, i) => `<p>Archive entry ${i + 1} was reviewed by the editorial team.</p>`);
      main.innerHTML = `<article>
        <section id="start"><h2>Open the ${name} project</h2>
          <p>Choose the project you want to open.</p>
          <p>Review the current settings before continuing.</p>
          <p>Press the button to save your changes.</p></section>
        <section style="margin-top:3000px" id="middle">${middle.join('')}</section>
        <section style="margin-top:3000px" id="end"><h2>Next ${name} steps</h2>
          <p>Open your inbox to see the latest messages.</p>
          <p>Choose a folder and save the document.</p>
          <p>The application is now ready to use.</p></section>
        <div style="height:800px"></div></article>`;
      window.timings = {};
      new MutationObserver(() => {
        for (const [key, total] of [['start', 4], ['middle', 60], ['end', 4]]) {
          const count = document.querySelectorAll('#'+key+' .plamo-translation').length;
          if (count && !timings[key+'First']) timings[key+'First'] = Date.now();
          if (count === total && !timings[key+'All']) timings[key+'All'] = Date.now();
          if (count === total && !timings[key]) requestAnimationFrame(() => {timings[key] ??= Date.now()});
        }
      }).observe(main, { subtree:true, childList:true });
    }, name);
    if (rest) await page.waitForTimeout(rest);
    const startedAt = await clickPopup('#translate', rest ? 300 : 0);
    await page.waitForFunction(() => timings.start);
    // 화면의 항목을 모두 표시한 뒤에 화면 밖 항목을 표시한다.
    assert.deepEqual(await page.evaluate(() =>
      ['middleFirst', 'endFirst'].filter(key => timings[key] < timings.startAll)), []);
    const jump = await page.evaluate(() => {
      const t = Date.now();
      document.querySelector('#end').scrollIntoView();
      return t;
    });
    await page.waitForFunction(() => timings.end);
    await page.waitForFunction(() => timings.middle, null, { timeout: 120_000 });
    const times = await page.evaluate(() => timings);
    await clickPopup('#restore');
    return { first: times.startFirst-startedAt, screen: times.start-startedAt, scroll: times.end-jump,
      page: times.middle-startedAt };
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  const fresh = await measure(0, 'first');
  console.log('화면 측정 (ms)', fresh);
  console.log('3초 쉰 뒤 측정 (ms)', await measure(3000, 'second'));
  const cached = await measure(0, 'first');
  console.log('같은 글 재번역 측정 (ms)', cached);
  assert.ok(cached.page < fresh.page / 2, '이전 번역 결과를 재사용하지 않음');
  await page.goto(url);

  // 길이가 다른 문단과 중복 문장이 섞여도 요청한 위치에 각각 표시한다.
  const paragraphs = [
    'Please check the project dashboard for the latest changes. '.repeat(8),
    ...Array.from({ length: 32 }, (_, i) => `Open project number ${2100 + (i % 27)}.`),
  ];
  await page.setViewportSize({ width: 1280, height: 2400 });
  await page.locator('article').evaluate((article, texts) => {
    article.replaceChildren(...texts.map(text => Object.assign(document.createElement('p'), { textContent: text })));
  }, paragraphs);
  await clickPopup('#translate');
  await clickPopup('#restore');
  await translations.first().waitFor({ state: 'detached' });
  assert.equal(await page.locator('div.notranslate[role=status]:visible').count(), 0);
  await clickPopup('#translate');
  await waitForTranslation();
  const results = await translations.allTextContents();
  assert.equal(results.length, paragraphs.length);
  assert.match(results[0], /[가-힣]/);
  for (const [i, text] of results.slice(1).entries()) {
    assert.ok(text.includes(String(2100 + (i % 27))), text);
    assert.equal(text, results[1 + (i % 27)]);
  }
  await clickPopup('#restore');
  await translations.first().waitFor({ state: 'detached' });

  // 설정에서 CPU를 고르면 GPU가 있어도 CPU로 실행하고, 자동으로 되돌리면 다시 GPU로 실행한다.
  await page.locator('article').evaluate(article => {
    article.innerHTML = '<p>Please check your settings.</p><p>The meeting will start tomorrow.</p>';
  });
  for (const [device, backend] of [['cpu', 'CPU'], ['auto', 'WebGPU']]) {
    await saveSettings({ device });
    await clickPopup('#translate');
    await waitForTranslation(120_000);
    assert.equal(await backendUsed(), backend);
    assert.equal(await translations.count(), 2);
    await clickPopup('#restore');
    await translations.first().waitFor({ state: 'detached' });
  }
  await page.locator('article').evaluate((article, texts) => {
    article.replaceChildren(...texts.map(text => Object.assign(document.createElement('p'), { textContent: text })));
  }, paragraphs);

  // GPU 프로세스가 종료돼 장치를 잃어도 엔진을 다시 불러와 번역한다.
  const browser = await context.newCDPSession(page);
  await browser.send('Browser.crashGpuProcess');
  await page.waitForTimeout(3000);
  await clickPopup('#translate');
  await waitForTranslation();
  assert.equal(await translations.count(), paragraphs.length);
  assert.equal(await backendUsed(), 'WebGPU');
  await clickPopup('#restore');
  await translations.first().waitFor({ state: 'detached' });

  // 번역이 실행 중일 때 장치를 잃어도 실행 중이던 문단까지 모두 번역한다. 제목을 바꿔 이전 결과를 재사용하지 않게 한다.
  await page.evaluate(() => { document.title = 'Second run'; });
  await clickPopup('#translate');
  await browser.send('Browser.crashGpuProcess');
  await waitForTranslation(180_000);
  assert.equal(await translations.count(), paragraphs.length);
  await clickPopup('#restore');
  await translations.first().waitFor({ state: 'detached' });
  console.log('PASS');
} finally {
  await context.close();
  server.close();
}
