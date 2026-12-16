// PLaMo 3 Translate가 지원하는 언어 코드 (모델 카드의 Supported Languages)
export const LANGS =
  'ja en zh-hans zh-hant ko ar az be bg bn ca ceb de es et eu fa fr gu he hi hr hu hy id it jv ka kk km lt lv ml mr ms my ne nl pa pl ru si sk sl sr sw ta te th tl ur uz vi'.split(' ');

export function preferences() {
  const ui = navigator.language.toLowerCase().split('-')[0];
  const { scope, headings, size, gap, tables } = localStorage;
  return {
    settings: { scope, headings, size, gap, tables },
    source: localStorage.source ?? '',
    lang: localStorage.lang ?? (LANGS.includes(ui) ? ui : 'en'),
  };
}

export function selectionTitle(lang) {
  const name = new Intl.DisplayNames(['ko'], { type: 'language' }).of(lang);
  return `선택 영역을 ${name}로 번역 (PLaMo)`;
}
