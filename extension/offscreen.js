import { Wllama } from './vendor/wllama/wllama.js';

const MODEL_FILE = 'plamo-3-translate-0.8b-Q4_K_M.gguf';
const MODEL_URL = `https://huggingface.co/pfnet/plamo-3-translate-0.8b-GGUF/resolve/main/${MODEL_FILE}`;
const IDLE_MS = 10 * 60 * 1000;
const CONTEXT = 16384;
const PARALLEL = 24;
const encoder = new TextEncoder();
const STOP = ['<|plamo:tag|>', '<|plamo:bos|>'];
const LANG = /^[a-z]{2,3}(-[a-z]{4})?$/;
const asset = (name) => chrome.runtime.getURL(`vendor/wllama/${name}`);

const ports = new Set();
const cache = new Map();
let gpuLayers = 0;
let model;
const pending = [];
let reserved = 0;
let idleTimer;

// 대기 모드에서도 방문한 페이지의 문장은 오래 보관하지 않는다.
function touch() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    cache.clear();
    if (!model || localStorage.preload === 'idle') close();
  }, IDLE_MS);
}

function broadcast(msg) {
  touch();
  for (const port of ports) port.postMessage(msg);
}

const keep = (...args) => {
  const match = /offloaded (\d+)\/\d+ layers to GPU/.exec(args.join(' '));
  if (match) gpuLayers = Number(match[1]);
  console.debug(...args);
};
const logger = { debug: keep, log: keep, warn: keep, error: console.error };

// 내려받은 모델은 OPFS에 둔다. createWritable은 close할 때만 반영되므로 크기가 0보다 크면 다운로드가 끝난 파일이다.
async function modelFile(cachedOnly = false) {
  const dir = await navigator.storage.getDirectory();
  const handle = await dir.getFileHandle(MODEL_FILE, { create: !cachedOnly });
  const cached = await handle.getFile();
  if (cached.size) return cached;
  if (cachedOnly) return;
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`모델 다운로드 실패 (HTTP ${res.status})`);
  const total = Number(res.headers.get('content-length'));
  let loaded = 0;
  let shown = -1;
  const progress = new TransformStream({
    transform(chunk, controller) {
      loaded += chunk.byteLength;
      const pct = total ? Math.floor((loaded / total) * 100) : 0;
      if (pct !== shown) broadcast({ type: 'status', text: `모델 다운로드 중 ${(shown = pct)}% (최초 1회, 약 570MB)` });
      controller.enqueue(chunk);
    },
  });
  await res.body.pipeThrough(progress).pipeTo(await handle.createWritable());
  return handle.getFile();
}

function loadModel(cachedFile) {
  model ??= (async () => {
    const wllama = new Wllama(
      {
        default: asset('wllama.wasm'),
        'wllama.worker.js': asset('wllama-worker.js'),
        'wllama.module.js': asset('wllama-module.js'),
        'wllama.pthread.js': asset('wllama-pthread.js'),
      },
      { logger },
    );
    const file = cachedFile ?? await modelFile();
    broadcast({ type: 'status', text: '모델 로드 중…' });
    gpuLayers = 0;
    await wllama.loadModel([file], {
      n_ctx: CONTEXT,
      n_parallel: PARALLEL,
      cont_batching: true,
      n_gpu_layers: navigator.gpu ? 99999 : 0,
      swa_full: true,
      ctx_shift: false,
    });
    // llama.cpp는 GPU를 못 잡으면 조용히 CPU로 실행하므로 로드 로그로 확인한다.
    wllama.backend = gpuLayers > 0 ? 'WebGPU' : 'CPU';
    // 첫 번역에 필요한 GPU 연산도 사용자가 요청하기 전에 준비한다.
    if (cachedFile && !ports.size && gpuLayers) {
      await translate(wllama, { text: 'Please open the project dashboard.', lang: 'ko' });
    }
    return wllama;
  })().catch((e) => {
    model = undefined;
    throw e;
  });
  return model;
}

// 최초 다운로드는 사용자가 번역을 요청한 경우에만 시작한다.
async function preload() {
  touch();
  if (localStorage.preload === 'idle' || model) return;
  try {
    const file = await modelFile(true);
    if (file) await loadModel(file);
  } catch (e) {
    if (e.name !== 'NotFoundError') console.warn('모델 사전 로드 실패', e);
  }
}

preload();
window.addEventListener('storage', event => {
  if (event.key === 'preload' || event.key === null) preload();
});

// 페이지 텍스트가 PFML3 제어 토큰을 주입하지 못하게 한다.
const clean = (s) => s.replaceAll('<|plamo:', '<|plamo :');

// shortcut: 문장 하나가 max보다 길면 그대로 보내므로 컨텍스트를 넘겨 실패할 수 있다, 그런 페이지가 나오면 글자 수로 자른다.
function chunks(text, max = 1000) {
  const out = [''];
  for (const sentence of text.split(/(?<=[.!?。！？\n])/)) {
    if (out.at(-1) && out.at(-1).length + sentence.length > max) out.push('');
    out[out.length - 1] += sentence;
  }
  return out;
}

// 모든 탭이 하나의 KV 캐시를 공유한다. 긴 문단은 입력과 최대 출력만큼 공간을 남긴다.
function drain() {
  while (pending.length) {
    const next = pending[0];
    if (!next.signal.aborted && reserved + next.cost > CONTEXT) break;
    pending.shift();
    if (next.signal.aborted) continue;
    reserved += next.cost;
    next.run().finally(() => {
      reserved -= next.cost;
      drain();
    });
  }
}

const maxTokens = length => Math.min(2048, 64 + length * 6);

async function translate(wllama, { text, lang, source = '' }, abortSignal) {
  const inputLang = source ? `<|plamo:key|>lang<|plamo:val|>${source}` : '';
  const head = '<|plamo:tag|>dataset<|plamo:msg|>translation' +
    '<|plamo:tag|>context<|plamo:msg|>고유명사는 번역하거나 음역하지 말고 원문 표기를 그대로 유지하세요.';
  const parts = [];
  for (const chunk of chunks(text)) {
    const res = await wllama.createCompletion({
      prompt: `${head}<|plamo:tag|>input${inputLang}<|plamo:msg|>${clean(chunk)}<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>${lang}<|plamo:msg|>`,
      max_tokens: maxTokens(chunk.length),
      abortSignal,
      temperature: 0,
      stop: STOP,
    });
    parts.push(res.choices[0].text.trim());
  }
  return parts.join(' ');
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'plamo-translate') return;
  ports.add(port);
  touch();
  const controller = new AbortController();
  const { signal } = controller;
  const requests = new Map();
  let ready;
  let first = true;
  port.onDisconnect.addListener(() => {
    controller.abort();
    ports.delete(port);
    drain();
  });
  port.onMessage.addListener(async (job) => {
    const { id, text, lang, source = '' } = job;
    if (typeof text !== 'string' || !LANG.test(lang) || (source !== '' && !LANG.test(source))) {
      return port.postMessage({ id, error: '잘못된 번역 요청' });
    }
    ready ??= loadModel().catch(e => {
      if (!signal.aborted) port.postMessage({ type: 'fatal', error: String(e?.message ?? e) });
    });
    const wllama = await ready;
    if (!wllama || signal.aborted) return;
    const key = `${source}\n${lang}\n${text}`;
    if (cache.has(key)) return port.postMessage({ id, text: cache.get(key), backend: wllama.backend });
    if (requests.has(key)) {
      requests.get(key).push(id);
      return;
    }
    const ids = [id];
    requests.set(key, ids);
    // 첫 제목은 바로 표시하고 긴 첫 문단은 뒤의 짧은 문단과 함께 처리한다.
    // 입력은 UTF-8 바이트 수로 상한을 잡고 출력은 기존 생성 한도를 보장한다.
    const estimate = 128 + encoder.encode(clean(text)).length + maxTokens(text.length);
    const solo = !gpuLayers || (first && estimate <= 1024);
    const cost = solo ? CONTEXT : Math.min(CONTEXT, Math.max(Math.floor(CONTEXT / PARALLEL), estimate));
    first = false;
    pending.push({ cost, signal, run });
    drain();

    async function run() {
      try {
        const result = await translate(wllama, job, signal);
        if (signal.aborted) return;
        if (cache.size >= 5000) cache.clear();
        cache.set(key, result);
        for (const id of ids) port.postMessage({ id, text: result, backend: wllama.backend });
      } catch (e) {
        if (signal.aborted) return;
        for (const id of ids) port.postMessage({ id, error: String(e?.message ?? e) });
      } finally {
        requests.delete(key);
        touch();
      }
    }
  });
});
