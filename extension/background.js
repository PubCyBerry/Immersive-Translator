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
chrome.runtime.onInstalled.addListener(ensureOffscreen);

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== 'ensure-offscreen') return;
  ensureOffscreen().then(
    () => sendResponse({}),
    (e) => sendResponse({ error: String(e?.message ?? e) }),
  );
  return true;
});
