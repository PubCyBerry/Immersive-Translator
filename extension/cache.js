// 최근 번역 결과를 메모리에만 보관하고, 글자 수의 합이 한도를 넘으면 오래 쓰지 않은 결과부터 버린다.
export function createCache(limit = 2_000_000) {
  const entries = new Map();
  let size = 0;
  const weigh = (key, value) => key.length + value.text.length;
  function remove(key) {
    const value = entries.get(key);
    if (value && entries.delete(key)) size -= weigh(key, value);
    return value;
  }
  function set(key, value) {
    remove(key);
    if (weigh(key, value) > limit) return;
    entries.set(key, value);
    size += weigh(key, value);
    while (size > limit) remove(entries.keys().next().value);
  }
  function get(key) {
    const value = remove(key);
    if (value) set(key, value);
    return value;
  }
  function clear() {
    entries.clear();
    size = 0;
  }
  return { get, set, clear };
}
