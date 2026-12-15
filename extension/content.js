(() => {
  // 팝업이 누를 때마다 이 파일을 다시 주입한다.
  if (globalThis.__plamoTranslator) return;

  const SKIP =
    'script,style,noscript,template,textarea,select,button,nav,footer,body>header,pre,svg,math,kbd,samp,' +
    '[role="navigation"],[role="tablist"],[role="toolbar"],[role="menu"],[role="button"],[role="search"],[role="banner"],' +
    '[contenteditable]:not([contenteditable="false"]),[translate="no"],.notranslate,.sr-only,.visually-hidden,[aria-hidden="true"]';
  const HEADING = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
  const translations = new Map();
  let toast, hideTimer, stopPage, quickPort, lastOptions;
  let hoverEnabled = false;

  function show(text, autoHide) {
    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'notranslate';
      toast.setAttribute('role', 'status');
      toast.style.cssText =
        'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:8px 12px;border-radius:8px;background:#222;color:#fff;font:13px/1.4 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3)';
      document.documentElement.append(toast);
    }
    toast.textContent = `PLaMo: ${text}`;
    toast.style.display = 'block';
    clearTimeout(hideTimer);
    if (autoHide) hideTimer = setTimeout(() => (toast.style.display = 'none'), 4000);
  }

  const targetScripts = {
    ko: /^\p{Script=Hangul}+$/u, ja: /^[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]+$/u,
    ru: /^[а-яё]+$/iu, ar: /^\p{Script=Arabic}+$/u, th: /^\p{Script=Thai}+$/u,
  };

  function skipText(text, lang) {
    const plain = text.replace(/`[^`]*`/g, '').replace(/\[([^\]]+)\]\(\d+\)/g, '$1').trim();
    if (/^(?:https?:\/\/|www\.|[a-z]:[\\/]|\.{0,2}\/)\S+$/i.test(plain) ||
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(plain) ||
        /^(?:[\w-]+\.(?:js|json|ts|py|md|css|pdf|html)|\w+_\w+|v?\d+(\.\d+)+(?:-\w+)?)$/i.test(plain)) return true;
    const letters = plain.replace(/[^\p{L}]/gu, '');
    if (!letters) return true;
    if (lang === 'ja' && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(letters)) return false;
    return targetScripts[lang]?.test(letters);
  }

  // 링크와 강조 안의 글은 문단에 포함하고 중첩된 블록은 따로 번역한다.
  function collect(settings, lang) {
    let section = '';
    let previous = '';
    const jobs = [];
    const focused = settings.scope !== 'page';
    const skip = SKIP + (focused ? ',aside,[role="complementary"],#toc,.toc,.sidebar,.table-of-contents' : '') +
      (settings.tables === 'skip' ? ',table,[role="table"]' : '') +
      (settings.headings === 'skip' ? ',' + HEADING : '');
    function block(el) {
      let nodes = [];
      let anchor;
      function flush() {
        const links = [];
        const codes = [];
        let prose = false;
        let bold = false;
        const text = nodes.map(([node, value]) => {
          if (node.nodeName === 'BR') return ' ';
          const parent = node.parentElement;
          if (parent.matches('code')) {
            codes.push(value);
            return `\`${value}\``;
          }
          if (/\p{L}/u.test(value)) prose = true;
          if (parent.childNodes.length !== 1 || parent === el) return value;
          if (parent.matches('strong,b')) {
            bold = true;
            return `**${value}**`;
          }
          if (parent.matches('a[href]') && /^https?:$/.test(parent.protocol)) {
            return `[${value}](${links.push(parent.href)})`;
          }
          return value;
        }).join('').replace(/\s+/g, ' ').trim();
        if (prose) {
          const heading = el.closest(HEADING);
          if (heading) {
            section = text;
            previous = '';
          }
          if (!skipText(text, lang)) {
            const context = !heading && text.length <= 55
              ? [document.title.slice(0, 64), section.slice(0, 80), previous.slice(-96)].filter(Boolean).join('\n') : '';
            jobs.push({ el, anchor, nodes, text, links, codes, bold, context, heading });
          }
          if (el.matches('p,blockquote') && text.length > 55) previous = text;
        }
        nodes = [];
      }
      function visit(node, child) {
        if (node.nodeType === Node.TEXT_NODE || node.nodeName === 'BR') {
          nodes.push([node, node.nodeValue]);
          anchor = child;
          return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE || node.matches(skip)) return;
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility !== 'visible' || style.contentVisibility === 'hidden') return;
        if (node.matches('code') && style.display !== 'inline') return;
        if (style.display === 'inline' || style.display === 'contents') {
          for (const inner of node.childNodes) visit(inner, child);
        } else {
          flush();
          block(node);
        }
      }
      for (const child of el.childNodes) visit(child, child);
      flush();
    }
    const repo = document.querySelector('#repos-split-pane-content');
    let root = document.body;
    if (focused && repo) {
      root = repo.querySelector('article.markdown-body');
    } else if (focused) {
      root = document.querySelector('main,[role="main"]') ?? root;
      const articles = [...root.querySelectorAll('article,[role="article"]')].filter(
        el => !el.closest(skip) && el.checkVisibility() && el.querySelector('p,h1,h2,li'),
      );
      if (articles.length === 1) root = articles[0];
    }
    if (root && !root.closest(skip)) block(root);
    return jobs;
  }

  function restore() {
    stopPage?.();
    stopPage = undefined;
    closeQuick();
    hoverEnabled = false;
    for (const translation of translations.keys()) translation.remove();
    translations.clear();
  }

  function layout(el, heading, settings) {
    const style = getComputedStyle(el);
    if (heading && settings.headings === 'below') return 'paragraph';
    if (style.textOverflow === 'ellipsis' && style.whiteSpace === 'nowrap') return 'ellipsis';
    if (style.whiteSpace === 'nowrap' || style.display === 'inline-block' ||
        (style.display.includes('flex') && style.flexDirection.startsWith('row')) ||
        el.matches('a[href], a[href] > span')) return 'label';
    if (heading) return 'heading';
    return 'paragraph';
  }

  // 고정 높이 행이나 좁은 링크가 번역문을 수용하지 못하면 원문을 우선한다.
  function fits(span) {
    const rect = span.getBoundingClientRect();
    for (let box = span.parentElement; box && box !== document.body; box = box.parentElement) {
      if (!box.clientHeight) continue;
      const style = getComputedStyle(box);
      if (/auto|scroll/.test(style.overflowY)) break;
      const bounds = box.getBoundingClientRect();
      if (rect.top < bounds.top - 2 || rect.bottom > bounds.bottom + 2 ||
          rect.left < bounds.left - 2 || rect.right > bounds.right + 2) return false;
      if (bounds.height > rect.height * 4) break;
      if (/flex|grid/.test(style.display) && style.overflowX === 'visible' && box.scrollWidth > box.clientWidth + 2) {
        // 음수 여백으로 행 밖에 걸쳐 둔 아이콘은 원래 위치를 허용한다.
        for (const child of box.children) {
          const item = getComputedStyle(child);
          if (item.position === 'absolute' || item.position === 'fixed' || !child.getClientRects().length) continue;
          const edge = child.getBoundingClientRect();
          if (edge.right + Math.min(0, parseFloat(item.marginRight)) > bounds.right + 2 ||
              edge.left - Math.min(0, parseFloat(item.marginLeft)) < bounds.left - 2) return false;
        }
      }
    }
    return true;
  }

  function position(spans) {
    const wrap = spans.filter(span => {
      if (translations.get(span).mode !== 'heading') return false;
      const el = span.parentElement;
      return span.getClientRects().length > 1 ||
        span.getBoundingClientRect().top > el.getBoundingClientRect().top + parseFloat(getComputedStyle(el).fontSize);
    });
    for (const span of wrap) {
      span.style.display = 'block';
      span.style.marginInlineStart = '0';
      span.style.marginBlockStart = '0.2em';
    }
    for (const span of spans.filter(span => !fits(span))) span.style.display = 'none';
  }

  let resizeTimer;
  window.addEventListener('resize', () => {
    if (!translations.size) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      for (const [span, { css }] of translations) {
        if (!span.isConnected) translations.delete(span);
        else if (span.style.cssText !== css) span.style.cssText = css;
      }
      position([...translations.keys()]);
    }, 150);
  });

  function display({ el, anchor, nodes, links, codes, bold, heading, mode }, text, lang, settings, warning) {
    if (!el.isConnected || anchor.parentNode !== el ||
        nodes.some(([node, value]) => !el.contains(node) || node.nodeValue !== value)) return;
    const translation = document.createElement('span');
    translation.className = 'plamo-translation notranslate';
    translation.lang = lang;
    translation.dir = 'auto';
    const style = translation.style;
    style.cssText = 'font:inherit;color:inherit;overflow-wrap:anywhere;text-transform:none;box-sizing:border-box;min-width:0;max-width:100%;white-space:normal';
    style.fontSize = (settings.size ?? '100') + '%';
    if (lang === 'ko') style.wordBreak = 'keep-all';
    if (mode === 'label' || mode === 'heading') {
      style.display = 'inline';
      style.marginInlineStart = mode === 'label' ? '0.35em' : '0.55em';
      if (mode === 'label') {
        style.whiteSpace = 'nowrap';
        style.flexShrink = '0';
      }
    } else {
      style.display = 'block';
      if (mode === 'ellipsis') {
        style.cssText += 'contain:inline-size;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
      } else {
        style.marginBlockStart = heading ? '0.2em' : (settings.gap ?? '0.45') + 'em';
      }
    }
    let codeIndex = 0;
    // 모델 출력은 텍스트로만 사용하고 주소와 코드 원문은 페이지에서 가져온다.
    let offset = 0;
    for (const match of text.matchAll(/\[([^\]]+)\]\((\d+)\)|\*\*(.+?)\*\*|`([^`]+)`/g)) {
      const [, label, number, strong, code] = match;
      const href = links[Number(number) - 1];
      if ((label && !href) || (strong && !bold) || (code && !codes.length)) continue;
      const inline = document.createElement(label ? 'a' : strong ? 'strong' : 'code');
      if (label) inline.href = href;
      inline.textContent = label || strong || (codes.includes(code) ? code : codes[codeIndex] ?? code);
      if (code) codeIndex++;
      translation.append(text.slice(offset, match.index), inline);
      offset = match.index + match[0].length;
    }
    translation.append(text.slice(offset));
    if (translation.textContent.trim() === nodes.map(([, value]) => value).join('').trim()) return;
    if (mode === 'ellipsis') translation.title = translation.textContent;
    if (warning) {
      const mark = document.createElement('span');
      mark.textContent = ' ⚠';
      mark.title = '원문 확인 필요 (' + warning + ')';
      mark.setAttribute('aria-label', mark.title);
      mark.tabIndex = 0;
      translation.append(mark);
    }
    anchor.after(translation);
    translations.set(translation, { mode, css: style.cssText });
    return translation;
  }

  function start(options) {
    restore();
    lastOptions = options;
    const { lang, source, settings = {} } = options;
    const controller = new AbortController();
    const { signal } = controller;
    let items = new Map();
    const near = new Set();
    const sent = new Map();
    const replies = [];
    let port, opening, frame, renderFrame, timer, backend, scrolling;
    let serial = 0, done = 0, failed = 0, total = 0;
    let paused = false;
    let lastY = scrollY;

    function cancelPending() {
      port?.disconnect();
      port = undefined;
      for (const job of sent.values()) job.id = undefined;
      sent.clear();
      replies.length = 0;
      total = done;
    }

    function schedule() {
      if (!signal.aborted && !frame) frame = requestAnimationFrame(pump);
    }

    const viewport = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) near.add(entry.target);
        else near.delete(entry.target);
      }
      if (!frame) pump();
    }, { rootMargin: '60% 0px' });

    function scan() {
      const fresh = new Map();
      const elements = new Set();
      for (const job of collect(settings, lang)) {
        const key = job.nodes[0][0];
        const old = items.get(key);
        if (old && old.el === job.el && old.anchor === job.anchor && old.text === job.text &&
            old.nodes.length === job.nodes.length && old.nodes.every(([n,v], i) => n === job.nodes[i][0] && v === job.nodes[i][1]) &&
            old.context === job.context && old.links.join('\n') === job.links.join('\n') &&
            (!old.span || old.span.parentElement === job.el)) {
          fresh.set(key, old);
          items.delete(key);
        } else {
          job.key = key;
          fresh.set(key, job);
          viewport.observe(job.el);
        }
        elements.add(job.el);
      }
      for (const job of items.values()) {
        if (job.span) {
          job.span.remove();
          translations.delete(job.span);
        }
        if (!elements.has(job.el)) {
          viewport.unobserve(job.el);
          near.delete(job.el);
        }
      }
      items = fresh;
      schedule();
    }

    function pump() {
      frame = 0;
      if (paused || signal.aborted || scrolling) return;
      const down = scrollY >= lastY;
      lastY = scrollY;
      const waiting = [];
      const ranks = [];
      for (const job of items.values()) {
        if (job.done || !near.has(job.el)) continue;
        // 글자만으로 언어를 구분하기 어려운 긴 문단은 브라우저의 언어 감지를 사용한다.
        if (!source && !targetScripts[lang] && !job.checked && job.text.length >= 60 && chrome.i18n?.detectLanguage) {
          if (!job.checking) {
            job.checking = true;
            chrome.i18n.detectLanguage(job.text).then(({ isReliable, languages }) => {
              if (isReliable && languages[0]?.language.toLowerCase() === lang && languages[0].percentage >= 98) job.done = true;
            }).catch(() => {}).finally(() => {
              job.checked = true;
              schedule();
            });
          }
          continue;
        }
        const { top, bottom } = job.el.getBoundingClientRect();
        job.rank = document.hidden ? 3 : top < innerHeight && bottom > 0 ? 1 :
          (top >= innerHeight) === down ? 2 : 3;
        if (job.id == null) waiting.push(job);
        else ranks.push([job.id, job.rank]);
      }
      const visible = waiting.some(job => job.rank === 1);
      const reading = ranks.some(([,rank]) => rank === 1);
      if (sent.size && waiting.length && (!ranks.length || (visible && !reading))) cancelPending();
      else if (sent.size) port.postMessage({ type: 'priority', ranks });
      if (!waiting.length || opening) return;
      if (!port) {
        opening = true;
        chrome.runtime.sendMessage({ type: 'ensure-offscreen' }).then(res => {
          if (signal.aborted) return;
          if (res?.error) throw new Error(res.error);
          port = chrome.runtime.connect({ name: 'plamo-translate' });
          port.onMessage.addListener(receive);
          port.onDisconnect.addListener(() => {
            if (!signal.aborted && sent.size) {
              paused = true;
              cancelPending();
              show('번역 엔진과 연결이 끊어졌습니다. 다시 시도하세요.');
            }
            port = undefined;
          });
          opening = false;
          pump();
        }).catch(e => {
          opening = false;
          if (!signal.aborted) show('오류: ' + e.message);
        });
        return;
      }
      waiting.sort((a, b) => a.rank - b.rank || Number(!a.heading) - Number(!b.heading));
      for (const job of waiting) {
        if (sent.size >= 40 || ((visible || reading) && job.rank > 1)) break;
        job.id = ++serial;
        total++;
        sent.set(job.id, job);
        port.postMessage({ id: job.id, text: job.text, context: job.context, lang, source, rank: job.rank });
      }
    }

    function receive(msg) {
      if (signal.aborted) return;
      if (msg.type === 'status') return show(msg.text);
      if (msg.type === 'fatal') {
        paused = true;
        cancelPending();
        return show(`모델을 불러오지 못했습니다: ${msg.error}`);
      }
      if (!sent.has(msg.id)) return;
      replies.push(msg);
      if (!renderFrame) renderFrame = requestAnimationFrame(render);
    }

    function render() {
      renderFrame = 0;
      if (signal.aborted || !replies.length) return;
      const batch = [];
      for (const msg of replies.splice(0, 24)) {
        const job = sent.get(msg.id);
        sent.delete(msg.id);
        done++;
        if (!job || items.get(job.key) !== job) continue;
        job.done = true;
        if (!msg.text) { failed++; continue; }
        backend = msg.backend;
        job.mode = layout(job.el, job.heading, settings);
        batch.push([job, msg]);
      }
      for (const [job, msg] of batch) job.span = display(job, msg.text, lang, settings, msg.warning);
      position(batch.map(([job]) => job.span).filter(Boolean));
      if (replies.length) renderFrame = requestAnimationFrame(render);
      if (sent.size < 16) pump();
      const count = `${done}/${total}${backend ? ` (${backend})` : ''}`;
      if (sent.size) show(`번역 중 ${count}`);
      else {
        port?.disconnect();
        port = undefined;
        show(failed ? `번역 오류 ${failed}건 (${count})` : `화면 번역 완료 ${count}`, true);
      }
    }

    let lastScan = performance.now();
    const observer = new MutationObserver(records => {
      const changed = records.some(r => {
        if (r.target.parentElement?.closest(SKIP)) return false;
        if (r.type === 'attributes') return !r.target.matches('.plamo-translation');
        if (r.type === 'characterData') return true;
        return [...r.addedNodes, ...r.removedNodes].some(n => !n.matches?.('.plamo-translation'));
      });
      if (changed) {
        clearTimeout(timer);
        timer = setTimeout(() => {
          lastScan = performance.now();
          scan();
        }, Math.max(0, Math.min(180, lastScan + 1200 - performance.now())));
      }
    });
    observer.observe(document.body, { childList: true, characterData: true, subtree: true,
      attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'open', 'href', 'data-state'] });
    window.addEventListener('scroll', () => {
      clearTimeout(scrolling);
      scrolling = setTimeout(() => {
        scrolling = undefined;
        schedule();
      }, 65);
    }, { capture: true, passive: true, signal });
    document.addEventListener('visibilitychange', schedule, { signal });
    window.addEventListener('keydown', event => {
      if (event.altKey && event.shiftKey && event.code === 'KeyP' && !event.repeat) {
        paused = !paused;
        if (paused) cancelPending();
        else schedule();
        show(paused ? '번역 일시정지' : '번역 재개', true);
      }
    }, { signal });
    stopPage = () => {
      controller.abort();
      clearTimeout(timer);
      clearTimeout(scrolling);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(renderFrame);
      observer.disconnect();
      viewport.disconnect();
      cancelPending();
    };
    scan();
    show(items.size ? '번역 준비 중…' : '번역할 텍스트가 없습니다.', true);
  }

  let bubble, hoverTimer, hoverTarget, quickId = 0;

  function closeQuick() {
    quickId++;
    clearTimeout(hoverTimer);
    hoverTarget = undefined;
    quickPort?.disconnect();
    quickPort = undefined;
    bubble?.remove();
  }

  async function quick(text, rect) {
    closeQuick();
    if (!text) return show('먼저 번역할 글을 선택하세요.', true);
    const id = quickId;
    const { lang, source } = lastOptions;
    bubble = document.createElement('div');
    bubble.className = 'notranslate';
    bubble.setAttribute('role', 'tooltip');
    bubble.dir = 'auto';
    bubble.lang = lang;
    bubble.style.cssText = 'all:initial;position:fixed;z-index:2147483647;box-sizing:border-box;width:min(420px,94vw);max-height:40vh;overflow:auto;overflow-wrap:anywhere;padding:14px;border:1px solid #8cb9ae;border-radius:12px;box-shadow:0 5px 24px #0003;background:#fff;color:#152822;font:15px/1.6 system-ui';
    document.documentElement.append(bubble);
    const place = value => {
      bubble.textContent = value;
      bubble.style.left = Math.max(6, Math.min(rect.left, innerWidth - bubble.offsetWidth - 10)) + 'px';
      bubble.style.top = Math.max(6, Math.min(rect.bottom + 8, innerHeight - bubble.offsetHeight - 8)) + 'px';
    };
    place('번역 중…');
    try {
      const res = await chrome.runtime.sendMessage({ type: 'ensure-offscreen' });
      if (id !== quickId) return;
      if (res?.error) throw new Error(res.error);
      const channel = chrome.runtime.connect({ name: 'plamo-translate' });
      quickPort = channel;
      channel.onMessage.addListener(msg => {
        if (id !== quickId) return;
        if (msg.type === 'status') return place(msg.text);
        place(msg.error || msg.text + (msg.warning ? ` (⚠ ${msg.warning})` : ''));
        channel.disconnect();
        quickPort = undefined;
      });
      channel.onDisconnect.addListener(() => {
        if (id === quickId) place('번역 연결이 종료됐습니다.');
      });
      channel.postMessage({ id, text, lang, source, rank: 0 });
    } catch (e) {
      if (id === quickId) place(e.message);
    }
  }

  function selection() {
    const selected = getSelection();
    if (!selected?.rangeCount || selected.isCollapsed) return show('먼저 번역할 글을 선택하세요.', true);
    quick(selected.toString().trim(), selected.getRangeAt(0).getBoundingClientRect());
  }

  document.addEventListener('pointermove', event => {
    if (!hoverEnabled || !event.isTrusted || bubble?.contains(event.target)) return;
    const el = event.target.closest(SKIP) ? null :
      event.target.closest('p,li,td,th,blockquote,figcaption,h1,h2,h3,h4,h5,h6') ?? event.target;
    if (hoverTarget === el) return;
    closeQuick();
    hoverTarget = el;
    if (!el || el === document.body || el === document.documentElement) return;
    hoverTimer = setTimeout(() => {
      const copy = el.cloneNode(true);
      copy.querySelectorAll(SKIP).forEach(n => n.remove());
      const text = copy.textContent.trim();
      if (text && text.length <= 3000) {
        quick(text, { left: event.clientX, bottom: event.clientY });
        hoverTarget = el;
      }
    }, 450);
  });
  document.addEventListener('pointerdown', e => {
    if (!bubble?.contains(e.target)) closeQuick();
  });
  document.addEventListener('keydown', e => {
    if (!lastOptions || e.repeat || e.target.closest?.('input,textarea,[contenteditable]')) return;
    if (e.key === 'Escape') {
      hoverEnabled = false;
      closeQuick();
    }
    if (e.altKey && e.shiftKey) {
      if (e.code === 'KeyS') selection();
      if (e.code === 'KeyT') handle({ ...lastOptions, type: stopPage ? 'plamo-restore' : 'plamo-translate' });
    }
  });

  function handle(msg) {
    if (!msg?.type?.startsWith('plamo-')) return;
    if (msg.type === 'plamo-restore') {
      restore();
      return show('원문만 표시합니다.', true);
    }
    lastOptions = msg;
    if (msg.type === 'plamo-translate') start(msg);
    if (msg.type === 'plamo-selection') selection();
    if (msg.type === 'plamo-hover') {
      closeQuick();
      hoverEnabled = !hoverEnabled;
      show(hoverEnabled ? '마우스 오버 번역 켜짐 (Esc로 종료)' : '마우스 오버 번역 꺼짐', true);
    }
  }
  globalThis.__plamoTranslator = handle;
  chrome.runtime.onMessage.addListener(msg => { handle(msg); });
})();
