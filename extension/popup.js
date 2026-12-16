import { LANGS, preferences, selectionTitle } from './languages.js';

const select = document.getElementById('lang');
const source = document.getElementById('source');
if (localStorage.preload !== 'idle') chrome.runtime.sendMessage({ type: 'ensure-offscreen' });
const status = document.getElementById('status');
const names = new Intl.DisplayNames(['ko'], { type: 'language' });

for (const [name, code] of LANGS.map((code) => [names.of(code), code]).sort((a, b) => a[0].localeCompare(b[0], 'ko'))) {
  source.add(new Option(name, code));
  select.add(new Option(name, code));
}
const saved = preferences();
select.value = saved.lang;
source.value = saved.source;
for (const field of [source, select]) {
  field.onchange = () => {
    localStorage.setItem(field.id, field.value);
    if (field === select) chrome.contextMenus.update('plamo-selection', { title: selectionTitle(field.value) });
    status.textContent = '';
  };
}

async function send(type) {
  if (type === 'plamo-translate' && source.value === select.value) {
    status.textContent = '원본 언어와 대상 언어를 다르게 선택하세요.';
    return;
  }
  const { settings } = preferences();
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    await chrome.tabs.sendMessage(tab.id, {
      type, source: source.value, lang: select.value, settings,
    });
    close();
  } catch (e) {
    status.textContent = `이 페이지에서는 실행할 수 없습니다. (${e?.message ?? e})`;
  }
}

document.getElementById('translate').onclick = () => send('plamo-translate');
document.getElementById('restore').onclick = () => send('plamo-restore');
document.getElementById('options').onclick = () => chrome.runtime.openOptionsPage();
