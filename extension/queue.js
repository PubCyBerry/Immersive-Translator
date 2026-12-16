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
