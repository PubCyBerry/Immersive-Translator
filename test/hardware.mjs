import assert from 'node:assert/strict';
import { hardware, concurrency } from '../extension/hardware.js';

assert.equal(hardware(null, 8).slots, 1);
assert.equal(hardware({ info: { isFallbackAdapter: true } }, 12).slots, 1);
assert.equal(hardware({ limits: { maxBufferSize: 2 ** 28 } }, 8).slots, 6);
assert.equal(hardware({ limits: { maxBufferSize: 2 ** 31 } }, 16).slots, 24);
assert.equal(concurrency(24, 18), 3);
assert.equal(concurrency(6, 125), 6);
assert.equal(concurrency(24, 125), 24);
