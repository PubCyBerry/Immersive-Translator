// PLaMo 3 Translate가 지원하는 언어 코드 (모델 카드의 Supported Languages)
const LANGS =
  'ja en zh-hans zh-hant ko ar az be bg bn ca ceb de es et eu fa fr gu he hi hr hu hy id it jv ka kk km lt lv ml mr ms my ne nl pa pl ru si sk sl sr sw ta te th tl ur uz vi'.split(' ');

const select = document.getElementById('lang');
const source = document.getElementById('source');
if (localStorage.preload !== 'idle') chrome.runtime.sendMessage({ type: 'ensure-offscreen' });
const status = document.getElementById('status');
const names = new Intl.DisplayNames(['ko'], { type: 'language' });

for (const [name, code] of LANGS.map((code) => [names.of(code), code]).sort((a, b) => a[0].localeCompare(b[0], 'ko'))) {
  source.add(new Option(name, code));
  select.add(new Option(name, code));
}
const ui = navigator.language.toLowerCase().split('-')[0];
select.value = localStorage.lang ?? (LANGS.includes(ui) ? ui : 'en');
source.value = localStorage.source ?? '';
for (const field of [source, select]) {
  field.onchange = () => {
    localStorage.setItem(field.id, field.value);
    status.textContent = '';
  };
}
