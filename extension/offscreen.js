import { Wllama, WllamaError } from './vendor/wllama/wllama.js';

import { hardware, concurrency } from './hardware.js';
import { preferences, selectionTitle } from './languages.js';
import { take, chunks } from './queue.js';

import { validate } from './validation.js';

const MODEL_FILE = 'plamo-3-translate-0.8b-Q4_K_M.gguf';
const MODEL_URL = `https://huggingface.co/pfnet/plamo-3-translate-0.8b-GGUF/resolve/main/${MODEL_FILE}`;
const IDLE_MS = 10 * 60 * 1000;
let CONTEXT, PARALLEL, rate;
const encoder = new TextEncoder();
const STOP = ['<|plamo:tag|>', '<|plamo:bos|>'];
const LANG = /^[a-z]{2,3}(-[a-z]{4})?$/;
const asset = (name) => chrome.runtime.getURL(`vendor/wllama/${name}`);

const ports = new Set();
let active = 0;
let parallel;
let gpuLayers = 0;
let model;
const pending = [];
let reserved = 0;
let idleTimer;
let gpuFailedAt = 0;
let cpuOnly = false;

function touch() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (active) return touch();
    if (!model || localStorage.preload === 'idle') close();
  }, IDLE_MS);
}

// 모델을 불러오는 도중에 연결된 탭에도 진행 상태를 알려 준다.
let loading = '';
function broadcast(msg) {
  touch();
  if (msg.type === 'status') loading = msg.text;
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
    const runtime = () => new Wllama(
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
    const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
    const profile = hardware(cpuOnly ? null : adapter, navigator.hardwareConcurrency);
    let wllama;
    for (const config of [profile, { context: 8192, slots: 1 }]) {
      wllama = runtime();
      CONTEXT = config.context;
      parallel = PARALLEL = config.slots;
      rate = 0;
      gpuLayers = 0;
      try {
        await wllama.loadModel([file], {
          n_ctx: CONTEXT, n_parallel: PARALLEL, cont_batching: true,
          n_gpu_layers: PARALLEL > 1 ? 99999 : 0, swa_full: true, ctx_shift: false,
        });
        break;
      } catch (e) {
        await wllama.exit().catch(console.warn);
        if (PARALLEL === 1) throw e;
        console.warn('GPU 초기화 실패, CPU로 재시도', e);
      }
    }
    if (!gpuLayers) parallel = PARALLEL = 1;
    // 이전 엔진의 크기로 계산해 둔 대기 요청이 새 엔진에 들어가지 못하는 일이 없게 한다.
    for (const part of pending) part.cost = Math.min(part.cost, CONTEXT);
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
  }).finally(() => (loading = ''));
  return model;
}

// GPU 장치를 잃었거나 worker가 종료된 엔진은 다시 쓸 수 없으므로 버린다. 다음 요청이 새 엔진을 불러온다.
// GPU에서 10분 안에 다시 실패하면 이 문서가 닫힐 때까지 CPU로 실행한다.
function discard(wllama, error) {
  wllama.discarded ??= (async () => {
    console.warn('번역 엔진을 다시 불러옵니다.', error);
    if (wllama.backend === 'WebGPU') {
      const now = performance.now();
      cpuOnly = gpuFailedAt > 0 && now - gpuFailedAt < 10 * 60_000;
      gpuFailedAt = now;
    }
    model = undefined;
    await Promise.race([wllama.exit().catch(console.warn), new Promise(resolve => setTimeout(resolve, 2000))]);
  })();
  return wllama.discarded;
}

// 엔진이 실패한 요청은 새 엔진에서 한 번만 다시 시도한다. 모델이 요청을 거절한 경우는 다시 해도 같다.
async function attempt(job, signal) {
  const wllama = await loadModel();
  try {
    return [await translate(wllama, job, signal), wllama.backend];
  } catch (e) {
    if (signal?.aborted || e instanceof WllamaError || e instanceof LengthError) throw e;
    await discard(wllama, e);
    const fresh = await loadModel();
    return [await translate(fresh, job, signal), fresh.backend];
  }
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

function drain() {
  while (active < parallel && pending.length) {
    const next = take(pending, CONTEXT - reserved, performance.now());
    if (!next) break;
    reserved += next.cost;
    active++;
    next.run().finally(() => {
      active--;
      reserved -= next.cost;
      drain();
    });
  }
}

const maxTokens = length => Math.min(2048, 64 + length * 6);
class LengthError extends Error {}

async function translate(wllama, { text, lang, source = '', context = '' }, abortSignal) {
  const inputLang = source ? `<|plamo:key|>lang<|plamo:val|>${source}` : '';
  const head = '<|plamo:tag|>dataset<|plamo:msg|>translation' +
    '<|plamo:tag|>context<|plamo:msg|>고유명사는 번역하거나 음역하지 말고 원문 표기를 그대로 유지하세요.' +
    (context ? '\n' + clean(context) : '');

  abortSignal?.throwIfAborted();
  const start = performance.now();
  const res = await wllama.createCompletion({
    prompt: `${head}<|plamo:tag|>input${inputLang}<|plamo:msg|>${clean(text)}<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>${lang}<|plamo:msg|>`,
    max_tokens: maxTokens(text.length), abortSignal, temperature: 0, stop: STOP,
  });
  const tokens = res.usage?.completion_tokens;
  if (tokens >= 8 && PARALLEL > 1) {
    const sample = 1000 * tokens * Math.max(1, active) / (performance.now() - start);
    rate = rate ? rate * 0.8 + sample * 0.2 : sample;
    parallel = concurrency(PARALLEL, rate);
  }
  if (res.choices[0].finish_reason === 'length') throw new LengthError('번역 길이 제한');
  return res.choices[0].text.trim();
}

// 서비스 워커는 팝업에 저장된 localStorage에 직접 접근할 수 없다.
chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
  if (msg?.type !== 'plamo-preferences') return;
  const prefs = preferences();
  respond({ ...prefs, title: selectionTitle(prefs.lang) });
});

// 몇 초만 쉬어도 GPU는 절전 상태로 내려가 첫 연산이 느려진다. 팝업에서 사용자가 움직이는 동안 토큰 하나짜리
// 연산을 이어서 번역을 누르는 순간에 바로 응답하게 한다. 연산 사이에 간격을 두면 효과가 없다.
let warmUntil = 0;
let warming = false;
async function warm() {
  warmUntil = performance.now() + 1500;
  if (warming || !model) return;
  warming = true;
  let wllama;
  try {
    wllama = await model;
    while (gpuLayers && !active && !pending.length && performance.now() < warmUntil) {
      await wllama.createCompletion({ prompt: '<|plamo:tag|>', max_tokens: 1, temperature: 0 });
    }
  } catch (e) {
    // 엔진이 멈춘 것을 여기서 먼저 알았으면 번역을 누르기 전에 다시 불러온다.
    if (wllama && !(e instanceof WllamaError)) discard(wllama, e).then(preload);
  } finally {
    warming = false;
  }
}

chrome.runtime.onMessage.addListener(msg => {
  if (msg?.type === 'plamo-warm') warm();
});

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'plamo-warm') return;
  port.onMessage.addListener(warm);
  port.onDisconnect.addListener(() => (warmUntil = 0));
});

chrome.runtime.onConnect.addListener(port => {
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
    for (let i = pending.length - 1; i >= 0; i--) {
      if (pending[i].signal === signal) pending.splice(i, 1);
    }
    requests.clear();
    ports.delete(port);
    drain();
  });
  port.onMessage.addListener(async job => {
    if (job.type === 'priority') {
      const ranks = new Map(job.ranks);
      for (const task of requests.values()) {
        for (const part of task.parts) part.rank = Math.min(...task.ids.map(id => ranks.get(id) ?? 3));
      }
      return;
    }
    const { id, text, lang, source = '', context = '' } = job;
    if (typeof text !== 'string' || typeof context !== 'string' || context.length > 256 ||
        !LANG.test(lang) || (source !== '' && !LANG.test(source))) {
      return port.postMessage({ id, error: '잘못된 번역 요청' });
    }
    if (!ready && loading) port.postMessage({ type: 'status', text: loading });
    ready ??= loadModel().catch(e => {
      if (!signal.aborted) port.postMessage({ type: 'fatal', error: String(e?.message ?? e) });
    });
    const wllama = await ready;
    if (!wllama || signal.aborted) return;
    const key = JSON.stringify([source, lang, text, context]);
    const rank = job.rank ?? 1;
    const same = requests.get(key);
    if (same) {
      same.ids.push(id);
      for (const part of same.parts) part.rank = Math.min(part.rank, rank);
      return;
    }
    const pieces = chunks(text);
    const request = { ids: [id], parts: [] };
    requests.set(key, request);
    let remaining = pieces.length;
    let used;
    const results = [];
    for (const [index, piece] of pieces.entries()) {
      const estimate = 128 + encoder.encode(clean(context + piece)).length + maxTokens(piece.length);
      const solo = first && pieces.length === 1 && estimate <= 1024 && rank <= 1;
      const cost = solo ? CONTEXT : Math.min(CONTEXT, Math.max(Math.floor(CONTEXT / PARALLEL), estimate));
      first = false;
      const part = { cost, rank, time: performance.now(), signal, run: () => run(index, piece) };
      request.parts.push(part);
      pending.push(part);
    }
    drain();

    async function run(index, piece) {
      if (requests.get(key) !== request) return;
      try {
        const [output, backend] = await attempt({ lang, source, context, text: piece }, signal);
        results[index] = output;
        used = backend;
        if (signal.aborted || requests.get(key) !== request || --remaining > 0) return;
        const result = results.join(' ');
        const warning = validate(text, result, lang);
        requests.delete(key);
        for (const id of request.ids) port.postMessage({ id, text: result, warning, backend: used });
      } catch (e) {
        if (signal.aborted || requests.get(key) !== request) return;
        requests.delete(key);
        for (const id of request.ids) port.postMessage({ id, error: String(e?.message ?? e) });
      } finally {
        touch();
      }
    }
  });
});
