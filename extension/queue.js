// 긴 요청도 1초 이상 기다렸다면 먼저 공간을 확보한다. 화면에서 먼 요청(rank 4)은 오래 기다려도 화면의 요청보다 앞서지 않는다.
export function take(queue, available, now, reuse) {
  let best = -1;
  let score = Infinity;
  for (let i = 0; i < queue.length; i++) {
    const job = queue[i];
    const age = Math.min(now - job.time, job.rank < 4 ? Infinity : 999);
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
  // 방금 비운 슬롯과 같은 문맥을 우선하되, 원래 순서의 요청을 두 번 미루지 않는다.
  const head = queue[best];
  if (head && reuse?.context && head.context !== reuse.context && !head.deferred &&
      head.rank === reuse.rank && head.signal === reuse.signal && head.cost <= available) {
    for (let i = best + 1; i < Math.min(queue.length, best + 5); i++) {
      const job = queue[i];
      if (job.signal !== head.signal || job.rank !== head.rank || job.deferred) break;
      if (job.context === reuse.context && job.cost <= available) {
        head.deferred = true;
        best = i;
        break;
      }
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
