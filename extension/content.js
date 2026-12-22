(() => {
  // 팝업이 누를 때마다 이 파일을 다시 주입한다.
  if (globalThis.__plamoTranslator) return;
  globalThis.__plamoTranslator = true;

  const SKIP =
    'script,style,noscript,template,textarea,select,pre,svg,math,mjx-container,.MathJax,.katex,kbd,samp,rt,rp,' +
    '[contenteditable]:not([contenteditable="false"]),[translate="no"],.notranslate,.sr-only,.visually-hidden,' +
    // GitHub의 파일 목록, 파일 트리, 경로, 커밋 작성자는 이름이므로 옮기지 않는다.
    '.react-directory-filename-column,[role="tree"][aria-label="Files"],[data-testid^="breadcrumbs"],[class*="CommitAttributionContainer"]';
  // 본문 주변의 메뉴와 버튼. 본문 우선에서는 제외하고, 주변 영역 포함에서는 본문 다음 순서로 번역한다.
  const AROUND =
    'button,nav,footer,body>header,aside,#toc,.toc,.sidebar,.table-of-contents,[role="complementary"],' +
    '[role="navigation"],[role="tablist"],[role="toolbar"],[role="menu"],[role="button"],[role="search"],[role="banner"]';
  const HEADING = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
  const translations = new Map();
  // 입력란에는 요소를 넣을 수 없어 안내 문구 뒤에 번역을 덧붙이고, 되돌릴 원문을 보관한다.
  const placeholders = new Map();
  let port, toast;
  // 번역 중인 페이지의 언어와 제어 함수. 번역하지 않은 페이지에서는 비어 있다.
  let page;

  // 모델을 내려받거나 불러오는 동안 화면 오른쪽 아래에 스피너를 표시하고, 내려받을 때는 진행률도 함께 표시한다.
  function showStatus({ state, download, text }) {
    if (state === 'ready') return hideStatus();
    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'notranslate';
      toast.setAttribute('role', 'status');
      toast.style.cssText =
        'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;align-items:center;gap:8px;padding:8px;border-radius:18px;background:#222;color:#fff;font:13px/1.4 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3)';
      const spinner = document.createElement('span');
      spinner.style.cssText = 'all:initial;display:block;flex:none;box-sizing:border-box;width:18px;height:18px;border:2px solid #fff5;border-top-color:#fff;border-radius:50%';
      spinner.animate([{ transform: 'rotate(0turn)' }, { transform: 'rotate(1turn)' }], { duration: 800, iterations: Infinity });
      const label = document.createElement('span');
      label.style.cssText = 'all:initial;font:inherit;color:inherit;padding-right:4px';
      toast.append(spinner, label);
      document.documentElement.append(toast);
    }
    toast.setAttribute('aria-label', `Immersive Translator: ${text}`);
    toast.lastChild.textContent = download ? `Immersive Translator: ${text}` : '';
    toast.lastChild.style.display = download ? 'inline' : 'none';
    toast.style.display = 'flex';
  }

  function hideStatus() {
    if (toast) toast.style.display = 'none';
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

  function placeholder(el) {
    const saved = placeholders.get(el);
    return (saved?.shown === el.placeholder ? saved.text : el.placeholder ?? '').trim();
  }

  // 화면 낭독기에만 읽히도록 1px로 접어 둔 글, 글자를 그림으로 바꾸는 아이콘 글꼴, 그림자 DOM이 대신 그려
  // 화면에 나오지 않는 대체 글은 읽을 수 있는 글이 아니다.
  function unreadable(el, style) {
    return (el.shadowRoot && !el.shadowRoot.querySelector('slot')) ||
      (style.overflow !== 'visible' && el.offsetWidth <= 1 && el.offsetHeight <= 1) ||
      /^["']?[^"',]*(icon|symbol|awesome)/i.test(style.fontFamily);
  }

  const isFocused = settings => settings.scope === 'main';
  const skipped = settings => SKIP + (isFocused(settings) ? ',[aria-hidden="true"],' + AROUND : '') +
    (settings.tables === 'skip' ? ',table,[role="table"]' : '') +
    (settings.headings === 'skip' ? ',' + HEADING : '');

  // 링크와 강조 안의 글도 같은 문단으로 묶되 중첩된 블록은 따로 번역한다.
  function collect(settings) {
    let section = '', previous = '';
    const jobs = [];
    const focused = isFocused(settings);
    const skip = skipped(settings);
    const main = document.querySelector('main,[role="main"]');
    function block(el) {
      let nodes = [];
      let anchor;
      function flush() {
        const links = [];
        const codes = [];
        // 번역문이 모양을 따라갈 원문 요소: 가장 긴 일반 글, 링크, 굵은 글씨, 각주 번호
        const looks = { base: el, links: [], bolds: [], notes: new Map() };
        let prose = false;
        let longest = 0;
        const text = nodes.map(([node, value]) => {
          if (node.nodeName === 'BR') return ' ';
          const parent = node.parentElement;
          if (parent.matches('code')) {
            codes.push(value);
            return `\`${value}\``;
          }
          if (/\p{L}/u.test(value)) prose = true;
          const sup = parent.closest('sup');
          if (sup && el !== sup && el.contains(sup)) {
            const note = sup.textContent.match(NOTE);
            if (note && /[\p{L}\p{N}]/u.test(value)) looks.notes.set(noteKey(note[1]), [sup, parent]);
            return value;
          }
          const plain = () => {
            if (value.trim().length > longest) {
              longest = value.trim().length;
              looks.base = parent;
            }
            return value;
          };
          if (parent.childNodes.length !== 1 || parent === el) return plain();
          if (parent.matches('strong,b')) {
            looks.bolds.push(parent);
            return `**${value}**`;
          }
          // 대괄호가 든 글은 링크 표기와 섞이고, 괄호만 있는 링크는 옮길 글이 없다.
          if (parent.matches('a[href]') && /^https?:$/.test(parent.protocol) && /^[^[\]]*[\p{L}\p{N}][^[\]]*$/u.test(value)) {
            looks.links.push(parent);
            return `[${value}](${links.push(parent.href)})`;
          }
          return plain();
        }).join('').replace(/\s+/g, ' ').trim();
        if (prose) {
          const heading = el.closest(HEADING);
          if (heading) {
            section = text;
            previous = '';
          }
          const context = !heading && text.length <= 55
            ? [document.title.slice(0, 64), section.slice(0, 80), previous.slice(-96)].filter(Boolean).join('\n') : '';
          if (el.matches('p,blockquote') && text.length > 55) previous = text;
          const top = el.getBoundingClientRect().top;
          jobs.push({ el, anchor, nodes, text, links, codes, looks, context,
            around: Boolean(el.closest(AROUND) || (main && !main.contains(el))),
            order: top < 0 ? top + 1e7 : top });
        }
        nodes = [];
      }
      function visit(node, child) {
        if (node.nodeType === Node.TEXT_NODE || node.nodeName === 'BR') {
          nodes.push([node, node.nodeValue]);
          anchor = child;
          return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const field = !focused && node.matches('input,textarea') && !node.closest('.notranslate,[translate="no"]');
        if (!field && node.matches(skip)) return;
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility !== 'visible' || style.contentVisibility === 'hidden' ||
            unreadable(node, style)) return;
        if (field) {
          const text = placeholder(node);
          if (/\p{L}/u.test(text)) {
            jobs.push({ el: node, anchor: node, nodes: [[node, text]], text, links: [], codes: [], context: '',
              around: true, order: node.getBoundingClientRect().top });
          }
          return;
        }
        if (node.matches('code') && style.display !== 'inline') return;
        if (/^(inline|contents|ruby.*)$/.test(style.display)) {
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
      root = main ?? root;
      const articles = [...root.querySelectorAll('article,[role="article"]')].filter(
        el => !el.closest(skip) && el.checkVisibility() && el.querySelector('p,h1,h2,li'),
      );
      if (articles.length === 1) root = articles[0];
    }
    if (root && !root.closest(skip)) block(root);
    return jobs.sort((a, b) => a.order - b.order);
  }

  function restore() {
    closeQuick();
    page?.stop();
    page = undefined;
    port?.disconnect();
    port = undefined;
    mounts.length = 0;
    for (const translation of translations.keys()) translation.remove();
    translations.clear();
    for (const [el, { text, shown }] of placeholders) if (el.placeholder === shown) el.placeholder = text;
    placeholders.clear();
  }

  let bubble, quickPort, quickId = 0;

  function closeQuick() {
    quickId++;
    quickPort?.disconnect();
    quickPort = undefined;
    bubble?.remove();
    if (!port) hideStatus();
  }

  function translateSelection({ text, source, lang }) {
    closeQuick();
    const id = quickId;
    const selected = getSelection();
    const rect = selected?.rangeCount && !selected.isCollapsed
      ? selected.getRangeAt(0).getBoundingClientRect()
      : (document.activeElement ?? document.body).getBoundingClientRect();
    bubble = document.createElement('div');
    bubble.className = 'notranslate';
    bubble.setAttribute('role', 'status');
    bubble.setAttribute('aria-label', '선택 영역 번역');
    bubble.lang = lang;
    bubble.dir = 'auto';
    bubble.style.cssText = 'all:initial;position:fixed;z-index:2147483647;box-sizing:border-box;width:min(420px,94vw);max-height:40vh;overflow:auto;overflow-wrap:anywhere;padding:14px;border:1px solid #8cb9ae;border-radius:12px;box-shadow:0 5px 24px #0003;background:#fff;color:#152822;font:15px/1.6 system-ui';
    document.documentElement.append(bubble);
    const place = value => {
      bubble.textContent = value;
      bubble.style.left = Math.max(6, Math.min(rect.left, innerWidth - bubble.offsetWidth - 10)) + 'px';
      const above = rect.top - bubble.offsetHeight - 8;
      const below = rect.bottom + 8;
      const top = below + bubble.offsetHeight <= innerHeight ? below : above;
      bubble.style.top = Math.max(6, Math.min(top, innerHeight - bubble.offsetHeight - 8)) + 'px';
    };
    place('번역 중…');
    try {
      const channel = chrome.runtime.connect({ name: 'plamo-translate' });
      quickPort = channel;
      channel.onMessage.addListener(msg => {
        if (id !== quickId) return;
        if (msg.type === 'status') {
          showStatus(msg);
          return place(msg.state === 'ready' ? '번역 중…' : msg.text);
        }
        if (!port) hideStatus();
        place(msg.error || msg.text + (msg.warning ? ' (⚠ ' + msg.warning + ')' : ''));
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

  document.addEventListener('pointerdown', event => {
    if (bubble && !bubble.contains(event.target)) closeQuick();
  }, true);

  // 우클릭 메뉴에서 항목을 고르는 동안 번역 엔진을 깨워 둔다. 이 스크립트는 한 번 번역한 탭에만 있다.
  // 페이지가 만들어 낸 이벤트로는 GPU를 쓰지 않는다.
  document.addEventListener('contextmenu', event => {
    if (!event.isTrusted) return;
    try {
      chrome.runtime.sendMessage({ type: 'plamo-warm' }).catch(() => {});
    } catch {
      // 확장 프로그램을 다시 불러온 뒤에는 연결할 수 없다.
    }
  }, true);

  // 한 줄짜리 글에 폭을 맞춘 항목은 번역문을 아래에 넣으면 그 폭에 갇혀 글자마다 줄이 바뀐다.
  function snug(el) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect();
    return text.height < parseFloat(getComputedStyle(el).fontSize) * 2 && el.clientWidth < text.width + 24;
  }

  // 각주 번호는 '[3]'이나 '[注釈 3]'처럼 쓰며, 번역으로 앞말이 바뀌어도 번호로 원문과 짝을 찾는다.
  const NOTE = /^\s*\[([^[\]]{1,20})\]\s*$/;
  const noteKey = text => text.match(/\d+(?=\s*$)/)?.[0] ?? text.trim();

  function layout(el, heading, settings) {
    const style = getComputedStyle(el);
    if (heading && settings.headings === 'below') return 'paragraph';
    const isRow = style => style.display.includes('flex') && style.flexDirection.startsWith('row');
    const row = isRow(style);
    if (style.textOverflow === 'ellipsis' && style.whiteSpace === 'nowrap' && !row && !el.matches('button')) return 'ellipsis';
    if (style.whiteSpace === 'nowrap' || row || (!heading && isRow(getComputedStyle(el.parentElement)) && snug(el))) return 'label';
    if (!heading && el.closest(AROUND)) return 'menu';
    if (style.display === 'inline-block' || el.matches('a[href], a[href] > span')) return 'label';
    return heading ? 'heading' : 'paragraph';
  }

  // 제목과 메뉴는 번역문을 원문 오른쪽에 놓고, 한 줄에 들어가지 않을 때만 아래로 내린다.
  function wraps(span) {
    const { mode } = translations.get(span);
    if (mode !== 'heading' && mode !== 'menu') return false;
    if (span.getClientRects().length > 1) return true;
    const el = span.parentElement;
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (mode === 'heading') return span.getBoundingClientRect().top > el.getBoundingClientRect().top + size;
    const range = document.createRange();
    range.setStart(el, 0);
    range.setEndBefore(span);
    const source = range.getBoundingClientRect();
    return source.height > size * 2 || span.getBoundingClientRect().top > source.bottom - 2;
  }

  // display: contents인 요소는 상자가 없고 그 자식이 행에 바로 놓인다.
  const items = box => [...box.children].flatMap(child => getComputedStyle(child).display === 'contents' ? items(child) : child);

  // 고정 높이 행이나 좁은 링크가 번역문을 수용하지 못하면 원문을 우선한다.
  function fits(span) {
    const rect = span.getBoundingClientRect();
    // 사이트가 원문 블록을 상자 밖까지 넓게 배치했으면 번역문도 그 폭까지 허용한다.
    const el = span.parentElement;
    const own = /^(block|list-item)$/.test(getComputedStyle(el).display) && span.style.display === 'block' && el.getBoundingClientRect();
    for (let box = span.parentElement; box && box !== document.body; box = box.parentElement) {
      if (!box.clientHeight) continue;
      const style = getComputedStyle(box);
      if (/auto|scroll/.test(style.overflowY)) break;
      const bounds = box.getBoundingClientRect();
      if (rect.top < bounds.top - 2 || rect.bottom > bounds.bottom + 2 ||
          rect.left < (own ? Math.min(bounds.left, own.left) : bounds.left) - 2 ||
          rect.right > (own ? Math.max(bounds.right, own.right) : bounds.right) + 2) return false;
      if (bounds.height > rect.height * 4) break;
      if (/flex|grid/.test(style.display) && style.overflowX === 'visible' && box.scrollWidth > box.clientWidth + 2) {
        // 음수 여백으로 행 밖에 걸쳐 둔 아이콘은 원래 위치를 허용한다.
        for (const child of items(box)) {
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
    for (const span of spans.filter(wraps)) {
      span.style.display = 'block';
      span.style.marginInlineStart = '0';
    }
    const tight = spans.filter(span => !fits(span));
    // 높이가 고정된 말줄임 항목은 아래에 자리가 없으므로 원문 옆에 놓아 본다.
    for (const span of tight) {
      if (translations.get(span).mode !== 'ellipsis') continue;
      Object.assign(span.style, { display: 'inline', contain: 'none', overflow: 'visible', marginInlineStart: '0.35em' });
    }
    // 하나를 숨기면 나머지가 들어갈 수 있으므로 뒤에서부터 다시 확인하면서 숨긴다.
    for (const span of tight.reverse()) if (!fits(span)) span.style.display = 'none';
  }

  const LOOK = ['color', 'fontFamily', 'fontStyle', 'fontWeight', 'letterSpacing', 'textTransform'];

  // 원문 글자와 다르게 보이는 속성만 맞춘다. 같은 값은 적지 않아야 사이트의 테마나 링크 효과가 번역문에도 적용된다.
  function match(pairs) {
    const changes = pairs.map(([target, source, scale]) => {
      const now = getComputedStyle(target);
      const want = getComputedStyle(source);
      const keys = [...LOOK];
      // 원문 요소 안에 넣은 번역문에는 밑줄이 이미 이어진다.
      if (!source.contains(target)) keys.push('textDecorationLine');
      if (target.matches('sup')) keys.push('verticalAlign');
      const change = Object.fromEntries(keys.filter(key => now[key] !== want[key]).map(key => [key, want[key]]));
      const size = parseFloat(want.fontSize) * scale;
      if (Math.abs(parseFloat(now.fontSize) - size) > 0.1) change.fontSize = size + 'px';
      let opacity = 1;
      for (let el = source; el && !el.contains(target); el = el.parentElement) opacity *= getComputedStyle(el).opacity;
      if (opacity < 1 && target.matches('.plamo-translation')) change.opacity = opacity;
      return [target, change];
    });
    for (const [target, change] of changes) Object.assign(target.style, change);
  }

  const mounts = [];
  let paint;

  function flushMounts() {
    cancelAnimationFrame(paint);
    paint = undefined;
    const spans = [];
    const pairs = [];
    for (const { el, anchor, nodes, translation, mode, looks } of mounts.splice(0)) {
      if (!el.isConnected || anchor.parentNode !== el ||
          nodes.some(([node, value]) => !el.contains(node) || node.nodeValue !== value)) continue;
      anchor.after(translation);
      translations.set(translation, { mode });
      spans.push(translation);
      pairs.push(...looks);
    }
    match(pairs);
    for (const span of spans) translations.get(span).css = span.style.cssText;
    position(spans);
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

  function display({ el, anchor, nodes, links, codes, looks, warning }, text, lang, settings) {
    if (el.matches('input,textarea')) {
      const [[, original]] = nodes;
      if (placeholder(el) !== original || text === original) return;
      const shown = `${original} (${text})`;
      placeholders.set(el, { text: original, shown });
      el.placeholder = shown;
      return;
    }
    if (!el.isConnected || anchor.parentNode !== el ||
        nodes.some(([node, value]) => !el.contains(node) || node.nodeValue !== value)) return;
    const translation = document.createElement('span');
    translation.className = 'plamo-translation notranslate';
    translation.lang = lang;
    translation.dir = 'auto';
    const heading = el.closest(HEADING);
    const mode = layout(el, heading, settings);
    const style = translation.style;
    style.cssText = 'font:inherit;color:inherit;overflow-wrap:anywhere;box-sizing:border-box;min-width:0;max-width:100%;white-space:normal';
    style.fontSize = (settings.size ?? '100') + '%';
    if (lang === 'ko') style.wordBreak = 'keep-all';
    // 제목과 메뉴가 인라인일 때는 위 간격이 적용되지 않고, 아래로 내려갈 때만 쓰인다.
    if (mode !== 'ellipsis' && mode !== 'label') style.marginBlockStart = heading ? '0.2em' : (settings.gap ?? '0.45') + 'em';
    if (mode === 'label' || mode === 'heading' || mode === 'menu') {
      style.display = 'inline';
      style.marginInlineStart = mode === 'heading' ? '0.55em' : '0.35em';
      if (mode === 'label') {
        style.whiteSpace = 'nowrap';
        style.flexShrink = '0';
      }
    } else {
      style.display = 'block';
      if (mode === 'ellipsis') style.cssText += 'contain:inline-size;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
    }
    let codeIndex = 0;
    let boldIndex = 0;
    const scale = (settings.size ?? 100) / 100;
    const pairs = [[translation, looks.base, scale]];
    // 모델 출력은 텍스트로만 사용하고 주소와 코드 원문은 페이지에서 가져온다.
    let offset = 0;
    for (const match of text.matchAll(/\[([^\]]+)\]\((\d+)\)|\*\*(.+?)\*\*|`([^`]+)`|\[([^[\]]{1,20})\]/g)) {
      const [, label, number, strong, code, note] = match;
      if (note) {
        const [source, inner] = looks.notes.get(noteKey(note)) ?? [];
        if (!source) continue;
        const sup = document.createElement('sup');
        const cite = source.querySelector('a[href]');
        const mark = document.createElement(cite && /^https?:$/.test(cite.protocol) ? 'a' : 'span');
        if (mark.matches('a')) mark.href = cite.href;
        mark.textContent = `[${note.trim()}]`;
        sup.append(mark);
        pairs.push([sup, source, scale], [mark, inner, scale]);
        translation.append(text.slice(offset, match.index), sup);
        offset = match.index + match[0].length;
        continue;
      }
      const href = links[Number(number) - 1];
      if ((label && !href) || (strong && !looks.bolds.length) || (code && !codes.length)) continue;
      const inline = document.createElement(label ? 'a' : strong ? 'strong' : 'code');
      if (label) inline.href = href;
      inline.textContent = label || strong || (codes.includes(code) ? code : codes[codeIndex] ?? code);
      if (code) codeIndex++;
      else pairs.push([inline, label ? looks.links[Number(number) - 1] : looks.bolds[Math.min(boldIndex++, looks.bolds.length - 1)], scale]);
      translation.append(text.slice(offset, match.index), inline);
      offset = match.index + match[0].length;
    }
    translation.append(text.slice(offset));
    if (translation.textContent.trim() === nodes.map(([, value]) => value).join('').trim()) return;
    if (warning) {
      const mark = document.createElement('span');
      mark.textContent = ' ⚠';
      mark.title = '원문 확인 필요 (' + warning + ')';
      mark.setAttribute('aria-label', mark.title);
      mark.tabIndex = 0;
      translation.append(mark);
    }
    if (mode === 'ellipsis') translation.title = translation.textContent;
    mounts.push({ el, anchor, nodes, translation, mode, looks: pairs });
    paint ??= requestAnimationFrame(flushMounts);
  }

  async function start({ lang, source, settings = {} }) {
    restore();
    const skip = skipped(settings);
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    let jobs = [];
    const sent = new Map();
    let opening, frame, scrolling;
    let serial = 0;
    let paused = false;
    let lastY = scrollY;

    function cancelPending() {
      port?.disconnect();
      port = undefined;
      for (const job of sent.values()) job.id = undefined;
      sent.clear();
      hideStatus();
    }

    function schedule() {
      if (!signal.aborted && !frame) frame = requestAnimationFrame(pump);
    }

    function scan() {
      const items = new Map(jobs.map(job => [job.nodes[0][0], job]));
      const fresh = new Map();
      for (const job of collect(settings)) {
        const key = job.nodes[0][0];
        const old = items.get(key);
        if (old && old.el === job.el && old.anchor === job.anchor && old.text === job.text &&
            old.nodes.length === job.nodes.length && old.nodes.every(([n,v], i) => n === job.nodes[i][0] && v === job.nodes[i][1]) &&
            old.context === job.context && old.links.join('\n') === job.links.join('\n') &&
            (!old.span || old.span.parentElement === job.el)) {
          fresh.set(key, old);
          items.delete(key);
        } else {
          fresh.set(key, job);
        }
      }
      for (const [key, job] of items) {
        // 번역문 때문에 넘쳐 사이트가 숨긴 항목에서 번역문을 지우면, 자리가 다시 남아 표시와 숨김이 반복된다.
        if (job.span?.isConnected && !fresh.has(key) && !job.el.checkVisibility({ visibilityProperty: true }) &&
            job.nodes.every(([node, value]) => job.el.contains(node) && node.nodeValue === value)) {
          fresh.set(key, job);
          continue;
        }
        job.removed = true;
        if (job.span) {
          job.span.remove();
          translations.delete(job.span);
        }
      }
      jobs = [...fresh.values()];
      schedule();
    }

    function pump() {
      frame = 0;
      if (paused || signal.aborted || scrolling) return;
      const down = scrollY >= lastY;
      lastY = scrollY;
      const waiting = [];
      const ranks = [];
      for (const job of jobs) {
        if (job.done) continue;
        if (skipText(job.text, lang)) {
          job.done = true;
          continue;
        }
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
        // 화면, 스크롤하는 쪽의 가까운 영역, 반대쪽의 가까운 영역, 나머지 페이지 순서로 번역한다.
        const { top, bottom } = job.el.getBoundingClientRect();
        job.distance = Math.max(0, top - innerHeight, -bottom);
        job.rank = job.distance > innerHeight * 0.6 ? 4 : document.hidden ? 3 :
          !job.distance ? 1 : (top >= innerHeight) === down ? 2 : 3;
        if (job.id == null) waiting.push(job);
        else ranks.push([job.id, job.rank]);
      }
      const visible = waiting.some(job => job.rank === 1);
      const reading = ranks.some(([,rank]) => rank === 1);
      // 나머지 페이지만 번역하던 중이면 취소하지 않고 화면의 문단을 앞세워 보낸다.
      if (sent.size && waiting.length && (!ranks.length || (visible && !reading && ranks.some(([,rank]) => rank < 4)))) {
        cancelPending();
      } else if (sent.size) port.postMessage({ type: 'priority', ranks });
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
              console.error('번역 엔진과 연결이 끊어졌습니다. 다시 시도하세요.');
            }
            port = undefined;
          });
          opening = false;
          pump();
        }).catch(e => {
          opening = false;
          if (!signal.aborted) console.error(e);
        });
        return;
      }
      waiting.sort((a, b) => a.rank - b.rank || a.around - b.around ||
        (a.rank < 4 && Number(!a.el.closest(HEADING)) - Number(!b.el.closest(HEADING))) || a.distance - b.distance);
      let far = sent.size ? ranks.filter(([,rank]) => rank === 4).length : 0;
      for (const job of waiting) {
        if (sent.size >= 40 || ((visible || reading) && job.rank > 1)) break;
        // 나머지 페이지는 조금씩 보내 화면에 새로 들어온 문단이 엔진을 기다리지 않게 한다.
        if (job.rank === 4 && far++ >= 6) break;
        job.id = ++serial;
        sent.set(job.id, job);
        port.postMessage({ id: job.id, text: job.text, context: job.context, lang, source, rank: job.rank });
      }
    }

    function receive(msg) {
      if (signal.aborted) return;
      if (msg.type === 'status') return showStatus(msg);
      if (msg.type === 'fatal') {
        hideStatus();
        paused = true;
        cancelPending();
        return console.error(`모델을 불러오지 못했습니다: ${msg.error}`);
      }
      const job = sent.get(msg.id);
      if (!job) return;
      sent.delete(msg.id);
      if (job.removed) {
        return schedule();
      }
      job.done = true;
      job.warning = msg.warning;
      if (msg.text) display(job, msg.text, lang, settings);
      else if (msg.error) console.error(msg.error);
      if (msg.text) requestAnimationFrame(() => {
        const span = job.anchor.nextSibling;
        if (translations.has(span)) job.span = span;
      });
      if (sent.size < 16) pump();
      if (!sent.size) {
        port?.disconnect();
        port = undefined;
        if (mounts.length) flushMounts();
      }
    }

    let lastScan = performance.now();
    const observer = new MutationObserver(records => {
      const changed = records.some(r => {
        if (r.target.parentElement?.closest(skip) || document.head?.contains(r.target)) return false;
        if (r.type === 'attributes') return !r.target.matches('.plamo-translation');
        if (r.type === 'characterData') return true;
        return [...r.addedNodes, ...r.removedNodes].some(n => !n.matches?.('.notranslate'));
      });
      if (changed) {
        clearTimeout(timer);
        timer = setTimeout(() => {
          lastScan = performance.now();
          scan();
        }, Math.max(0, Math.min(180, lastScan + 1200 - performance.now())));
      }
    });
    // 페이지를 이동하면서 body를 통째로 교체하는 사이트가 있어 문서 전체를 본다.
    observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true,
      attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'open', 'href', 'data-state'] });
    window.addEventListener('scroll', () => {
      clearTimeout(scrolling);
      scrolling = setTimeout(() => {
        scrolling = undefined;
        schedule();
      }, 65);
    }, { capture: true, passive: true, signal });
    document.addEventListener('visibilitychange', schedule, { signal });
    page = { source, lang, pause: cancelPending, wake: schedule, stop() {
      controller.abort();
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(scrolling);
      cancelAnimationFrame(frame);
      cancelPending();
    } };
    scan();
  }

  // 뒤로 가기 캐시에 들어가는 페이지는 번역문을 그대로 두고 진행 중인 요청만 멈춘다. 돌아오면 나머지를 이어서 번역하고,
  // 그사이 원문 보기를 눌렀거나 언어를 바꿨는지 확인한다.
  window.addEventListener('pagehide', event => {
    if (!event.persisted) return;
    closeQuick();
    page?.pause();
  });

  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    page?.wake();
    const shown = page && { source: page.source, lang: page.lang };
    chrome.runtime.sendMessage({ type: 'plamo-pageshow', shown }).catch(() => {});
  });

  chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
    if (msg?.resume && page && msg.source === page.source && msg.lang === page.lang) return;
    if (msg?.type === 'plamo-state') return respond({ translated: Boolean(page) });
    if (msg?.lang && msg.lang === msg.source && msg.type !== 'plamo-restore') {
      return console.warn('팝업에서 서로 다른 언어를 선택하세요.');
    }
    if (msg?.type === 'plamo-selection') translateSelection(msg);
    if (msg?.type === 'plamo-translate') start(msg).catch(console.error);
    if (msg?.type === 'plamo-restore') {
      restore();
    }
    // 우클릭 메뉴가 번역과 원문 보기 중 맞는 항목을 표시하도록 알린다.
    if (msg?.type === 'plamo-translate' || msg?.type === 'plamo-restore') {
      chrome.runtime.sendMessage({
        type: 'plamo-changed', resume: msg.resume,
        keep: msg.type === 'plamo-translate' && msg.settings?.keepTranslation,
        source: msg.source, lang: msg.lang,
      }).catch(() => {});
    }
  });
})();
