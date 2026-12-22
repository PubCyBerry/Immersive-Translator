// PLaMo 3 Translate가 지원하는 언어 코드 (모델 카드의 Supported Languages)
export const LANGS =
  'ja en zh-hans zh-hant ko ar az be bg bn ca ceb de es et eu fa fr gu he hi hr hu hy id it jv ka kk km lt lv ml mr ms my ne nl pa pl ru si sk sl sr sw ta te th tl ur uz vi'.split(' ');

export function preferences() {
  const { scope, headings, size, gap, tables } = localStorage;
  return {
    settings: { scope, headings, size, gap, tables, keepTranslation: localStorage.keepTranslation !== 'off' },
    source: LANGS.includes(localStorage.source) ? localStorage.source : '',
    lang: defaultTarget(localStorage.lang, navigator.languages, navigator.language),
  };
}

export function selectionTitle(lang) {
  const name = new Intl.DisplayNames(['ko'], { type: 'language' }).of(lang);
  return `선택 영역을 ${name}로 번역 (Immersive Translator)`;
}

export function supportedLanguage(tag) {
  if (!tag) return '';
  try {
    const locale = new Intl.Locale(tag);
    if (locale.language === 'zh') return locale.maximize().script === 'Hant' ? 'zh-hant' : 'zh-hans';
    if (locale.language === 'fil') return 'tl';
    return LANGS.includes(locale.language) ? locale.language : '';
  } catch {
    return '';
  }
}

export function defaultTarget(saved, languages = [], fallback) {
  return [saved, ...languages, fallback].map(supportedLanguage).find(Boolean) || 'en';
}

// 탭의 격리된 실행 환경에서만 본문을 읽고 언어 코드만 반환한다.
export async function viewportLanguage() {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let sample = '';
  for (let node = walker.nextNode(); node && sample.length < 4096; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!el || el.closest('script,style,noscript,nav,footer,textarea,select,button,pre,code,[contenteditable],.notranslate,[translate="no"],[aria-hidden="true"]')) continue;
    if (!node.data.trim()) continue;
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.bottom <= 0 || rect.top >= innerHeight ||
        rect.left >= innerWidth || rect.right <= 0 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    sample += node.data.trim().slice(0, 512) + '\n';
  }
  if (!sample) return '';
  const { isReliable, languages } = await chrome.i18n.detectLanguage(sample.slice(0, 4096));
  const top = languages.reduce((best, item) => item.percentage > best.percentage ? item : best, { percentage: 0 });
  if (top.percentage <= 50) return '';
  if (isReliable) return top.language;
  // 이름이나 짧은 항목이 섞이면 전체 판정이 불확실해진다. 같은 언어로 확실하게 판정된 글이 있으면 받아들인다.
  const lines = await Promise.all(sample.split('\n').filter(line => line.trim()).map(line => chrome.i18n.detectLanguage(line)));
  return lines.some(line => line.isReliable && line.languages[0]?.language === top.language) ? top.language : '';
}

export async function pageLanguage(tabId) {
  try {
    const [frame] = await chrome.scripting.executeScript({ target: { tabId }, func: viewportLanguage });
    return supportedLanguage(frame.result);
  } catch {
    return '';
  }
}
