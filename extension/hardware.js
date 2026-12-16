// CPU로 실행할 때 쓸 스레드 수. 논리 코어의 절반만 쓰면 하이퍼스레딩이 없는 PC에서 코어가 놀고,
// 모두 쓰면 브라우저와 다투어 오히려 느려진다.
export function threads(cores) {
  return Math.max(1, Math.floor(cores / 2), Math.min(6, Math.floor(cores * 0.75)));
}

// 문맥 크기, 동시에 처리할 요청 수, GPU 사용 여부를 장치에 맞춰 고른다. device가 'cpu'면 GPU가 있어도 쓰지 않는다.
export function hardware(adapter, cores, device) {
  if (device === 'cpu' || !adapter || adapter.info?.isFallbackAdapter || adapter.isFallbackAdapter) {
    // CPU에서도 두 문단을 묶어 처리하면 하나씩 처리할 때보다 전체 시간이 줄어든다.
    return { context: 8192, slots: 2, gpu: false, threads: threads(cores) };
  }
  const small = adapter.limits.maxBufferSize < 2 ** 30 || cores <= 4;
  return small ? { context: 8192, slots: 6, gpu: true } : { context: 16384, slots: 24, gpu: true };
}

// 실제 생성 속도가 떨어질 때는 다음 요청부터 병렬도를 줄인다.
export function concurrency(slots, tokensPerSecond) {
  if (slots === 1) return 1;
  return Math.min(slots, tokensPerSecond < 22 ? 3 : tokensPerSecond < 50 ? 6 : tokensPerSecond < 85 ? 12 : 24);
}
