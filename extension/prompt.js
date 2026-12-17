// 설정 화면에 기본값으로 보여 주는 번역 지침. 사용자가 고치거나 비울 수 있다.
export const INSTRUCTION = '고유명사는 번역하거나 음역하지 말고 원문 표기를 그대로 유지하세요.';

// 페이지 글과 설정값이 PFML3 제어 토큰을 주입하지 못하게 한다.
const clean = s => s.replaceAll('<|plamo:', '<|plamo :');

// 한 줄에 하나씩 적은 '원문 용어 = 번역 용어'를 읽는다.
export function terms(glossary = '') {
  return glossary.split('\n').map(line => {
    const at = line.indexOf('=');
    return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
  }).filter(([source, target]) => source && target);
}

// 모델 카드의 PFML3 순서(context, glossary, input, output)를 따른다.
// https://huggingface.co/pfnet/plamo-3-translate-0.8b#translation-options
export function prompt({ text, lang, source = '', context = '' }, { instruction = INSTRUCTION, glossary } = {}) {
  const note = [instruction, context].filter(part => part.trim()).join('\n');
  // 글에 나온 용어만 보내 짧은 글의 입력이 용어집 크기만큼 길어지지 않게 한다.
  const lower = text.toLowerCase();
  const used = terms(glossary).filter(([term]) => lower.includes(term.toLowerCase()));
  return '<|plamo:tag|>dataset<|plamo:msg|>translation' +
    (note ? '<|plamo:tag|>context<|plamo:msg|>' + clean(note) : '') +
    (used.length ? '<|plamo:tag|>glossary' +
      used.map(([from, to]) => `<|plamo:index|>${clean(from)}<|plamo:item|>${clean(to)}`).join('') : '') +
    '<|plamo:tag|>input' + (source ? `<|plamo:key|>lang<|plamo:val|>${source}` : '') + '<|plamo:msg|>' + clean(text) +
    '<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>' + lang + '<|plamo:msg|>';
}
