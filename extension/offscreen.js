import { Wllama, WllamaError } from './vendor/wllama/wllama.js';

import { hardware, concurrency } from './hardware.js';
import { preferences, selectionTitle } from './languages.js';
import { prompt } from './prompt.js';
import { take, chunks } from './queue.js';
import { createCache } from './cache.js';

import { validate } from './validation.js';

import { download } from './download.js';

// 병렬 요청이 같은 모델 버전을 받도록 리비전과 파일 크기를 함께 고정한다.
const MODEL_SIZE = 573126848;
const MODEL_FILE = 'plamo-3-translate-0.8b-Q4_K_M.gguf';
const MODEL_URL = `https://huggingface.co/pfnet/plamo-3-translate-0.8b-GGUF/resolve/437115d67f543bcf630eac1cdc0735f8cdee4b2e/${MODEL_FILE}`;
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
// 지금 번역에 쓰는 엔진. 불러오는 중이거나 버린 뒤에는 비어 있다.
let current;
// 엔진을 불러올 때 적용한 실행 장치 설정
let device;
const pending = [];
let reserved = 0;
let idleTimer;
// 뒤로 가기나 새로고침으로 같은 글을 다시 번역할 때 모델을 거치지 않고 답한다.
const cache = createCache();

function touch() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (active) return touch();
    cache.clear();
    if (!model || localStorage.preload !== 'ready') close();
  }, IDLE_MS);
}

// 모델을 불러오는 도중에 연결된 탭에도 진행 상태를 알려 준다.
let loading = '';
function broadcast(msg) {
  touch();
  if (msg.type === 'status') loading = msg;
  for (const port of ports) port.postMessage(msg);
}

const keep = (...args) => {
  const match = /offloaded (\d+)\/\d+ layers to GPU/.exec(args.join(' '));
  if (match) gpuLayers = Number(match[1]);
  console.debug(...args);
};
const logger = { debug: keep, log: keep, warn: keep, error: console.error };

// 내려받은 모델은 OPFS에 둔다. createWritable은 close할 때만 반영되므로 파일 크기가 일치할 때만 재사용한다.
async function modelFile(cachedOnly = false) {
  const dir = await navigator.storage.getDirectory();
  const handle = await dir.getFileHandle(MODEL_FILE, { create: !cachedOnly });
  const cached = await handle.getFile();
  if (cached.size === MODEL_SIZE) return cached;
  if (cachedOnly) return;
  await download(MODEL_URL, MODEL_SIZE, handle, pct => {
    broadcast({ type: 'status', download: 'progress', text: `모델 다운로드 중 ${pct}% (최초 1회, 약 570MB)` });
  });
  broadcast({ type: 'status', download: 'complete', text: '모델 다운로드 완료' });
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
    broadcast({ type: 'status', state: 'loading', text: '모델 로드 중…' });
    const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
    const cores = navigator.hardwareConcurrency;
    const cpu = hardware(null, cores);
    const profile = hardware(adapter, cores, (device = localStorage.device));
    let wllama;
    for (const config of profile.gpu ? [profile, cpu] : [cpu]) {
      wllama = runtime();
      CONTEXT = config.context;
      parallel = PARALLEL = config.slots;
      rate = 0;
      gpuLayers = 0;
      try {
        await wllama.loadModel([file], {
          n_ctx: CONTEXT, n_parallel: PARALLEL, cont_batching: true, n_threads: config.threads,
          n_gpu_layers: config.gpu ? 99999 : 0, swa_full: true, ctx_shift: false,
        });
        break;
      } catch (e) {
        await wllama.exit().catch(console.warn);
        if (!config.gpu) throw e;
        console.warn('GPU 초기화 실패, CPU로 재시도', e);
      }
    }
    if (!gpuLayers) parallel = PARALLEL = Math.min(PARALLEL, cpu.slots);
    // 이전 엔진의 크기로 계산해 둔 대기 요청이 새 엔진에 들어가지 못하는 일이 없게 한다.
    for (const part of pending) part.cost = Math.min(part.cost, CONTEXT);
    // llama.cpp는 GPU를 못 잡으면 조용히 CPU로 실행하므로 로드 로그로 확인한다.
    wllama.backend = gpuLayers > 0 ? 'WebGPU' : 'CPU';
    // 엔진을 버리면 실행 중이던 요청은 답을 받지 못하므로, 버렸다는 사실을 이 promise로 알려 기다림을 끝낸다.
    wllama.gone = new Promise((_, reject) => (wllama.drop = reject));
    wllama.gone.catch(() => {});
    // 첫 번역에 필요한 GPU 연산도 사용자가 요청하기 전에 준비한다.
    if (cachedFile && !ports.size && gpuLayers) {
      try {
        await translate(wllama, { text: 'Please open the project dashboard.', lang: 'ko' });
      } catch (e) {
        await wllama.exit().catch(console.warn);
        throw e;
      }
    }
    current = wllama;
    broadcast({ type: 'status', state: 'ready' });
    setTimeout(drain);
    return wllama;
  })().catch((e) => {
    model = undefined;
    // 엔진을 기다리던 요청은 같은 이유로 모두 실패하므로 탭마다 한 번만 알리고 비운다.
    for (const part of [...pending]) part.fail(e);
    throw e;
  }).finally(() => (loading = ''));
  return model;
}

// GPU 장치를 잃었거나 worker가 종료된 엔진은 다시 쓸 수 없으므로 버린다. 그 엔진에서 실행 중이던 요청은 답을 받지
// 못하므로 drop으로 기다림을 끝낸다. 기다리는 요청이 있으면 drain이 새 엔진을 불러온다.
function discard(wllama, error) {
  if (wllama.discarded) return;
  wllama.discarded = true;
  console.warn('번역 엔진을 다시 불러옵니다.', error);
  current = model = undefined;
  wllama.drop(error);
  wllama.exit().catch(console.warn);
  drain();
  preload();
}
// 최초 다운로드는 사용자가 번역을 요청한 경우에만 시작한다.
async function preload() {
  touch();
  if (localStorage.preload !== 'ready' || model) return;
  try {
    const file = await modelFile(true);
    if (file) await loadModel(file);
  } catch (e) {
    if (e.name !== 'NotFoundError') console.warn('모델 사전 로드 실패', e);
  }
}

preload();

// 실행 장치 설정을 바꾸면 쓰던 엔진을 버려 새 설정으로 다시 불러오게 한다.
async function restart() {
  const wllama = await model?.catch(() => {});
  if (wllama && (device === 'cpu') !== (localStorage.device === 'cpu')) discard(wllama, '실행 장치 설정 변경');
}

window.addEventListener('storage', event => {
  if (event.key === 'device' || event.key === null) {
    cache.clear();
    restart();
  }
  if (event.key === 'preload' || event.key === null) preload();
});

function drain(reuse) {
  // 엔진을 불러오는 동안에는 새 엔진이 한 번에 처리할 수 있는 양을 모르므로 시작하지 않는다.
  if (!current) {
    if (pending.length) loadModel().catch(() => {});
    return;
  }
  while (active < parallel && pending.length) {
    const next = take(pending, CONTEXT - reserved, performance.now(), reuse);
    reuse = undefined;
    if (!next) break;
    const { cost } = next;
    reserved += cost;
    active++;
    next.run().finally(() => {
      active--;
      reserved -= cost;
      drain(next);
    });
  }
}

const maxTokens = length => Math.min(2048, 64 + length * 6);
class LengthError extends Error {}

async function translate(wllama, job, abortSignal) {
  const { text } = job;
  abortSignal?.throwIfAborted();
  const start = performance.now();
  const res = await Promise.race([wllama.gone, wllama.createCompletion({
    prompt: prompt(job, localStorage),
    cache_prompt: true, max_tokens: maxTokens(text.length), abortSignal, temperature: 0, stop: STOP,
  })]);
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

// 대상 언어를 직접 고르지 않았으면 브라우저의 선호 언어를 따르므로, 우클릭 메뉴의 언어 이름도 함께 바꾼다.
function retitle() {
  chrome.runtime.sendMessage({ type: 'plamo-title', title: selectionTitle(preferences().lang) }).catch(() => {});
}
window.addEventListener('languagechange', retitle);
retitle();

// 몇 초만 쉬어도 GPU는 절전 상태로 내려가 첫 연산이 느려진다. 팝업에서 사용자가 움직이는 동안 토큰 하나짜리
// 연산을 이어서 번역을 누르는 순간에 바로 응답하게 한다. 연산 사이에 간격을 두면 효과가 없다.
let warmUntil = 0;
let warming = false;
async function warm() {
  warmUntil = performance.now() + 1500;
  const wllama = current;
  if (warming || !wllama) return;
  warming = true;
  try {
    while (current === wllama && gpuLayers && !active && !pending.length && performance.now() < warmUntil) {
      await Promise.race([wllama.gone, wllama.createCompletion({ prompt: '<|plamo:tag|>', max_tokens: 1, temperature: 0 })]);
    }
  } catch (e) {
    // 엔진이 멈춘 것을 여기서 먼저 알았으면 번역을 누르기 전에 다시 불러온다.
    if (!(e instanceof WllamaError)) {
      discard(wllama, e);
      loadModel().catch(() => {});
    }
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
  let greeted = false;
  let failed = false;
  let first = true;
  const forget = () => {
    for (let i = pending.length - 1; i >= 0; i--) {
      if (pending[i].signal === signal) pending.splice(i, 1);
    }
    requests.clear();
  };
  const fail = e => {
    forget();
    if (failed || signal.aborted) return;
    failed = true;
    port.postMessage({ type: 'fatal', error: String(e?.message ?? e) });
  };
  port.onDisconnect.addListener(() => {
    controller.abort();
    forget();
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
    // 입력 전체가 같을 때만 재사용한다. 다른 사이트가 번역 시간으로 읽은 글을 추측하지 못하도록 사이트별로 구분한다.
    const saved = port.sender?.origin + '\n' + prompt({ text, lang, source, context }, localStorage);
    const hit = cache.get(saved);
    if (hit) {
      touch();
      return port.postMessage({ id, ...hit });
    }
    if (!greeted && loading) port.postMessage(loading);
    greeted = true;
    if (failed || !(await loadModel().catch(fail)) || signal.aborted) return;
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
    const results = [];
    for (const [index, piece] of pieces.entries()) {
      // 제어 토큰은 하나씩, 나머지는 바이트 수로 세어 입력 길이의 상한을 구한다.
      const input = prompt({ text: piece, lang, source, context }, localStorage).replace(/<\|plamo:\w+\|>/g, ' ');
      const estimate = encoder.encode(input).length + maxTokens(piece.length);
      const solo = first && pieces.length === 1 && estimate <= 1024 && rank <= 1;
      const cost = solo ? CONTEXT : Math.min(CONTEXT, Math.max(Math.floor(CONTEXT / PARALLEL), estimate));
      first = false;
      const part = { context, cost, rank, time: performance.now(), signal, fail, run: () => run(index, piece, part) };
      request.parts.push(part);
      pending.push(part);
    }
    drain();

    async function run(index, piece, part) {
      if (requests.get(key) !== request) return;
      const wllama = current;
      try {
        results[index] = await translate(wllama, { lang, source, context, text: piece }, signal);
        if (signal.aborted || requests.get(key) !== request || --remaining > 0) return;
        const result = results.join(' ');
        const warning = validate(text, result, lang);
        requests.delete(key);
        const answer = { text: result, warning, backend: wllama.backend };
        cache.set(saved, answer);
        for (const id of request.ids) port.postMessage({ id, ...answer });
      } catch (e) {
        if (signal.aborted || requests.get(key) !== request) return;
        // 엔진이 멈춰서 실패한 요청은 새 엔진에서 한 번만 다시 시도한다. 모델이 요청을 거절한 경우는 다시 해도 같다.
        if (!part.retried && !(e instanceof WllamaError) && !(e instanceof LengthError)) {
          part.retried = true;
          pending.push(part);
          return discard(wllama, e);
        }
        requests.delete(key);
        for (const id of request.ids) port.postMessage({ id, error: String(e?.message ?? e) });      } finally {
        touch();
      }
    }
  });
});
