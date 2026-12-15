import assert from 'node:assert/strict';
import { hardware, concurrency, take, chunks, validate } from '../extension/engine.js';

assert.equal(hardware(null, 8).slots, 1);
assert.equal(hardware({ info: { isFallbackAdapter: true } }, 12).slots, 1);
assert.equal(hardware({ limits: { maxBufferSize: 2 ** 28 } }, 8).slots, 6);
assert.equal(hardware({ limits: { maxBufferSize: 2 ** 31 } }, 16).slots, 24);
assert.equal(concurrency(24, 18), 3);
assert.equal(concurrency(6, 125), 6);
assert.equal(concurrency(24, 125), 24);

const long = { rank: 1, cost: 3000, time: 0 };
const short = { rank: 1, cost: 1000, time: 100 };
const prefetch = { rank: 2, cost: 1000, time: 10 };
const queue = [long, prefetch, short];
assert.equal(take(queue, 1200, 200), short);
assert.equal(take(queue, 1200, 1000), null);
assert.equal(take(queue, 4096, 1001), long);
assert.equal(take(queue, 4096, 1100), prefetch);
const paragraphs = chunks('a'.repeat(999) + '🌏' + 'b'.repeat(2200));
assert.ok(paragraphs.every(p => p.length <= 1000 && p.isWellFormed()));
assert.equal(paragraphs.join(''), 'a'.repeat(999) + '🌏' + 'b'.repeat(2200));

assert.equal(validate('Use 12 GB for [example](1).', '[예시](1)에 12GB를 사용하세요.', 'ko'), '');
assert.match(validate('Use 12 GB.', '12 MB를 사용하세요.', 'ko'), /단위/);
assert.match(validate('Do not edit `foo`.', '수정하세요.', 'ko'), /코드.*부정/);
assert.match(validate('[Label](1)', '레이블', 'ko'), /링크/);
assert.match(validate('https://a.org', 'https://b.org', 'ko'), /주소/);
assert.throws(() => validate('English', '', 'ko'));
console.log('Engine checks passed');
