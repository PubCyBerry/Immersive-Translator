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

// 번역을 시작한 탭의 언어만 보관한다. 서비스 워커가 중단돼도 같은 세션에서 이어진다.
const tabKey = id => 'translate-tab:' + id;
chrome.tabs.onRemoved.addListener(id => chrome.storage.session.remove(tabKey(id)));

async function resume(tabId) {
  const key = tabKey(tabId);
  const saved = (await chrome.storage.session.get(key))[key];
  if (!saved || await translated(tabId)) return;
  const { settings } = await readPreferences();
  if (!settings.keepTranslation) return chrome.storage.session.remove(key);
  const [{ documentId }] = await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  // 주입 중 원문 보기나 다른 페이지 이동이 발생하면 오래된 요청을 보내지 않는다.
  const current = (await chrome.storage.session.get(key))[key];
  if (current?.token !== saved.token) return;
  await chrome.tabs.sendMessage(tabId, {
    type: pageMenu, source: saved.source, lang: saved.lang, settings, resume: true,
  }, { documentId });
}

// 뒤로 가기 캐시에서 돌아온 페이지를 탭의 현재 상태에 맞춘다. 번역문이 그대로 맞으면 아무것도 하지 않는다.
async function revisit(tabId, documentId, shown) {
  const { settings } = await readPreferences();
  if (!settings.keepTranslation) return;
  const key = tabKey(tabId);
  const saved = (await chrome.storage.session.get(key))[key];
  if (!saved && !shown) return;
  await chrome.tabs.sendMessage(tabId, saved
    ? { type: pageMenu, source: saved.source, lang: saved.lang, settings, resume: true }
    : { type: 'plamo-restore', resume: true }, { documentId });
}

chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (change.status) syncMenu();
  if (change.status === 'complete' && /^https?:\/\//.test(tab.url ?? '')) {
    resume(id).catch(e => console.debug('번역 유지 건너뜀', e.message));
  }
});

async function runMenu(info, tab) {
  let type = info.menuItemId;
  if (!tab?.id || (type !== pageMenu && type !== selectionMenu)) return;
  if (type === selectionMenu && !info.selectionText?.trim()) return;
  if (type === pageMenu && (await translated(tab.id))) type = 'plamo-restore';
  const frameId = type === selectionMenu ? (info.frameId ?? 0) : 0;
  const { source, lang, settings } = await readPreferences();
  await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [frameId] }, files: ['content.js'] });
  await chrome.tabs.sendMessage(tab.id, { type, source, lang, settings, text: info.selectionText }, { frameId });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  runMenu(info, tab).catch(e => console.warn('메뉴를 실행할 수 없습니다.', e.message));
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'plamo-pageshow' && sender.tab && sender.frameId === 0) {
    revisit(sender.tab.id, sender.documentId, msg.shown).catch(e => console.debug('번역 유지 건너뜀', e.message));
  }
  if (msg?.type === 'plamo-changed' && sender.tab && sender.frameId === 0) {
    const key = tabKey(sender.tab.id);
    if (!msg.resume) {
      if (msg.keep) {
        chrome.storage.session.set({ [key]: { source: msg.source, lang: msg.lang, token: crypto.randomUUID() } });
      } else {
        chrome.storage.session.remove(key);
      }
    }
    syncMenu();
  }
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
