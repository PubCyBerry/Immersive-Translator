import { LANGS, pageLanguage, preferences, selectionTitle } from './languages.js';

const select = document.getElementById('lang');
const source = document.getElementById('source');
// 팝업을 열었거나 팝업 안에서 움직이면 곧 번역을 누를 것으로 보고 번역 엔진을 깨워 둔다.
// 모델이 올라와 있지 않으면 엔진은 아무것도 하지 않는다.
chrome.runtime.sendMessage({ type: 'ensure-offscreen' }).then(() => {
  const engine = chrome.runtime.connect({ name: 'plamo-warm' });
  let last = 0;
  const warm = () => {
    if (Date.now() - last < 300) return;
    last = Date.now();
    try {
      engine.postMessage(0);
    } catch {
      // 번역 엔진이 닫혔으면 번역을 누를 때 다시 열린다.
    }
  };
  warm();
  addEventListener('pointermove', warm);
  addEventListener('focusin', warm);
});
const status = document.getElementById('status');
const names = new Intl.DisplayNames(['ko'], { type: 'language' });

for (const [name, code] of LANGS.map((code) => [names.of(code), code]).sort((a, b) => a[0].localeCompare(b[0], 'ko'))) {
  source.add(new Option(name, code));
  select.add(new Option(name, code));
}
const saved = preferences();
select.value = saved.lang;
source.value = saved.source;
const activeTab = chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => tab);
let detected;
function detect() {
  detected ??= activeTab.then(tab => pageLanguage(tab.id)).catch(() => '');
  return detected;
}
function showDetection() {
  if (!source.value) detect().then(code => {
    if (code) source.options[0].textContent = '자동 (' + names.of(code) + ')';
  });
}
showDetection();
for (const field of [source, select]) {
  field.onchange = () => {
    localStorage.setItem(field.id, field.value);
    if (field === source) showDetection();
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
    const tab = await activeTab;
    const auto = type === 'plamo-translate' && !source.value ? await detect() : '';
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    await chrome.tabs.sendMessage(tab.id, {
      type, source: source.value || (auto === select.value ? '' : auto), lang: select.value, settings,
    });
    close();
  } catch (e) {
    status.textContent = `이 페이지에서는 실행할 수 없습니다. (${e?.message ?? e})`;
  }
}

document.getElementById('translate').onclick = () => send('plamo-translate');
document.getElementById('restore').onclick = () => send('plamo-restore');
document.getElementById('options').onclick = () => chrome.runtime.openOptionsPage();
