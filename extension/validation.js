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
