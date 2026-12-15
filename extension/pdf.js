import { getDocument, GlobalWorkerOptions } from './vendor/pdfjs/build/pdf.min.mjs';

const asset = path => chrome.runtime.getURL('vendor/pdfjs/' + path);
GlobalWorkerOptions.workerSrc = asset('build/pdf.worker.min.mjs');
const byId = id => document.getElementById(id);
const canvas = document.querySelector('canvas');
const article = document.querySelector('article');
const file = byId('file');
const info = byId('page');
const error = byId('status');
let pdf, current = 0, translating = false;

function restore() {
  if (translating) globalThis.__plamoTranslator({ type: 'plamo-restore' });
  translating = false;
  byId('restore').disabled = true;
}

function translate() {
  const source = byId('source').value;
  const lang = byId('lang').value;
  if (source === lang) {
    error.textContent = '원본 언어와 대상 언어를 다르게 선택하세요.';
    return;
  }
  const { size, gap } = localStorage;
  translating = true;
  byId('restore').disabled = false;
  globalThis.__plamoTranslator({ type: 'plamo-translate', source, lang, settings: { size, gap } });
}

function paragraphs(items) {
  const out = [];
  let line = '', previous, first;
  function flush() {
    const text = line.trim();
    if (!text) return;
    const separate = !previous || Math.abs(previous.height - first.height) > first.height * 0.2 ||
      Math.abs(previous.transform[5] - first.transform[5]) > first.height * 1.8;
    if (separate || /[.!?。！？:]$/.test(out.at(-1)) || out.at(-1).length > 450) out.push(text);
    else out[out.length - 1] += ' ' + text;
    previous = first;
    first = undefined;
    line = '';
  }
  for (const item of items) {
    if (item.str == null) continue;
    if (item.str.trim()) first ??= item;
    line += item.str;
    if (item.hasEOL) flush();
  }
  flush();
  return out;
}

async function openPage(number, input) {
  const resume = translating && !input;
  restore();
  file.disabled = byId('prev').disabled = byId('next').disabled = byId('translate').disabled = true;
  canvas.hidden = true;
  article.replaceChildren();
  error.textContent = '';
  info.textContent = '불러오는 중…';
  try {
    if (input) {
      await pdf?.destroy();
      pdf = undefined;
      current = 0;
      const loading = getDocument({
        data: await input.arrayBuffer(), cMapUrl: asset('cmaps/'), cMapPacked: true,
        standardFontDataUrl: asset('standard_fonts/'), wasmUrl: asset('wasm/'), iccUrl: asset('iccs/'),
        maxImageSize: 32_000_000, enableXfa: false,
      });
      try {
        pdf = await loading.promise;
      } catch (e) {
        await loading.destroy();
        throw e;
      }
    }
    current = number;
    const page = await pdf.getPage(number);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2, 2200 / Math.max(base.width, base.height)) });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
    canvas.hidden = false;
    const lines = paragraphs((await page.getTextContent()).items);
    page.cleanup();
    for (const text of lines) {
      const p = document.createElement('p');
      p.dir = 'auto';
      p.textContent = text;
      article.append(p);
    }
    if (!lines.length) error.textContent = '추출할 텍스트가 없습니다. 스캔본은 OCR이 필요합니다.';
    byId('translate').disabled = !lines.length;
    if (lines.length && resume) translate();
    window.scrollTo(0, 0);
  } catch (e) {
    error.textContent = e.name === 'PasswordException' ? '암호가 없는 PDF를 열어 주세요.' : 'PDF를 읽을 수 없습니다.';
  } finally {
    file.disabled = false;
    info.textContent = pdf ? `${current} / ${pdf.numPages}` : 'PDF 파일을 선택하세요';
    byId('prev').disabled = !pdf || current <= 1;
    byId('next').disabled = !pdf || current >= pdf.numPages;
  }
}

file.onchange = () => { if (file.files.length) openPage(1, file.files[0]); };
byId('prev').onclick = () => openPage(current - 1);
byId('next').onclick = () => openPage(current + 1);
byId('translate').onclick = translate;
byId('restore').onclick = restore;
