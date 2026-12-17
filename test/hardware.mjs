import assert from 'node:assert/strict';
import { hardware, concurrency, threads } from '../extension/hardware.js';

const strong = { limits: { maxBufferSize: 2 ** 31 } };
assert.deepEqual(hardware(null, 8), { context: 8192, slots: 3, gpu: false, threads: 6 });
assert.equal(hardware({ info: { isFallbackAdapter: true } }, 12).gpu, false);
assert.deepEqual(hardware({ limits: { maxBufferSize: 2 ** 28 } }, 8), { context: 8192, slots: 6, gpu: true });
assert.deepEqual(hardware(strong, 16), { context: 16384, slots: 24, gpu: true });
assert.equal(hardware(strong, 16, 'auto').gpu, true);
assert.deepEqual(hardware(strong, 16, 'cpu'), { context: 8192, slots: 3, gpu: false, threads: 8 });
assert.deepEqual([1, 2, 4, 6, 8, 12, 16, 24].map(threads), [1, 1, 3, 4, 6, 6, 8, 12]);
assert.equal(concurrency(24, 18), 3);
assert.equal(concurrency(6, 125), 6);
assert.equal(concurrency(24, 125), 24);
assert.equal(concurrency(2, 5), 2);
assert.equal(hardware(null, 1).slots, 2);
