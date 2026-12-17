import { HachiueEngine } from './hachiue/index.js';

// 한 엔진은 하나의 생성 상태만 갖는다. 호출자는 동시 슬롯을 1개로 제한한다.
export async function createEngine(file, cpu) {
  const engine = await HachiueEngine.create({
    url: file.name, useCache: false, maxSeqLen: 8192,
    backend: cpu ? 'wasm' : 'auto', kvCache: 'f16',
    fetchRange: async (_, start, end) =>
      new Uint8Array(await file.slice(start, end + 1).arrayBuffer()),
  });
  return {
    backend: engine.backend === 'webgpu' ? 'WebGPU' : 'CPU',
    async exit() { engine.dispose(); },
    async createCompletion({ prompt, max_tokens, abortSignal, stop = [] }) {
      const stopTokens = stop.map(s => engine.tokenizer.tokenToId(s)).filter(Number.isInteger);
      const { text, stats } = await engine.generate(prompt, {
        maxNewTokens: max_tokens, temperature: 0, repetitionPenalty: 1,
        signal: abortSignal, stopTokens,
      });
      const limited = stats.generatedTokens >= max_tokens;
      return {
        choices: [{ text, finish_reason: limited ? 'length' : 'stop' }],
        usage: { completion_tokens: stats.generatedTokens },
      };
    },
  };
}
