import assert from 'node:assert/strict';
import { createCache } from '../extension/cache.js';

const cache = createCache(12);
cache.set('a', { text: '12345' });
cache.set('b', { text: '12345' });
assert.equal(cache.get('a').text, '12345');
// 한도를 넘으면 가장 오래 쓰지 않은 b부터 버린다.
cache.set('c', { text: '12345' });
assert.equal(cache.get('b'), undefined);
assert.ok(cache.get('a') && cache.get('c'));
// 같은 키를 다시 저장해도 크기를 두 번 세지 않는다.
cache.set('a', { text: '54321' });
assert.equal(cache.get('a').text, '54321');
assert.ok(cache.get('c'));
cache.set('long', { text: 'x'.repeat(20) });
assert.equal(cache.get('long'), undefined);
assert.ok(cache.get('a') && cache.get('c'));
cache.clear();
assert.equal(cache.get('a'), undefined);
cache.set('d', { text: '1234567890' });
assert.ok(cache.get('d'));
