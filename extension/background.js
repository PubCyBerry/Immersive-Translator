import { pageLanguage } from './languages.js';

// 모델은 offscreen 문서에서 실행한다: WebGPU를 쓸 수 있고 service worker가 종료돼도 살아 있다.
let creating;

async function ensureOffscreen() {
  if (creating) return creating;
  const open = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (open.length) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: 'offscreen.html',
      reasons: ['WORKERS'],
      justification: '번역 모델을 WebGPU worker에서 실행',
    })
    .finally(() => (creating = undefined));
  await creating;
}

chrome.runtime.onStartup.addListener(ensureOffscreen);
async function readPreferences() {
  await ensureOffscreen();
  return chrome.runtime.sendMessage({ type: 'plamo-preferences' });
}

const pageMenu = 'plamo-translate';
const selectionMenu = 'plamo-selection';
chrome.runtime.onInstalled.addListener(async () => {
  const documentUrlPatterns = ['https://*/*', 'http://*/*', 'file:///*'];
  chrome.contextMenus.create({ id: pageMenu, title: '번역', contexts: ['page'], documentUrlPatterns });
  const { title } = await readPreferences();
  chrome.contextMenus.create({ id: selectionMenu, title, contexts: ['selection'], documentUrlPatterns });
});

// 콘텐츠 스크립트가 없는 탭은 번역하지 않은 탭이다.
const translated = tabId =>
  chrome.tabs.sendMessage(tabId, { type: 'plamo-state' }, { frameId: 0 }).then(state => Boolean(state?.translated), () => false);

// 같은 조건의 항목이 둘이면 브라우저가 하위 메뉴로 묶으므로 항목 하나의 제목을 바꾼다.
// 우클릭 메뉴는 모든 탭이 함께 쓰므로 지금 보이는 탭의 번역 상태에 맞춘다.
let syncing = 0;
async function syncMenu() {
  const id = ++syncing;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const title = tab && (await translated(tab.id)) ? '원문 보기' : '번역';
  if (id === syncing) chrome.contextMenus.update(pageMenu, { title });
}

chrome.runtime.onStartup.addListener(syncMenu);
chrome.tabs.onActivated.addListener(syncMenu);
chrome.windows.onFocusChanged.addListener(syncMenu);
chrome.tabs.onUpdated.addListener((_id, change) => {
  if (change.status) syncMenu();
});

async function runMenu(info, tab) {
  let type = info.menuItemId;
  if (!tab?.id || (type !== pageMenu && type !== selectionMenu)) return;
  if (type === selectionMenu && !info.selectionText?.trim()) return;
  if (type === pageMenu && (await translated(tab.id))) type = 'plamo-restore';
  const frameId = type === selectionMenu ? (info.frameId ?? 0) : 0;
  const { source: saved, lang, settings } = await readPreferences();
  // 선택 영역은 주변 문단과 언어가 다를 수 있어 모델이 직접 감지한다.
  const detected = !saved && type === pageMenu ? await pageLanguage(tab.id) : '';
  const source = saved || (detected === lang ? '' : detected);
  await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [frameId] }, files: ['content.js'] });
  await chrome.tabs.sendMessage(tab.id, { type, source, lang, settings, text: info.selectionText }, { frameId });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  runMenu(info, tab).catch(e => console.warn('메뉴를 실행할 수 없습니다.', e.message));
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'plamo-changed') syncMenu();
  // 설치 직후에는 항목이 아직 없을 수 있으며, 그때는 만들면서 같은 제목을 쓴다.
  if (msg?.type === 'plamo-title') {
    chrome.contextMenus.update(selectionMenu, { title: msg.title }, () => void chrome.runtime.lastError);
  }
  if (msg?.type !== 'ensure-offscreen') return;
  ensureOffscreen().then(
    () => sendResponse({}),
    (e) => sendResponse({ error: String(e?.message ?? e) }),
  );
  return true;
});
