export function hardware(adapter, cores) {
  if (!adapter || adapter.info?.isFallbackAdapter || adapter.isFallbackAdapter) return { context: 8192, slots: 1 };
  const small = adapter.limits.maxBufferSize < 2 ** 30 || cores <= 4;
  return small ? { context: 8192, slots: 6 } : { context: 16384, slots: 24 };
}

// 실제 생성 속도가 떨어질 때는 다음 요청부터 병렬도를 줄인다.
export function concurrency(slots, tokensPerSecond) {
  if (slots === 1) return 1;
  return Math.min(slots, tokensPerSecond < 22 ? 3 : tokensPerSecond < 50 ? 6 : tokensPerSecond < 85 ? 12 : 24);
}

// 긴 요청도 1초 이상 기다렸다면 먼저 공간을 확보한다.
export function take(queue, available, now) {
  let best = -1;
  let score = Infinity;
  for (let i = 0; i < queue.length; i++) {
    const job = queue[i];
    const age = now - job.time;
    if (age >= 1000) {
      if (best < 0 || queue[best].rank > 0) best = job.cost <= available ? i : -1;
      break;
    }
    if (job.cost > available) continue;
    const priority = job.rank * 500 + job.cost / 40 - age;
    if (priority < score) {
      best = i;
      score = priority;
    }
  }
  return best < 0 ? null : queue.splice(best, 1)[0];
}

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

export function chunks(text) {
  const parts = [''];
  const target = 130;
  if (text.length <= target) return [text];
  for (const { segment: sentence } of sentences.segment(text)) {
    if (parts.at(-1) && parts.at(-1).length + sentence.length > target) parts.push('');
    for (const character of sentence) {
      if (parts.at(-1).length + character.length > 1000) parts.push('');
      parts[parts.length - 1] += character;
    }
  }
  return parts;
}

export function validate(source, result, lang) {
  if (!result) throw new Error('번역문이 비어 있습니다.');
  const warnings = [];
  if (/(.{8,100}?)\1{4}/u.test(result) && !/(.{8,100}?)\1{4}/u.test(source)) warnings.push('반복');
  const tokens = (s, pattern) => (s.match(pattern) ?? []).sort().join('|');
  const links = /\]\(\d+\)/g;
  const code = /`[^`]+`/g;
  if (tokens(source, links) !== tokens(result, links)) warnings.push('링크');
  if (tokens(source, code) !== tokens(result, code)) warnings.push('코드');
  const plain = s => s.replace(code, '').replace(links, '').replace(/(?<=\d),(?=\d{3}\b)/g, '');
  const values = s => tokens(plain(s).replace(/(\d)\s+(?=GB|MB|KB|ms|kg|%)/g, '$1'), /[+-]?\d+(?:\.\d+)?(?:GB|MB|KB|ms|kg|%)?/g);
  if (values(source) !== values(result)) warnings.push('숫자 또는 단위');
  if (tokens(source, /https?:\/\/[^\s)]+/g) !== tokens(result, /https?:\/\/[^\s)]+/g)) warnings.push('주소');
  if (lang === 'ko' && /\b(?:not|never|cannot|mustn't|don't)\b/i.test(plain(source)) &&
      !/않|안\s|금지|말[아고]|마세|마십|없|못|아니|불가|금합니다/.test(result)) warnings.push('부정 표현');
  if (source.length > 80 && (result.length < source.length / 8 || result.length > source.length * 5)) warnings.push('길이');
  return warnings.join(', ');
}
