import assert from 'node:assert/strict';
import { take, chunks } from '../extension/queue.js';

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

const previous = { ...short, context: 'A', signal: {} };
const other = { ...previous, context: 'B' };
const matching = { ...previous };
const group = [other, matching, { ...matching }];
assert.equal(take(group, 2000, 150, previous), matching);
assert.equal(take(group, 2000, 160, previous), other);
const differentTab = { ...previous, signal: {} };
assert.equal(take([differentTab, matching], 2000, 170, previous), differentTab);
assert.equal(take([prefetch, matching], 2000, 180, previous), matching);
assert.equal(take([long, matching], 2000, 1500, previous), null);
