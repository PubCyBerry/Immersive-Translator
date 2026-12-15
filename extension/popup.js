async function send(type) {
  if (type !== 'plamo-restore' && source.value === select.value) {
    status.textContent = '원본 언어와 대상 언어를 다르게 선택하세요.';
    return;
  }
  const { scope, headings, size, gap, tables } = localStorage;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    await chrome.tabs.sendMessage(tab.id, {
      type, source: source.value, lang: select.value, settings: { scope, headings, size, gap, tables },
    });
    close();
  } catch (e) {
    status.textContent = `이 페이지에서는 실행할 수 없습니다. (${e?.message ?? e})`;
  }
}

document.getElementById('translate').onclick = () => send('plamo-translate');
document.getElementById('restore').onclick = () => send('plamo-restore');
document.getElementById('options').onclick = () => chrome.runtime.openOptionsPage();
document.getElementById('selection').onclick = () => send('plamo-selection');
document.getElementById('hover').onclick = () => send('plamo-hover');
document.getElementById('pdf').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('pdf.html') });
