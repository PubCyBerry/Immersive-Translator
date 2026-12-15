import assert from 'node:assert/strict';

export async function checkReader({ context, page, controller, clickPopup, waitForTranslation }) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(page.url());
  await page.locator('main').evaluate(main => {
    main.removeAttribute('id');
    main.innerHTML = `<article>
      <section id="start"><h2>Open the project</h2>
        <p>Choose the project you want to open.</p>
        <p>Review the current settings before continuing.</p>
        <p>Press the button to save your changes.</p></section>
      <section id="excluded"><p>이미 한국어로 작성된 문장입니다.</p><p>https://example.com</p>
        <p>some_config_key</p><p>./project/folder</p><p>support@example.com</p></section>
      <section style="margin-top:5000px" id="end"><h2>Next steps</h2>
        <p>Open your inbox to see the latest messages.</p>
        <p>Choose a folder and save the document.</p>
        <p>The application is now ready to use.</p></section>
      <div style="height:800px"></div></article>`;
    window.timings = {};
    new MutationObserver(() => {
      for (const key of ['start','end']) {
        const count = document.querySelectorAll('#'+key+' .plamo-translation').length;
        if (count && !timings[key+'First']) timings[key+'First'] = Date.now();
        if (count === 4 && !timings[key]) requestAnimationFrame(() => {timings[key] ??= Date.now()});
      }
    }).observe(main, { subtree:true, childList:true });
  });
  const start = await clickPopup('#translate');
  await page.waitForFunction(() => timings.start);
  assert.equal(await page.locator('#excluded .plamo-translation,#end .plamo-translation').count(), 0);
  const jump = await page.evaluate(() => {
    const t = Date.now();
    document.querySelector('#end').scrollIntoView();
    return t;
  });
  await page.waitForFunction(() => timings.end);
  const times = await page.evaluate(() => timings);
  console.log('화면 측정 (ms)', { first: times.startFirst-start, screen: times.start-start, scroll: times.end-jump });

  const added = page.locator('#dynamic .plamo-translation');
  await page.locator('#end').evaluate(el => el.insertAdjacentHTML('beforeend','<p id="dynamic">Select project 2345 to begin.</p>'));
  await added.waitFor({ timeout: 6000 });
  assert.match(await added.innerText(), /2345/);
  await page.locator('#dynamic').evaluate(el => el.firstChild.data = 'Select project 9876 to continue.');
  await page.waitForFunction(() => document.querySelector('#dynamic .plamo-translation')?.innerText.includes('9876'));
  assert.equal(await added.count(), 1);
  await page.evaluate(() => {
    history.pushState({}, '', '/other');
    document.querySelector('article').outerHTML = '<article><p id="new">The meeting will start tomorrow.</p></article>';
  });
  await page.locator('#new .plamo-translation').waitFor({timeout:6000});
  await clickPopup('#restore');
  await page.locator('#new').evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  const bubble = page.locator('[role=tooltip]');
  await clickPopup('#selection');
  await page.waitForFunction(() => document.querySelector('[role=tooltip]')?.textContent.includes('회의'));
  await page.keyboard.press('Escape');
  assert.equal(await bubble.count(), 0);
  await clickPopup('#hover');
  await page.locator('#new').hover();
  await page.waitForFunction(() => document.querySelector('[role=tooltip]')?.textContent.includes('회의'));
  await page.keyboard.press('Escape');
  assert.equal(await bubble.count(), 0);
  await page.keyboard.press('Alt+Shift+T');
  await page.locator('#new .plamo-translation').waitFor({timeout:6000});
  await page.keyboard.press('Alt+Shift+P');
  await page.locator('article').evaluate(el => el.insertAdjacentHTML('beforeend','<p id="paused">A new project is available.</p>'));
  await page.waitForTimeout(600);
  assert.equal(await page.locator('#paused .plamo-translation').count(),0);
  await page.keyboard.press('Alt+Shift+P');
  await page.locator('#paused .plamo-translation').waitFor({timeout:5000});
  await waitForTranslation();
  await clickPopup('#restore');

  const fixture = await context.newPage();
  await fixture.setContent('<h1>Getting started</h1><p style="break-after:page">The meeting starts tomorrow.</p><p>Open project number 4545.</p>');
  const buffer = await fixture.pdf();
  await fixture.close();
  const opened = context.waitForEvent('page');
  await controller.click('#pdf');
  const reader = await opened;
  reader.on('pageerror', e=> console.log('PDF error', e));
  await reader.waitForURL(/pdf\.html$/);
  await reader.locator('#file').setInputFiles({name:'broken.pdf', mimeType:'application/pdf', buffer:Buffer.from('invalid')});
  await reader.locator('#status').waitFor({timeout:5000});
  assert.ok(await reader.locator('#translate').isDisabled());
  await reader.locator('#file').setInputFiles({name:'example.pdf', mimeType:'application/pdf', buffer});
  await reader.locator('#translate:enabled').waitFor({timeout:8000});
  assert.equal(await reader.locator('#page').textContent(),'1 / 2');
  assert.ok(await reader.locator('canvas').isVisible());
  await reader.click('#translate');
  assert.equal(await reader.locator('article p').count(),2);
  await reader.waitForFunction(() => document.querySelectorAll('article .plamo-translation').length === 2);
  assert.match(await reader.locator('article .plamo-translation').last().textContent(), /[가-힣]/);
  await reader.click('#next');
  await reader.waitForFunction(() => document.querySelector('article .plamo-translation')?.textContent.includes('4545'));
  await reader.click('#restore');
  assert.equal(await reader.locator('.plamo-translation').count(),0);
  await reader.close();
}
