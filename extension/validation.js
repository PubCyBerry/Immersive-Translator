const powers = {
  thousand: 3, million: 6, billion: 9, trillion: 12, k: 3, K: 3, M: 6, B: 9,
  십: 1, 백: 2, 천: 3, 만: 4, 십만: 5, 백만: 6, 천만: 7, 억: 8, 십억: 9, 백억: 10, 천억: 11, 조: 12,
};

// 글에 나온 수를 크기와 단위로 읽는다. 부호는 읽지 않는다: '5-10'의 범위 표시와 구분되지 않고 '영하 20도'처럼 말로 옮겨지기도 한다.
function numbers(text) {
  const normalized = text.normalize('NFKC').replace(/(?<=\d),(?=\d{3}(?!\d))/g, '');
  const pattern = /(\d+(?:\.\d+)?)(?:\s*(thousand|million|billion|trillion)\b|([kmb])(?![a-z])|\s*([십백천]?[만억]|[십백천조])(?!큼|차|작))?\s*((?:GB|MB|KB|ms|kg|percent)\b|%|퍼센트)?/gi;
  const found = [];
  let previous;
  for (const match of normalized.matchAll(pattern)) {
    const [, number, en, suffix, ko, unit = ''] = match;
    // '1.2M'과 '15K'는 배수로 읽고 '5m'처럼 다른 뜻일 수 있는 소문자는 읽지 않는다.
    const scale = en?.toLowerCase() ?? (suffix in powers ? suffix : ko);
    const power = powers[scale] ?? 0;
    // '1만 2천'처럼 큰 단위 뒤에 바로 이어지는 작은 단위만 합친다.
    if (ko && !unit && /^\d{1,16}$/.test(number)) {
      let amount = BigInt(number) * 10n ** BigInt(power);
      if (previous?.end === match.index && previous.power > power) {
        found.pop();
        amount += previous.amount;
      }
      previous = { amount, power, end: match.index + match[0].length };
      found.push({ value: decimal(String(amount), 0), unit: '' });
    } else {
      previous = undefined;
      found.push({
        value: decimal(number, power),
        unit: /^(percent|퍼센트)$/i.test(unit) ? '%' : unit.toLowerCase(),
        // 열 이하의 개수와 순서는 '두 번째', '세 곳'처럼 글자로 옮겨지는 일이 많다.
        small: !scale && !unit && /^\d+$/.test(number) && Number(number) <= 10,
      });
    }
  }
  return found;
}

// 부동소수점 반올림 없이 유효 숫자와 자릿수를 비교한다.
function decimal(number, power) {
  const [whole, fraction = ''] = number.split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  const significant = digits.replace(/0+$/, '');
  const scale = power + digits.length - significant.length - fraction.length;
  return significant ? significant + 'e' + scale : '0';
}

// 원문의 수가 번역문에 같은 크기로 남았는지 본다. 번역문에만 있는 수는 'March'가 '3월'이 되듯
// 글자가 숫자로 바뀐 것일 수 있어 따지지 않고, 단위는 양쪽에 다르게 적힌 경우만 다르다고 본다.
function numbersKept(source, result) {
  const pool = numbers(result);
  return numbers(source).every(({ value, unit, small }) => {
    if (small) return true;
    const i = pool.findIndex(n => n.value === value && (!unit || !n.unit || n.unit === unit));
    return i >= 0 && pool.splice(i, 1);
  });
}

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
function reversedInstruction(source, result) {
  const split = text => Array.from(sentences.segment(text), part => part.segment.trim());
  const input = split(source);
  const output = split(result);
  if (input.length !== output.length) return false;
  return input.some((sentence, i) => {
    // 문장 경계가 일치하는 직접 금지 지시와 한국어 명령형만 대조한다.
    if (!/^(?:please\s+)?(?:do not|don['’]t|never|you (?:must|should) not)\s+(?!forget\b|hesitate\b|fail\b|mind\b|only\b)/i.test(sentence)) return false;
    if (/[,;:?]|\b(?:if|unless|until|except|but|instead|without)\b/i.test(sentence)) return false;
    const translated = output[i];
    return /(?:세요|십시오|하라|해라)[.!。！]*$/.test(translated) &&
      !/않|금지|말[아고]|마세|마십|마라|없|못|아니|아닌|불가|삼가|피하|안\s|그대로|유지|대신|제외/.test(translated);
  });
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
  const plain = s => s.replace(code, '').replace(links, '');
  if (!numbersKept(plain(source), plain(result))) warnings.push('숫자 또는 단위');
  if (tokens(source, /https?:\/\/[^\s)]+/g) !== tokens(result, /https?:\/\/[^\s)]+/g)) warnings.push('주소');
  if (lang === 'ko' && reversedInstruction(plain(source), plain(result))) warnings.push('부정 표현');
  if (source.length > 80 && (result.length < source.length / 8 || result.length > source.length * 5)) warnings.push('길이');
  return warnings.join(', ');
}
