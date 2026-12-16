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
