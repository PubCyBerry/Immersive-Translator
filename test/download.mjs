import assert from 'node:assert/strict';
import { download } from '../extension/download.js';

const source = Uint8Array.from({ length: 4 * 1024 * 1024 + 13 }, (_, i) => i % 251);
for (const mode of ['parallel', 'ignored', 'invalid', 'truncated', 'failure']) {
  const output = new Uint8Array(source.length);
  const progress = [];
  let closed = false, aborted = false, calls = 0;
  const handle = {
    async createWritable() {
      return {
        async write({ position, data }) { output.set(data, position); },
        async close() { closed = true; },
        async abort() { aborted = true; },
      };
    },
  };
  globalThis.fetch = async (_, options) => {
    calls++;
    if (mode === 'ignored' || !options) {
      return new Response(mode === 'failure' ? source.slice(1) : source);
    }
    const [start, end] = options.headers.Range.slice(6).split('-').map(Number);
    const invalid = mode === 'invalid' && start > 0;
    const short = mode === 'truncated' || mode === 'failure';
    await new Promise(resolve => setTimeout(resolve, start ? 1 : 5));
    return new Response(source.slice(start, short ? end : end + 1), {
      status: 206,
      headers: { 'Content-Range': `bytes ${invalid ? 0 : start}-${end}/${source.length}` },
    });
  };
  const result = download('model', source.length, handle, pct => progress.push(pct));
  if (mode === 'failure') {
    await assert.rejects(result, /부족/);
    assert.ok(aborted && !closed);
  } else {
    await result;
    assert.ok(closed && !aborted);
    assert.deepEqual(output, source);
    assert.equal(progress.at(-1), 100);
    assert.equal(calls, mode === 'ignored' ? 1 : mode === 'parallel' ? 4 : 5);
  }
}
