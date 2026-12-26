(function pageTranslatorContent() {
  'use strict';
  const bongSafeSend = (message) => { try { const sent = chrome.runtime?.id ? chrome.runtime.sendMessage(message) : null; return sent && typeof sent.then === 'function' ? sent : Promise.reject(new Error('extension context unavailable')); } catch (error) { return Promise.reject(error); } };

  const HOST_ID = 'page-translator-root';
  const STYLE_ID = 'page-translator-motion';
  const PENDING_CLASS = 'pt-page-translator-pending';
  const PENDING_LIVE_CLASS = 'pt-page-translator-pending-live';
  const FADE_CLASS = 'pt-page-translator-fade';
  const REVEAL_CLASS = 'pt-page-translator-reveal';
  const HOLD_CLASS = 'pt-page-translator-hold';
  const SWEEP_CLASS = 'pt-page-translator-sweep';
  const EDGE_CLASS = 'pt-sweep-edge';
  const PRISM_CLASS = 'pt-page-translator-prism';
  const WIPE_CLASS = 'pt-page-translator-aurora-wipe';
  const BEAM_CLASS = 'pt-page-translator-wiper-beam';
  const MAX_LIVE_PENDING = 8;
  const MAX_ACTIVE_SWEEPS = 16;
  // 번역은 왔는데 효과 차례를 기다리는 글이 많으면 한 번에 더 많이 돌려요(타오바오 첫 화면: 16개씩이라 331개에 15초).
  const MAX_BURST_SWEEPS = 64;
  // 한 장면(프레임)에 새로 시작하는 효과 수. 한꺼번에 많이 재면 화면이 멈칫해요(37개에 52ms).
  const MAX_SWEEPS_PER_FRAME = 24;
  // 같은 문장은 한 번만 효과를 보여줘요(돌아가는 배너가 바뀔 때마다 다시 반짝이며 튀지 않게).
  const MAX_REVEALED_MEMORY = 4000;
  // 동시에 보내는 번역 묶음 수. 배경은 같은 문장을 한 번만 보내고 나머지는 기다리게 해요(translator.js inflight).
  const MAX_INFLIGHT = 3;
  const FADE_MS = 880;
  const APPEAR_MS = 100;
  const TRAVEL_MS = 800;
  const SETTLE_MS = 400;
  const WIPER_MS = APPEAR_MS + TRAVEL_MS + SETTLE_MS;
  const PASTEL = 'linear-gradient(180deg, #ffc4dd, #e8caff 24%, #b9d9ff 46%, #b7f4e1 70%, #fff0bc)';
  const PRISM = 'linear-gradient(180deg, #ff235b, #ff9a28 18%, #ffe54b 33%, #28f5ad 50%, #26cfff 66%, #7850ff 83%, #ef36e3)';
  // 번역 대기 중에는 얕게 숨 쉬고, 결과는 오로라 와이퍼가 쓸고 지나가요.
  const MOTION_CSS = [
    `.pt-page-translator-dup { visibility: hidden !important; }`,
    `.pt-page-translator-nops::before, .pt-page-translator-nops::after { content: none !important; }`,
    `.${PENDING_LIVE_CLASS} { animation: pt-pending-pulse 1.12s ease-in-out infinite !important; }`,
    '@keyframes pt-pending-pulse {',
    '0%, 100% { opacity: 0.94; filter: drop-shadow(0 0 0 rgba(94, 242, 255, 0)); }',
    '50% { opacity: 0.72; filter: drop-shadow(0 0 3px rgba(94, 242, 255, 0.28)); }',
    '}',
    `.${FADE_CLASS} { animation: pt-translation-reveal ${FADE_MS}ms cubic-bezier(.18, .78, .16, 1) both !important; }`,
    '@keyframes pt-translation-reveal {',
    '0% { opacity: 0.18; filter: blur(2px) drop-shadow(0 0 8px rgba(89, 236, 255, 0.78)); transform: translateY(2px); }',
    '42% { opacity: 0.92; filter: blur(0.35px) drop-shadow(0 0 5px rgba(181, 128, 255, 0.48)); transform: translateY(0); }',
    '100% { opacity: 1; filter: none; transform: none; }',
    '}',
    `.${HOLD_CLASS} { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }`,
    `.${SWEEP_CLASS} { all: initial !important; --pt-progress: 0%; z-index: 2147483646 !important; pointer-events: none !important; mix-blend-mode: normal !important; isolation: isolate !important; overflow: visible !important; text-shadow: none !important; }`,
    `.${SWEEP_CLASS} .pt-prev, .${SWEEP_CLASS} .pt-next, .${SWEEP_CLASS} .pt-afterglow { all: initial !important; position: absolute !important; inset: 0 !important; display: block !important; box-sizing: border-box !important; width: 100% !important; height: 100% !important; margin: 0 !important; padding: 0 !important; border: 0 !important; -webkit-text-fill-color: currentColor !important; }`,
    `.${SWEEP_CLASS} .pt-prev { clip-path: inset(0 0 0 var(--pt-progress)) !important; }`,
    `.${SWEEP_CLASS} .pt-next, .${SWEEP_CLASS} .pt-afterglow { clip-path: inset(0 calc(100% - var(--pt-progress)) 0 0) !important; }`,
    `.${SWEEP_CLASS} .pt-next { mask-image: linear-gradient(90deg, #000 var(--pt-glow-tail), transparent var(--pt-glow-head)) !important; }`,
    `.${SWEEP_CLASS} .pt-afterglow { z-index: 2 !important; color: transparent !important; -webkit-text-fill-color: transparent !important; background: ${PASTEL} !important; background-clip: text !important; -webkit-background-clip: text !important; mask-image: linear-gradient(90deg, transparent var(--pt-glow-tail), #000 var(--pt-glow-head)) !important; opacity: 1 !important; }`,
    `.${SWEEP_CLASS}.pt-sweep-rtl .pt-prev { clip-path: inset(0 var(--pt-progress) 0 0) !important; }`,
    `.${SWEEP_CLASS}.pt-sweep-rtl .pt-next, .${SWEEP_CLASS}.pt-sweep-rtl .pt-afterglow { clip-path: inset(0 0 0 calc(100% - var(--pt-progress))) !important; }`,
    `.${SWEEP_CLASS}.pt-sweep-rtl .pt-afterglow { mask-image: linear-gradient(270deg, transparent var(--pt-glow-tail), #000 var(--pt-glow-head)) !important; }`,
    `.${SWEEP_CLASS}.pt-sweep-rtl .pt-next { mask-image: linear-gradient(270deg, #000 var(--pt-glow-tail), transparent var(--pt-glow-head)) !important; }`,
    `.${SWEEP_CLASS} .${EDGE_CLASS} { position: absolute !important; z-index: 3 !important; top: -5px !important; bottom: -5px !important; left: var(--pt-progress) !important; width: 5px !important; margin-left: -2.5px !important; border-radius: 3px !important; pointer-events: none !important; background: linear-gradient(180deg, #ff235b, #ff9a28 18%, #ffe54b 33%, #28f5ad 50%, #26cfff 66%, #7850ff 83%, #ef36e3) !important; box-shadow: 0 0 4px #fff, 0 0 10px #8fe6ff, 0 0 22px #a874ffcc, 0 0 40px #ff5fd380 !important; opacity: var(--pt-beam-opacity, 0) !important; }`,
    `.${SWEEP_CLASS}.pt-sweep-rtl .${EDGE_CLASS} { left: auto !important; right: var(--pt-progress) !important; margin-left: 0 !important; margin-right: -2.5px !important; }`,
    '@media (prefers-reduced-motion: reduce) {',
    `.${PENDING_CLASS} { animation: none !important; opacity: 0.74 !important; }`,
    `.${FADE_CLASS} { animation: none !important; opacity: 1 !important; filter: none !important; }`,
    `.${SWEEP_CLASS} { display: none !important; }`,
    '}',
  ].join('');
  const MAX_ITEMS = 24;
  // 번역을 켠 직후 첫 몇 묶음은 작게(6줄) 나눠 한꺼번에 보내요. AI가 짧은 답을 빨리 끝내서 첫 화면이 바로 바뀌어요.
  const FIRST_ITEMS = 6;
  const SKIPPABLE_CODES = new Set(['BAD_RESPONSE', 'INCOMPLETE_TRANSLATION']);
  const FIRST_BATCHES = 5;
  const MAX_CHARS = 4000;
  // 화면 근처가 끝나면 나머지 페이지도 위에서부터 번역해요. 끝없이 긴 페이지에서 요금이 커지지 않게 글자 수를 제한하고,
  // 넘으면 예전처럼 화면에 가까워질 때 번역해요.
  const PAGE_MAX_CHARS = 100000;
  const PAGE_INFLIGHT = 2;
  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'TEXTAREA', 'INPUT', 'SELECT',
    'OPTION', 'OPTGROUP', 'KBD', 'SAMP', 'TEMPLATE', 'SVG', 'MATH', 'CANVAS',
    'IFRAME', 'OBJECT', 'EMBED', 'HEAD', 'TITLE', 'META', 'LINK', 'VAR',
    'NOFRAMES', 'XMP', 'PLAINTEXT',
  ]);
  const BLOCK_TAGS = new Set([
    'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT', 'FIELDSET',
    'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'HEADER', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TD', 'TH', 'UL',
  ]);

  function splitWhitespace(value) {
    const match = String(value ?? '').match(/^(\s*)([\s\S]*?)(\s*)$/);
    return { lead: match[1], core: match[2], trail: match[3] };
  }

  function hasHardBreak(value) {
    return /[\r\n\u2028\u2029]/.test(String(value ?? ''));
  }

  // 모델이 넣은 줄바꿈만 공백으로 바꾼다. 원문의 줄바꿈은 남겨 둔다.
  function flattenHardBreaks(value) {
    return String(value ?? '').replace(/[ \t]*[\r\n\u2028\u2029]+[ \t]*/g, ' ');
  }

  function lineClampOf(style) {
    if (!style) return 0;
    const raw = style.webkitLineClamp ?? style.lineClamp ?? style['-webkit-line-clamp'];
    if (raw == null || raw === 'none' || raw === '') return 0;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function overflowClips(style) {
    if (!style) return false;
    return [style.overflow, style.overflowX, style.overflowY].some((value) => value === 'hidden' || value === 'clip');
  }

  function pixelLength(value) {
    const match = /^(\d+(?:\.\d+)?)px$/.exec(String(value || '').trim());
    return match ? Number(match[1]) : 0;
  }

  // single: 말줄임 한 줄. grow: 고정 높이·줄바꿈 금지로 번역이 잘리는 말풍선. clamp: 2줄 이상. flow: 문단.
  function textLineMode(style) {
    if (!style) return 'flow';
    const clamp = lineClampOf(style);
    if (clamp === 1) return 'single';
    if (clamp > 1) return 'clamp';
    const clips = overflowClips(style);
    const ellipsis = style.textOverflow === 'ellipsis';
    const whiteSpace = String(style.whiteSpace || '');
    const fixed = pixelLength(style.height) >= 16 || (pixelLength(style.maxHeight) >= 16 && pixelLength(style.maxHeight) <= 800);
    if (clips && !ellipsis && (fixed || whiteSpace === 'nowrap' || whiteSpace === 'pre')) return 'grow';
    if (whiteSpace === 'nowrap' || whiteSpace === 'pre') return 'single';
    if (ellipsis && clips) return 'single';
    return 'flow';
  }

  // 한 줄·말풍선은 줄바꿈을 없애 칸 안에서 흐르게 한다. 문단은 원문에 줄바꿈이 없을 때만 없앤다.
  function fitTranslation(sourceCore, translated, mode) {
    const text = String(translated ?? '');
    if (mode === 'single' || mode === 'grow' || !hasHardBreak(sourceCore)) return flattenHardBreaks(text);
    return text;
  }

  // 번역이 길어도 원래 칸 너비 안에서 말줄임이 되도록, 글자 상자보다 칸이 넓으면 칸을 쓴다.
  function slotRect(glyph, elementRect, mode) {
    if (!glyph) {
      if ((mode === 'single' || mode === 'clamp') && elementRect) return elementRect;
      return null;
    }
    if ((mode !== 'single' && mode !== 'clamp') || !elementRect) return glyph;
    const right = elementRect.left + elementRect.width;
    const width = Math.max(glyph.width, right - glyph.left);
    const height = mode === 'clamp' ? Math.max(glyph.height, elementRect.height) : glyph.height;
    return {
      left: glyph.left,
      top: glyph.top,
      width: Math.max(width, 1),
      height: Math.max(height, 1),
    };
  }

  function isTranslatable(core) {
    if (!core || core.length > 20000) return false;
    return /\p{L}/u.test(core);
  }

  function scriptCounts(text) {
    const count = (re) => (String(text || '').match(re) || []).length;
    return {
      hangul: count(/\p{Script=Hangul}/gu),
      han: count(/\p{Script=Han}/gu),
      kana: count(/\p{Script=Hiragana}/gu) + count(/\p{Script=Katakana}/gu),
      cyrillic: count(/\p{Script=Cyrillic}/gu),
      thai: count(/\p{Script=Thai}/gu),
    };
  }

  // 글자 체계가 목표 언어와 같으면 번역하지 않는다.
  // 영어·프랑스어처럼 로마자를 쓰는 언어는 서로 구분하지 않으므로 여기서 건너뛰지 않는다.
  function isAlreadyTargetLanguage(text, language) {
    // A target-language fragment does not make a mixed-language sentence
    // translated. Ignore protected addresses before checking foreign words.
    const prose = String(text || '').replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '');
    if (/\p{Script=Latin}/u.test(prose)) return false;
    const counts = scriptCounts(text);
    const letters = counts.hangul + counts.han + counts.kana + counts.cyrillic + counts.thai;
    if (!letters) return false;
    const code = String(language || 'ko').toLowerCase();
    const mostly = (n) => n / letters >= 0.8;
    if (code === 'ko') return mostly(counts.hangul) && counts.han + counts.kana === 0;
    if (code === 'ja') return counts.kana > 0 && mostly(counts.kana + counts.han) && counts.hangul === 0;
    if (code === 'zh' || code === 'zh-cn' || code === 'zh-tw') return mostly(counts.han) && counts.hangul + counts.kana === 0;
    if (code === 'ru') return mostly(counts.cyrillic);
    if (code === 'th') return mostly(counts.thai);
    return false;
  }

  function isSkipElement(element) {
    if (!element || element.nodeType !== 1) return false;
    if (element.id === HOST_ID || element.id === STYLE_ID) return true;
    if (classHas(element, SWEEP_CLASS) || classHas(element, BEAM_CLASS) || classHas(element, 'pt-page-translator-probe')) return true;
    const tag = String(element.tagName || '').toUpperCase();
    if (SKIP_TAGS.has(tag)) return true;
    if (typeof element.getAttribute === 'function' && element.getAttribute('translate') === 'no') return true;
    return false;
  }

  // 입력 중인 칸의 글만 건너뛴다. contenteditable=false 로 박아 둔 보낸 메시지는 번역한다.
  function editableState(element) {
    if (!element || element.nodeType !== 1) return 'inherit';
    const value = element.contentEditable;
    if (value === 'false') return 'off';
    if (value === 'true' || value === 'plaintext-only') return 'on';
    if ((value == null || value === '') && element.isContentEditable) return 'on';
    return 'inherit';
  }

  function inLiveEditor(element) {
    let node = element;
    while (node && node.nodeType === 1) {
      const state = editableState(node);
      if (state === 'off') return false;
      if (state === 'on') return true;
      node = node.parentElement;
    }
    return false;
  }

  function shouldSkipText(node) {
    const parent = node && node.parentElement;
    if (!parent) return true;
    if (inLiveEditor(parent)) return true;
    let element = parent;
    while (element) {
      if (isSkipElement(element)) return true;
      element = element.parentElement;
    }
    return false;
  }

  // iframe 글자는 부모 문서에 없다. 그 창이 생겼는지만 보고, 번역은 그 창 문서에서 따로 켠다.
  function frameHostAdded(node) {
    if (!node || node.nodeType !== 1) return false;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag === 'IFRAME' || tag === 'FRAME') return true;
    if (typeof node.querySelector !== 'function') return false;
    try {
      return Boolean(node.querySelector('iframe, frame'));
    } catch {
      return false;
    }
  }

  function defaultIsNearViewport(element) {
    if (!element || typeof element.getBoundingClientRect !== 'function') return false;
    const rect = element.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return false;
    const height = globalThis.innerHeight || 800;
    const width = globalThis.innerWidth || 1200;
    const margin = Math.max(height * 1.5, 600);
    return rect.bottom >= -margin
      && rect.top <= height + margin
      && rect.right >= -margin
      && rect.left <= width + margin;
  }

  function connected(node) {
    if (typeof node.isConnected === 'boolean') return node.isConnected;
    return true;
  }

  function classHas(element, name) {
    if (!element) return false;
    if (element.classList && element.classList.contains(name)) return true;
    const className = element.className;
    return typeof className === 'string' && className.split(/\s+/).includes(name);
  }

  function clamp01(value) {
    const n = Number(value);
    if (!(n > 0)) return 0;
    if (n > 1) return 1;
    return n;
  }

  function easeInOut(value) {
    const t = clamp01(value);
    return t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
  }

  // One vertical pass. `at` is the moment the line reaches the box center.
  // lineStart sits before the first box so progress is 0 at t = 0, and
  // lineEnd sits after the last box so progress is 1 at t = 1.
  function planWiperOrder(nodes, direction) {
    const dir = direction === 'up' ? 'up' : 'down';
    const boxes = [];
    for (const node of nodes || []) {
      const top = Number(node.top) || 0;
      const height = Math.max(Number(node.height) || 0, 1);
      boxes.push({ id: node.id, top, height, mid: top + height / 2 });
    }
    if (!boxes.length) {
      return {
        direction: dir,
        from: 0,
        to: 0,
        span: 1,
        anchorMin: 0,
        anchorMax: 1,
        lineStart: 0,
        lineEnd: 1,
        order: [],
      };
    }
    let anchorMin = boxes[0].top;
    let anchorMax = boxes[0].top + boxes[0].height;
    for (const box of boxes) {
      if (box.top < anchorMin) anchorMin = box.top;
      const bottom = box.top + box.height;
      if (bottom > anchorMax) anchorMax = bottom;
    }
    const span = Math.max(anchorMax - anchorMin, 1);
    const order = boxes.map((box) => {
      const band = Math.min(1, Math.max(box.height / span, 0.04));
      const at = dir === 'up' ? (anchorMax - box.mid) / span : (box.mid - anchorMin) / span;
      return { id: box.id, at: clamp01(at), band, top: box.top, height: box.height };
    });
    order.sort((a, b) => a.at - b.at || String(a.id).localeCompare(String(b.id)));
    let lead = 0.04;
    let tail = 0;
    for (const item of order) {
      lead = Math.max(lead, item.band / 2);
      tail = Math.max(tail, item.at + item.band / 2);
    }
    return {
      direction: dir,
      from: dir === 'up' ? anchorMax : anchorMin,
      to: dir === 'up' ? anchorMin : anchorMax,
      span,
      anchorMin,
      anchorMax,
      lineStart: -lead,
      lineEnd: Math.max(tail, lead),
      order,
    };
  }

  function crossProgress(line, at, band) {
    const width = Math.max(Number(band) || 0, 0.04);
    const start = Number(at) - width / 2;
    return clamp01((Number(line) - start) / width);
  }

  function wiperSpot(plan, top, height) {
    const safeHeight = Math.max(Number(height) || 0, 1);
    const mid = (Number(top) || 0) + safeHeight / 2;
    const span = plan && plan.span ? plan.span : 1;
    const at = plan && plan.direction === 'up'
      ? ((plan.anchorMax || 0) - mid) / span
      : (mid - ((plan && plan.anchorMin) || 0)) / span;
    return {
      at: clamp01(at),
      band: Math.min(1, Math.max(safeHeight / span, 0.04)),
    };
  }

  function lineSample(plan, elapsed, duration) {
    const t = clamp01(elapsed / (duration || 1));
    const eased = easeInOut(t);
    return {
      t,
      eased,
      line: plan.lineStart + (plan.lineEnd - plan.lineStart) * eased,
      y: plan.from + (plan.to - plan.from) * eased,
    };
  }

  function createSession(options) {
    const root = options.root;
    const walkRoot = options.walkRoot || root;
    const sendBatch = options.sendBatch;
    const onStatus = options.onStatus || function () {};
    const isNearViewport = options.isNearViewport || defaultIsNearViewport;
    const setTimer = options.setTimer || function (fn, ms) { return setTimeout(fn, ms); };
    const clearTimer = options.clearTimer || clearTimeout;
    const enableBanner = options.enableBanner !== false && typeof document !== 'undefined';
    let prioritizeCursor = Boolean(options.prioritizeCursor);
    let revealAnimation = options.revealAnimation !== false;
    const maxInflight = Math.max(1, Math.min(6, Number(options.maxInflight) || MAX_INFLIGHT));
    let quickBatches = 0;
    const wholePage = options.wholePage === true;
    let pageChars = 0;
    let pageDirty = false;
    let pageCursor = null;
    let wakeFlush = null;
    // 형식 오류로 건너뛴 묶음이 연달아 3번 넘으면 진짜 고장으로 보고 멈춰서 알려요.
    let skipStreak = 0;
    let targetLanguage = typeof options.targetLanguage === 'string' && options.targetLanguage ? options.targetLanguage : 'ko';

    const queue = [];
    const records = new Map();
    const meta = new WeakMap();
    const pendingByElement = new Map();
    const queued = new Set();
    const done = new Set();
    const expectedWrite = new WeakMap();
    const visibility = new WeakMap();

    let started = false;
    let enabled = false;
    let showOriginal = false;
    let pointer = null;
    let rectEpoch = 0;
    let error = null;
    let model = null;
    let pausedForError = false;
    let pumping = false;
    let scheduled = false;
    let rerun = false;
    let idle = Promise.resolve();
    let bannerHost = null;
    let bannerMessage = null;
    let bannerBox = null;
    let progressPill = null;
    let progressLabel = null;
    let progressTimer = null;
    let nearRunning = 0;
    let dismissedError = '';
    let scrollTimer = null;
    const rectCache = new WeakMap();
    const pendingCounts = new WeakMap();
    const decorated = new Set();
    const effectToken = new WeakMap();
    const livePending = new Set();
    const activeJobs = new Set();
    const lineLocks = new WeakMap();
    const ATTR_NAMES = ['placeholder', 'title', 'aria-label'];
    const watchOptions = { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTR_NAMES };
    const attrRecords = new Map();
    const attrInflight = new Map();
    const attrQueued = new Map();
    const attrWait = [];
    let attrTimer = null;
    const revealWait = [];
    let wiper = null;
    let sweepEpoch = 0;
    const revealedOriginals = new Set();
    let revealFrame = 0;
    let repositionFrame = 0;
    let scrollBound = false;
    let mutationLock = 0;
    let frameNotice = null;
    const watchedShadows = new WeakSet();

    const IntersectionObserverCtor = options.IntersectionObserver || globalThis.IntersectionObserver;
    const MutationObserverCtor = options.MutationObserver || globalThis.MutationObserver;
    let intersectionObserver = null;
    if (typeof IntersectionObserverCtor === 'function') {
      intersectionObserver = new IntersectionObserverCtor(onIntersect, {
        root: null,
        rootMargin: '150% 0px 150% 0px',
        threshold: 0,
      });
    }
    let mutationObserver = null;
    if (typeof MutationObserverCtor === 'function') {
      mutationObserver = new MutationObserverCtor(onMutations);
    }

    function getStatus() {
      return {
        started,
        enabled,
        showOriginal,
        done: records.size,
        pending: queue.length,
        pumping,
        busy: started && enabled && !showOriginal && !pausedForError && Boolean(
          pumping || queue.length || attrWait.length || attrInflight.size || revealWait.length || activeJobs.size),
        error,
        model,
      };
    }

    function notify() {
      const status = getStatus();
      renderBanner(status);
      try {
        onStatus(status);
      } catch {
        // The badge update is optional.
      }
    }

    function ensureBanner() {
      if (!enableBanner || (bannerHost && bannerHost.isConnected !== false)) return;
      const host = document.createElement('div');
      host.id = HOST_ID;
      host.setAttribute('translate', 'no');
      host.style.position = 'fixed';
      host.style.zIndex = '2147483646';
      host.style.right = '16px';
      host.style.bottom = '16px';
      host.style.width = 'max-content';
      host.style.maxWidth = 'min(280px, calc(100vw - 24px))';
      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = [
        ':host { all: initial; }',
        '.toast { display: flex; gap: 8px; align-items: flex-start; box-sizing: border-box;',
        'font: 12px/1.4 system-ui, sans-serif; color: #7f1d1d; background: #fff;',
        'border: 1px solid #fecaca; border-radius: 10px; padding: 8px 10px;',
        'box-shadow: 0 4px 14px rgba(0,0,0,.12); max-width: 280px; }',
        '.msg { white-space: pre-wrap; }',
        'button { all: initial; font: 12px/1 system-ui, sans-serif; cursor: pointer; flex-shrink: 0; white-space: nowrap;',
        'color: #7f1d1d; padding: 2px; }',
        // 번역을 켠 순간 위쪽 가운데에 뜨고, 화면 글이 다 되면 오른쪽 아래로 작게 비켜요. 클릭은 막지 않아요.
        '.pill { position: fixed; top: 16px; left: 50%; transform: translateX(-50%); display: flex; gap: 10px; align-items: center;',
        'font: 600 15px/1.3 system-ui, sans-serif; color: #fff; background: rgba(20,22,34,.94); border-radius: 999px; padding: 11px 18px;',
        'box-shadow: 0 6px 24px rgba(0,0,0,.35), 0 0 0 1px rgba(255,255,255,.16); pointer-events: none; white-space: nowrap;',
        'animation: pill-in .18s cubic-bezier(.2,1.5,.4,1); }',
        '.pill.corner { top: auto; left: auto; right: 16px; bottom: 16px; transform: none; font-size: 12px; padding: 7px 12px; gap: 7px; animation: none; }',
        '.ring { box-sizing: border-box; width: 18px; height: 18px; border-radius: 50%; border: 3px solid rgba(255,255,255,.22); border-top-color: #5ef2ff; border-right-color: #b580ff; animation: pill-spin .7s linear infinite; }',
        '.corner .ring { width: 13px; height: 13px; border-width: 2px; }',
        '.pill.done .ring { animation: none; border-color: #28f5ad; background: #28f5ad; }',
        '@keyframes pill-in { from { opacity: .4; scale: .85; } to { opacity: 1; scale: 1; } }',
        '@keyframes pill-spin { to { rotate: 360deg; } }',
        '@media (prefers-reduced-motion: reduce) { .pill, .ring { animation: none; } }',
      ].join('');
      const box = document.createElement('div');
      box.className = 'toast';
      box.setAttribute('role', 'status');
      const message = document.createElement('div');
      message.className = 'msg';
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = '닫기';
      button.addEventListener('click', () => {
        dismissedError = message.textContent || dismissedError;
        box.style.display = 'none';
        syncHost();
      });
      box.style.display = 'none';
      const pill = document.createElement('div');
      pill.className = 'pill';
      pill.setAttribute('role', 'status');
      pill.style.display = 'none';
      const ring = document.createElement('div');
      ring.className = 'ring';
      const label = document.createElement('div');
      pill.append(ring, label);
      box.append(message, button);
      shadow.append(style, box, pill);
      (document.documentElement || document.body).appendChild(host);
      bannerHost = host;
      bannerMessage = message;
      bannerBox = box;
      progressPill = pill;
      progressLabel = label;
    }

    function syncHost() {
      if (!bannerHost) return;
      const visible = bannerBox.style.display !== 'none' || progressPill.style.display !== 'none';
      bannerHost.hidden = !visible;
      bannerHost.style.display = visible ? '' : 'none';
    }

    function paintProgress(text, className) {
      ensureBanner();
      if (!progressPill) return;
      if (progressLabel.textContent !== text) progressLabel.textContent = text;
      if (progressPill.className !== className) progressPill.className = className;
      progressPill.style.display = '';
      syncHost();
    }

    function hideProgress() {
      if (progressTimer != null) clearTimer(progressTimer);
      progressTimer = null;
      if (!progressPill) return;
      progressPill.style.display = 'none';
      syncHost();
    }

    // 번역을 켠 순간 바로 "번역하는 중"을 띄우고 끝날 때까지 지금 하는 일을 보여줘요.
    // 끝난 뒤 스크롤로 새 글이 번역될 때는 다시 띄우지 않아요. 다음에 번역을 켤 때 다시 떠요.
    function beginProgress() {
      if (!enableBanner || options.showProgress !== true) return;
      if (progressTimer != null) clearTimer(progressTimer);
      let quiet = 0;
      paintProgress('번역하는 중…', 'pill');
      const tick = () => {
        progressTimer = null;
        if (!enabled || showOriginal || pausedForError) {
          hideProgress();
          return;
        }
        if (scheduled || getStatus().busy) {
          quiet = 0;
          const near = scheduled || queue.length || nearRunning || revealWait.length || activeJobs.size;
          if (!near) paintProgress('화면은 다 됐어요 · 나머지 번역하는 중…', 'pill corner');
        } else {
          quiet += 1;
          if (quiet >= 2) {
            const corner = progressPill?.className.includes('corner') ? ' corner' : '';
            paintProgress(records.size ? '번역 완료' : '번역할 글이 없어요', `pill done${corner}`);
            progressTimer = setTimer(hideProgress, 1500);
            return;
          }
        }
        progressTimer = setTimer(tick, 300);
      };
      progressTimer = setTimer(tick, 500);
    }

    function renderBanner(status) {
      if (!enableBanner) return;
      const text = status.error || '';
      if (!text || text === dismissedError) {
        if (bannerHost) { bannerBox.style.display = 'none'; syncHost(); }
        return;
      }
      ensureBanner();
      if (!bannerHost) return;
      bannerMessage.textContent = text;
      bannerBox.style.display = '';
      syncHost();
    }

    function ensureMotionStyle() {
      if (typeof document === 'undefined' || !document.getElementById || !document.createElement) return;
      if (document.getElementById(STYLE_ID)) return;
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = MOTION_CSS;
      (document.documentElement || document.head || document.body).appendChild(style);
    }

    function canDecorate(element) {
      if (!element || !element.classList) return false;
      if (element.id === HOST_ID || element.id === STYLE_ID) return false;
      const tag = String(element.tagName || '').toUpperCase();
      return tag !== 'BODY' && tag !== 'HTML' && tag !== 'HEAD';
    }

    function motionReduced() {
      if (options.prefersReducedMotion === true) return true;
      if (options.prefersReducedMotion === false) return false;
      try {
        return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      } catch {
        return false;
      }
    }

    function tooLargeToPulse(element, node) {
      let rect = null;
      if (node && typeof document !== 'undefined' && typeof document.createRange === 'function') {
        try {
          const range = document.createRange();
          if (typeof range.selectNodeContents === 'function') range.selectNodeContents(node);
          rect = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null;
        } catch { /* Use the parent box below. */ }
      }
      if ((!rect || (!rect.width && !rect.height)) && element && typeof element.getBoundingClientRect === 'function') rect = element.getBoundingClientRect();
      if (!rect) return false;
      const width = Number(rect && rect.width) || 0;
      const height = Number(rect && rect.height) || 0;
      if (width <= 0 || height <= 0) return true;
      return width > 640 || height > 120;
    }

    function markPending(element, node) {
      if (!revealAnimation || !canDecorate(element) || !canHold(element) || tooLargeToPulse(element, node)) return;
      ensureMotionStyle();
      const count = pendingCounts.get(element) || 0;
      pendingCounts.set(element, count + 1);
      decorated.add(element);
      effectToken.set(element, {});
      element.classList.remove(FADE_CLASS);
      element.classList.remove(REVEAL_CLASS);
      element.classList.remove(PRISM_CLASS);
      clearCssVar(element, '--pt-ink');
      element.classList.add(PENDING_CLASS);
      if (livePending.size < MAX_LIVE_PENDING) {
        element.classList.add(PENDING_LIVE_CLASS);
        livePending.add(element);
      }
    }

    function promoteLivePending() {
      if (livePending.size >= MAX_LIVE_PENDING) return;
      for (const element of decorated) {
        if (livePending.size >= MAX_LIVE_PENDING) break;
        if (!pendingCounts.has(element) || livePending.has(element) || !element.classList) continue;
        element.classList.add(PENDING_LIVE_CLASS);
        livePending.add(element);
      }
    }

    function scheduleEffectClear(element) {
      const token = {};
      effectToken.set(element, token);
      setTimer(() => {
        if (effectToken.get(element) !== token || pendingCounts.has(element)) return;
        if (element.classList) {
          element.classList.remove(FADE_CLASS);
          element.classList.remove(REVEAL_CLASS);
        }
        decorated.delete(element);
      }, FADE_MS + 160);
    }

    function clearPending(element, effect) {
      if (!element || !pendingCounts.has(element)) return;
      const next = pendingCounts.get(element) - 1;
      if (next > 0) {
        pendingCounts.set(element, next);
        return;
      }
      pendingCounts.delete(element);
      decorated.delete(element);
      if (!element.classList) return;
      element.classList.remove(PENDING_CLASS);
      element.classList.remove(PENDING_LIVE_CLASS);
      livePending.delete(element);
      promoteLivePending();
      if (effect !== 'fade' && effect !== 'reveal') return;
      element.classList.add(effect === 'fade' ? FADE_CLASS : REVEAL_CLASS);
      decorated.add(element);
      scheduleEffectClear(element);
    }

    function readDirection(element) {
      try {
        if (typeof getComputedStyle === 'function') {
          const computed = getComputedStyle(element);
          if (computed && computed.direction === 'rtl') return 'rtl';
        }
      } catch {
        // The sweep still runs left to right when direction cannot be read.
      }
      if (element && element.dir === 'rtl') return 'rtl';
      if (element && typeof element.getAttribute === 'function' && element.getAttribute('dir') === 'rtl') return 'rtl';
      return 'ltr';
    }

    function computedStyle(element) {
      try {
        return typeof getComputedStyle === 'function' ? getComputedStyle(element) : null;
      } catch {
        return null;
      }
    }

    function inlineStyleValue(style, name) {
      if (!style) return '';
      if (typeof style.getPropertyValue === 'function') return style.getPropertyValue(name) || '';
      if (style[name]) return String(style[name]);
      return '';
    }

    function setStyleProp(style, name, value) {
      if (!style) return;
      if (typeof style.setProperty === 'function') style.setProperty(name, value);
      else style[name] = value;
    }

    function setImportantStyle(element, name, value) {
      if (!element || !element.style) return;
      if (typeof element.style.setProperty === 'function') element.style.setProperty(name, value, 'important');
      else element.style[name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value;
    }

    function removeStyleProp(style, name) {
      if (!style) return;
      if (typeof style.removeProperty === 'function') style.removeProperty(name);
      else delete style[name];
    }

    function isInlineBox(style, element) {
      const display = String((style && style.display) || '');
      if (display) return display === 'inline' || display === 'contents';
      const tag = String((element && element.tagName) || '').toUpperCase();
      return !BLOCK_TAGS.has(tag);
    }

    function flexLike(style) {
      const display = String((style && style.display) || '');
      return display === 'flex' || display === 'inline-flex' || display === 'grid' || display === 'inline-grid';
    }

    // 글자가 들어 있는 한 줄·말줄임 칸을 찾는다. 문단은 건드리지 않고, 플렉스 줄 전체도 잠그지 않는다.
    function findLineBox(start) {
      if (!start || start.nodeType !== 1) return null;
      let chosen = null;
      let node = start;
      for (let depth = 0; depth < 4 && node && node.nodeType === 1; depth += 1) {
        const tag = String(node.tagName || '').toUpperCase();
        if (tag === 'BODY' || tag === 'HTML') break;
        const style = computedStyle(node);
        const mode = textLineMode(style);
        const inline = isInlineBox(style, node);
        if (mode !== 'flow') {
          chosen = { element: node, mode, style };
          if (!inline) break;
        } else if (!inline) {
          break;
        }
        const parent = node.parentElement;
        if (!parent || parent.nodeType !== 1) break;
        if (flexLike(computedStyle(parent))) break;
        node = parent;
      }
      return chosen;
    }

    function lockKind(style, mode, element) {
      if (!style || mode === 'flow') return 'flow';
      const display = String(style.display || '');
      if (mode === 'clamp' || lineClampOf(style) > 0 || display.includes('webkit-box')) {
        return 'clamp';
      }
      if (mode === 'grow') {
        const parent = element?.parentElement && computedStyle(element.parentElement);
        const fixedRow = parent && flexLike(parent) && !String(parent.flexDirection || 'row').startsWith('column') && parent.flexWrap !== 'wrap';
        return isInlineBox(style, element) || display === 'inline-block' || flexLike(style) || /^(A|LI|BUTTON)$/.test(element?.tagName || '') || fixedRow ? 'single' : 'grow';
      }
      if (mode === 'single') return 'single';
      return 'flow';
    }

    function paintLineLock(element, style, mode) {
      if (!element || !element.style) return;
      const kind = lockKind(style, mode, element);
      if (kind === 'flow') return;
      const owned = new Set(lineLocks.get(element) || []);
      const desired = [['min-width', '0']];
      const maxWidth = style && style.maxWidth;
      if (!maxWidth || maxWidth === 'none') desired.push(['max-width', '100%']);
      if (kind === 'grow') {
        desired.push(
          ['white-space', 'normal'],
          ['overflow-wrap', 'anywhere'],
          ['overflow-x', 'hidden'],
          ['overflow-y', 'hidden'],
          ['height', 'auto'],
          ['max-height', 'none'],
          ['text-overflow', 'clip'],
          ['-webkit-line-clamp', 'unset'],
          ['line-clamp', 'unset'],
        );
        if ((mode === 'clamp' || lineClampOf(style) > 0 || String(style.display || '').includes('webkit-box'))
          && String(style.display || '').includes('webkit-box')) desired.push(['display', 'block']);
      } else if (kind === 'single') {
        desired.push(['white-space', 'nowrap'], ['overflow', 'hidden'], ['text-overflow', 'ellipsis']);
        if (isInlineBox(style, element) && !inlineStyleValue(element.style, 'display')) {
          desired.push(['display', 'inline-block']);
        }
      }
      for (const [name, value] of desired) {
        if (!owned.has(name) && inlineStyleValue(element.style, name)) continue;
        setStyleProp(element.style, name, value);
        owned.add(name);
      }
      lineLocks.set(element, [...owned]);
    }

    function clearLineLock(element) {
      const owned = element && lineLocks.get(element);
      if (!owned) return;
      for (const name of owned) removeStyleProp(element.style, name);
      lineLocks.delete(element);
    }

    function boxStillTranslated(element) {
      if (!element) return false;
      const stack = [element];
      while (stack.length) {
        const current = stack.pop();
        for (const child of current.childNodes || []) {
          if (child.nodeType === 3) {
            const record = records.get(child);
            if (record && child.nodeValue === record.translated && record.translated !== record.original) return true;
          } else if (child.nodeType === 1) stack.push(child);
        }
      }
      return false;
    }

    function syncLineLock(node) {
      try {
        if (!node) return;
        const record = records.get(node);
        const showing = Boolean(record && node.nodeValue === record.translated && record.translated !== record.original);
        const box = findLineBox(node.parentElement);
        if (!box) return;
        if (showing) paintLineLock(box.element, box.style, box.mode);
        else if (!boxStillTranslated(box.element)) clearLineLock(box.element);
      } catch {
        // 칸을 맞추지 못해도 번역 글 자체는 남겨 둔다.
      }
    }

    function measureLine(job) {
      const glyph = readRect(job.node);
      return {
        job,
        // Recreate the actual layout box, not the union of the ink rectangles.
        // Ink bounds lose padding, line-height, alignment and the available wrap width.
        rect: normalizeRect(job.element.getBoundingClientRect()),
        glyph,
        rtl: readDirection(job.element) === 'rtl',
        style: computedStyle(job.element),
        hold: canHold(job.element),
      };
    }

    function rectForJob(job) {
      return normalizeRect(job.element.getBoundingClientRect());
    }

    function nowMs() {
      if (typeof options.now === 'function') return options.now();
      if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now();
      return Date.now();
    }

    function requestFrame(fn) {
      const raf = options.requestAnimationFrame || globalThis.requestAnimationFrame;
      if (typeof raf === 'function') return raf(fn);
      return setTimer(() => fn(nowMs()), 16);
    }

    function lockMutations(fn) {
      mutationLock += 1;
      try {
        return fn();
      } finally {
        mutationLock -= 1;
      }
    }

    function isOwnNode(node) {
      for (let element = node; element && element.nodeType === 1; element = element.parentElement) {
        if (element.id === HOST_ID || element.id === STYLE_ID
          || classHas(element, SWEEP_CLASS) || classHas(element, BEAM_CLASS)) return true;
      }
      return false;
    }

    function canAnimate() {
      return Boolean(revealAnimation)
        && !motionReduced()
        && typeof document !== 'undefined'
        && typeof document.createElement === 'function';
    }

    function canHold(element) {
      if (!element || !element.classList || !element.childNodes) return false;
      for (const child of element.childNodes) {
        if (child.nodeType === 1) return false;
      }
      return true;
    }

    function normalizeRect(rect) {
      if (!rect) return null;
      const width = Number(rect.width) || 0;
      const height = Number(rect.height) || 0;
      if (width <= 0 && height <= 0) return null;
      return {
        left: Number(rect.left) || 0,
        top: Number(rect.top) || 0,
        width: Math.max(width, 1),
        height: Math.max(height, 1),
      };
    }

    // One layout read per text node. Glyph binary-search reflowed the page
    // between every write, which is what made cells flicker on a dense list.
    function readRect(node) {
      if (typeof options.measureRect === 'function') {
        const measured = normalizeRect(options.measureRect(node));
        if (measured) return measured;
      }
      try {
        if (typeof document !== 'undefined' && typeof document.createRange === 'function') {
          const range = document.createRange();
          const length = String(node && node.nodeValue || '').length;
          if (typeof range.selectNodeContents === 'function') range.selectNodeContents(node);
          else if (length && typeof range.setStart === 'function') {
            range.setStart(node, 0);
            range.setEnd(node, length);
          }
          const rect = typeof range.getBoundingClientRect === 'function'
            ? range.getBoundingClientRect()
            : null;
          const normalized = normalizeRect(rect);
          if (normalized) return normalized;
        }
      } catch {
        // Fall through to the parent box.
      }
      const element = node && node.parentElement;
      if (element && typeof element.getBoundingClientRect === 'function') {
        return normalizeRect(element.getBoundingClientRect());
      }
      return null;
    }

    function setCssVar(node, name, value) {
      if (!node || !node.style) return;
      if (typeof node.style.setProperty === 'function') node.style.setProperty(name, value);
      else node.style[name] = value;
    }

    function clearCssVar(node, name) {
      if (!node || !node.style) return;
      if (typeof node.style.removeProperty === 'function') node.style.removeProperty(name);
      else delete node.style[name];
    }

    function placeBox(node, rect) {
      if (!node || !node.style || !rect) return;
      setImportantStyle(node, 'position', 'fixed');
      setImportantStyle(node, 'left', `${rect.left}px`);
      setImportantStyle(node, 'top', `${rect.top}px`);
      setImportantStyle(node, 'width', `${Math.max(1, rect.width)}px`);
      setImportantStyle(node, 'height', `${Math.max(1, rect.height)}px`);
    }

    function copyTextStyle(node, computed, rtl) {
      if (!node || !node.style || !computed) return;
      // computed.font is empty for e.g. tabular numerals/variable fonts. Copy the
      // longhands too, or the overlay silently falls back to the browser's 16px font.
      if (computed.font) setImportantStyle(node, 'font', computed.font);
      for (const name of ['font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch',
        'font-variant', 'font-feature-settings', 'font-variation-settings', 'font-kerning',
        'font-optical-sizing', 'font-size-adjust', 'font-synthesis', 'letter-spacing', 'word-spacing',
        'color', 'line-height', 'white-space', 'word-break', 'overflow-wrap', 'text-align',
        'text-indent', 'text-transform', 'text-decoration', 'text-shadow', 'tab-size',
        'text-rendering', '-webkit-text-fill-color', '-webkit-text-stroke-width', '-webkit-text-stroke-color',
        'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
        'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
        'overflow-x', 'overflow-y', 'text-overflow', '-webkit-line-clamp', '-webkit-box-orient',
        'align-items', 'justify-content', 'align-content']) {
        const value = typeof computed.getPropertyValue === 'function' ? computed.getPropertyValue(name)
          : computed[name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())];
        if (value) setImportantStyle(node, name, value);
      }
      setImportantStyle(node, 'border-style', 'solid');
      setImportantStyle(node, 'border-color', 'transparent');
      setImportantStyle(node, 'direction', rtl ? 'rtl' : 'ltr');
      if (isInlineBox(computed)) {
        setImportantStyle(node, 'white-space', 'pre');
        setImportantStyle(node, 'text-align', 'start');
        setImportantStyle(node, 'text-indent', '0');
      } else if (flexLike(computed) || String(computed.display || '').includes('webkit-box')) {
        setImportantStyle(node, 'display', computed.display);
      }
    }

    function visualParent(element) {
      return element.parentElement || element.getRootNode?.().host || null;
    }

    function preciseLayout(element) {
      // A fixed rectangle cannot represent rotated/scaled/vertical text or a
      // fragmented inline run. Show native translated text in those cases.
      if (typeof document?.createRange !== 'function') return true;
      const style = computedStyle(element);
      if (isInlineBox(style, element)) {
        const range = document.createRange(); range.selectNodeContents(element);
        if (typeof range.getClientRects === 'function' && range.getClientRects().length > 1) return false;
      }
      for (let parent = element; parent; parent = visualParent(parent)) {
        const s = computedStyle(parent);
        if (!s) continue;
        if (s.transform && s.transform !== 'none' || s.perspective && s.perspective !== 'none'
          || s.rotate && s.rotate !== 'none' || s.scale && s.scale !== 'none'
          || s.zoom && s.zoom !== '1' && s.zoom !== 'normal'
          || s.writingMode && s.writingMode !== 'horizontal-tb') return false;
      }
      return true;
    }

    function clipBox(job, rect) {
      if (typeof window === 'undefined') return;
      let left = 0, top = 0, right = window.innerWidth, bottom = window.innerHeight;
      for (let parent = visualParent(job.element); parent; parent = visualParent(parent)) {
        const s = computedStyle(parent);
        if (!s) continue;
        const clips = value => /^(hidden|clip|scroll|auto)$/.test(value || '');
        const x = clips(s.overflowX), y = clips(s.overflowY);
        if (!x && !y) continue;
        const r = parent.getBoundingClientRect();
        if (x) {left = Math.max(left, r.left + parent.clientLeft); right = Math.min(right, r.left + parent.clientLeft + parent.clientWidth);}
        if (y) {top = Math.max(top, r.top + parent.clientTop); bottom = Math.min(bottom, r.top + parent.clientTop + parent.clientHeight);}
      }
      setImportantStyle(job.box, 'clip-path', `inset(${Math.max(0, top - rect.top)}px ${Math.max(0, rect.left + rect.width - right)}px ${Math.max(0, rect.top + rect.height - bottom)}px ${Math.max(0, left - rect.left)}px)`);
    }

    function alignPainted(job, glyph) {
      if (!glyph || typeof document?.createRange !== 'function') return;
      const range = document.createRange(); range.selectNodeContents(job.box.children[1]);
      const actual = range.getBoundingClientRect();
      if (Math.abs(actual.width - glyph.width) > 1 || Math.abs(actual.height - glyph.height) > 1) {
        releaseJob(job, true);
        return;
      }
      const dx = glyph.left - actual.left, dy = glyph.top - actual.top;
      // The line box and the glyph box have different ascents/descents. Let the
      // browser shape the text, then align its ink without guessing a baseline.
      for (const layer of [job.box.children[0], job.box.children[1], job.box.children[2]]) {
        setImportantStyle(layer, 'transform', `translate(${dx}px, ${dy}px)`);
      }
    }

    function appendText(node, value) {
      const text = String(value ?? '');
      if (typeof document !== 'undefined' && typeof document.createTextNode === 'function') {
        node.appendChild(document.createTextNode(text));
      } else {
        node.textContent = text;
      }
    }

    function mountNode(node) {
      const parent = document.documentElement || document.body;
      if (parent && parent.appendChild) parent.appendChild(node);
    }

    function removeNode(node) {
      if (!node) return;
      if (node.parentNode && node.parentNode.removeChild) node.parentNode.removeChild(node);
      else if (typeof node.remove === 'function') node.remove();
    }

    function bindSweepScroll() {
      if (scrollBound || typeof document === 'undefined' || !document.addEventListener) return;
      scrollBound = true;
      document.addEventListener('scroll', repositionSweeps, true);
      const exposeNativeText = () => {for (const job of [...activeJobs]) releaseJob(job, true);};
      if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', exposeNativeText);
      document.fonts?.addEventListener('loadingdone', exposeNativeText);
    }

    function repositionSweeps() {
      if (!activeJobs.size || repositionFrame) return;
      repositionFrame = requestFrame(() => {
        repositionFrame = 0;
        refreshJobs(activeJobs);
      });
    }

    function refreshJobs(jobs) {
      // Read the bounded set before writing. Lazy images, later translation
      // batches and SPA updates can move text even without scrolling/resizing.
      const rows = [];
      for (const job of jobs) if (!job.settled) rows.push({job, rect: connected(job.node) ? rectForJob(job) : null});
      for (const {job, rect} of rows) {
        if (!rect || job.node.nodeValue !== job.target) releaseJob(job, false);
        else if (Math.abs(rect.width - job.rect.width) > .5 || Math.abs(rect.height - job.rect.height) > .5) releaseJob(job, true);
        else if (rect.left !== job.rect.left || rect.top !== job.rect.top) {
          placeBox(job.box, rect); clipBox(job, rect); job.rect = rect;
        }
      }
    }

    function setProgress(job, value) {
      const next = Math.round(clamp01(value) * 1000) / 1000;
      const width = job.inkWidth ?? 1, start = job.inkStart || 0;
      if (job.shown !== next) {
        job.shown = next;
        setCssVar(job.box, '--pt-progress', `${(start + next * width) * 100}%`);
      }
      const head = start * 100 + (job.glowHead == null ? next * 100 : job.glowHead) * width;
      if (job.lastGlowHead !== head) {
        job.lastGlowHead = head;
        setCssVar(job.box, '--pt-glow-head', `${head}%`);
        setCssVar(job.box, '--pt-glow-tail', `${head - 45 * width}%`);
      }
      const opacity = job.beamOpacity == null ? 1 : job.beamOpacity;
      if (job.lastBeamOpacity !== opacity) {
        job.lastBeamOpacity = opacity;
        setCssVar(job.box, '--pt-beam-opacity', String(opacity));
      }
    }

    function paintBox(row, spot) {
      const job = row.job;
      try {
        ensureMotionStyle();
        const box = document.createElement('div');
        box.className = row.rtl ? `${SWEEP_CLASS} pt-sweep-rtl` : SWEEP_CLASS;
        box.setAttribute('translate', 'no');
        box.setAttribute('aria-hidden', 'true');
        placeBox(box, row.rect);
        const prev = document.createElement('div');
        prev.className = 'pt-prev';
        const next = document.createElement('div');
        next.className = 'pt-next';
        copyTextStyle(prev, row.style, row.rtl);
        copyTextStyle(next, row.style, row.rtl);
        appendText(prev, job.original);
        appendText(next, job.target);
        const glow = document.createElement('div');
        glow.className = 'pt-afterglow';
        copyTextStyle(glow, row.style, row.rtl);
        setImportantStyle(glow, 'color', 'transparent');
        setImportantStyle(glow, '-webkit-text-fill-color', 'transparent');
        setImportantStyle(glow, 'text-shadow', 'none');
        setImportantStyle(glow, 'background-image', PASTEL);
        appendText(glow, job.target);
        const edge = document.createElement('div');
        edge.className = EDGE_CLASS;
        setImportantStyle(edge, 'background-image', PRISM);
        if (row.glyph) {
          setImportantStyle(edge, 'top', `${row.glyph.top - row.rect.top - 3}px`);
          setImportantStyle(edge, 'height', `${row.glyph.height + 6}px`);
          setImportantStyle(edge, 'bottom', 'auto');
        }
        box.appendChild(prev);
        box.appendChild(next);
        box.appendChild(glow);
        box.appendChild(edge);
        mountNode(box);
        clearPending(job.element, 'reveal');
        const painted = {
          node: job.node,
          slot: job.slot,
          element: job.element,
          target: job.target,
          original: job.original,
          translated: job.translated,
          box,
          rect: row.rect,
          glyph: row.glyph,
          inkStart: row.glyph ? Math.max(0, row.rtl ? row.rect.left + row.rect.width - row.glyph.left - row.glyph.width : row.glyph.left - row.rect.left) / row.rect.width : 0,
          inkWidth: row.glyph ? Math.min(row.glyph.width, row.rect.width) / row.rect.width : 1,
          at: spot.at,
          band: spot.band,
          epoch: job.epoch,
          shown: null,
          settled: false,
        };
        clipBox(painted, row.rect);
        if (row.hold) {
          if (job.element.style) painted.hiddenProps = ['-webkit-text-fill-color', 'text-shadow'].map(name => ({name,
            value: inlineStyleValue(job.element.style, name), priority: job.element.style.getPropertyPriority?.(name) || ''}));
          job.element.classList.add(HOLD_CLASS);
          setImportantStyle(job.element, '-webkit-text-fill-color', 'transparent');
          setImportantStyle(job.element, 'text-shadow', 'none');
        }
        activeJobs.add(painted);
        return painted;
      } catch {
        writeNode(job.node, job.target);
        clearPending(job.element, false);
        if (job.element && job.element.classList) job.element.classList.remove(HOLD_CLASS);
        unwrapSlot(job);
        return null;
      }
    }

    function unwrapSlot(job) {
      const slot = job.slot;
      if (slot && slot.parentNode && job.node.parentNode === slot && slot.childNodes.length === 1) {
        slot.parentNode.replaceChild(job.node, slot);
      }
    }

    function releaseJob(job, commit) {
      if (!job || job.settled) return;
      job.settled = true;
      activeJobs.delete(job);

      if (commit && job.epoch === sweepEpoch && connected(job.node)) {
        const current = job.node.nodeValue;
        const known = current === job.original
          || current === job.translated
          || expectedWrite.get(job.node) === current;
        if (known) {
          writeNode(job.node, job.target);

        }
      }
      if (job.element && job.element.classList) {
        job.element.classList.remove(HOLD_CLASS);
        job.element.classList.remove(REVEAL_CLASS);
        if (!pendingCounts.has(job.element)) decorated.delete(job.element);
      }
      for (const saved of job.hiddenProps || []) {
        const style = job.element.style, expected = saved.name === 'text-shadow' ? 'none' : 'transparent';
        if (inlineStyleValue(style, saved.name) !== expected) continue;
        if (saved.value) style.setProperty(saved.name, saved.value, saved.priority);
        else removeStyleProp(style, saved.name);
      }
      removeNode(job.box);
      unwrapSlot(job);

    }

    // Native translated layout is already reserved. Removing the overlay must
    // only expose that same text, never reflow the page at the end of the pass.
    function finishPass(pass, commit) {
      if (!pass || pass.settled) return;
      pass.settled = true;
      if (pass.doneTimer != null) clearTimer(pass.doneTimer);
      lockMutations(() => {
        for (const job of pass.jobs || []) releaseJob(job, commit);
      });
      if (commit && revealWait.length && enabled && pass.epoch === sweepEpoch) scheduleReveal();
      notify();
    }

    function startClock(pass, duration, step) {
      pass.startedAt = nowMs();
      pass.raf = requestFrame(step);
      pass.doneTimer = setTimer(() => step(pass.startedAt + duration), duration);
    }

    function beginWiper(rows) {
      const jobs = [];
      for (const row of rows) {
        const painted = paintBox(row, { at: 0, band: 1 });
        if (painted) jobs.push(painted);
      }
      if (!jobs.length) return;
      for (const job of jobs) alignPainted(job, job.glyph);
      const pass = {
        epoch: sweepEpoch,
        jobs,
        reverse: showOriginal,
        shown: 0,
        settled: false,
      };
      wiper = pass;
      for (const job of jobs) { job.beamOpacity = 0; setProgress(job, 0); }
      bindSweepScroll();
      const step = (time) => {
        if (pass.settled || pass.epoch !== sweepEpoch) return;
        refreshJobs(pass.jobs);
        const sample = lineSample({ lineStart: 0, lineEnd: 1, from: 0, to: 1 }, time - pass.startedAt, WIPER_MS);
        const elapsed = Math.max(0, time - pass.startedAt);
        const travel = clamp01((elapsed - APPEAR_MS) / TRAVEL_MS);
        const progress = easeInOut(travel);
        pass.shown = progress;
        for (const job of pass.jobs) {
          job.glowHead = progress * 100 + clamp01((elapsed - APPEAR_MS - TRAVEL_MS) / SETTLE_MS) * 45;
          job.beamOpacity = elapsed < APPEAR_MS ? elapsed / APPEAR_MS : travel < 1 ? 1 : Math.max(0, 1 - (elapsed - APPEAR_MS - TRAVEL_MS) / 100);
          if (!job.settled) setProgress(job, progress);
        }
        if (sample.t < 1) pass.raf = requestFrame(step);
        else {
          if (wiper === pass) wiper = null;
          finishPass(pass, true);
        }
      };
      startClock(pass, WIPER_MS, step);
    }

    function paintMeasured(measured) {
      const ready = [];
      for (const row of measured) {
        const viewHeight = typeof window !== 'undefined' ? window.innerHeight : 0;
        const viewWidth = typeof window !== 'undefined' ? window.innerWidth : 0;
        const offscreen = row.rect && viewHeight > 0 && viewWidth > 0 && (
          row.rect.top + row.rect.height <= 0 || row.rect.top >= viewHeight
          || row.rect.left + row.rect.width <= 0 || row.rect.left >= viewWidth
          || row.rect.width * row.rect.height > viewHeight * viewWidth / 3);
        if (!row.rect || offscreen || row.job.epoch !== sweepEpoch || !connected(row.job.node)) {
          if (row.job.epoch === sweepEpoch && connected(row.job.node)) {
            writeNode(row.job.node, row.job.target);
          }
          clearPending(row.job.element, false);
          unwrapSlot(row.job);
          continue;
        }
        ready.push(row);
      }
      if (!ready.length) return;
      beginWiper(ready);
    }

    function sweepLimit() {
      return revealWait.length > MAX_ACTIVE_SWEEPS ? Math.min(MAX_BURST_SWEEPS, activeJobs.size + revealWait.length) : MAX_ACTIVE_SWEEPS;
    }

    function drainReveal() {
      const capacity = Math.max(0, Math.min(MAX_SWEEPS_PER_FRAME, sweepLimit() - activeJobs.size));
      if (!capacity) return;
      const batch = revealWait.splice(0, capacity);
      if (!batch.length) return;
      // Commit all final strings first, then measure all of them in that layout.
      // This also accounts for earlier paragraphs moving the later text down.
      lockMutations(() => {
        for (const job of batch) if (job.epoch === sweepEpoch && connected(job.node)) writeNode(job.node, job.target);
      });
      const measured = [];
      for (const job of batch) {
        if (!connected(job.node)) continue;
        if (!preciseLayout(job.element)) {clearPending(job.element, false); unwrapSlot(job); continue;}
        measured.push(measureLine(job));
      }
      lockMutations(() => paintMeasured(measured));
      // Offscreen/unsupported runs can consume a queue slice without creating a
      // pass. Continue draining those slices instead of waiting for a nonexistent timer.
      if (revealWait.length && activeJobs.size < sweepLimit()) scheduleReveal();
      notify();
    }

    function scheduleReveal() {
      if (revealFrame) return;
      const run = () => {
        revealFrame = 0;
        drainReveal();
      };
      const raf = options.requestAnimationFrame || globalThis.requestAnimationFrame;
      if (typeof raf === 'function') {
        revealFrame = raf(run) || 1;
        return;
      }
      revealFrame = 1;
      run();
    }

    function queueReveal(job) {
      if (!enabled || showOriginal || !canAnimate() || !canDecorate(job.element)) return false;
      // Keep overflow in its original language until a prism slot is free.
      // A concurrency limit must never turn the rest of a visible page into an instant swap.
      if (job.original === job.translated) return false;
      // 이 문장은 이미 한 번 효과로 바꿨어요(배너가 돌아와 다시 나타남): 효과 없이 바로 바꿔요.
      if (revealedOriginals.has(job.original)) return false;
      if (!canHold(job.element) || [...job.element.childNodes].filter(node => node.nodeType === 3 && String(node.nodeValue || '').trim()).length !== 1) {
        const parent = job.node.parentNode;
        if (!parent || typeof parent.insertBefore !== 'function') return false;
        const slot = document.createElement('span');
        setImportantStyle(slot, 'all', 'unset');
        setImportantStyle(slot, 'display', 'inline');
        parent.insertBefore(slot, job.node); slot.appendChild(job.node);
        job.slot = slot; job.element = slot;
      }
      // Hiding a text-only parent must never hide a sibling text run.
      if ([...job.element.childNodes].filter(node => node.nodeType === 3 && String(node.nodeValue || '').trim()).length !== 1) return false;
      if (job.target == null) job.target = showOriginal ? job.original : job.translated;
      job.epoch = sweepEpoch;
      if (revealedOriginals.size >= MAX_REVEALED_MEMORY) revealedOriginals.clear();
      revealedOriginals.add(job.original);
      revealWait.push(job);
      scheduleReveal();
      return true;
    }

    function cancelMotion() {
      sweepEpoch += 1;
      for (const job of revealWait) unwrapSlot(job);
      revealWait.length = 0;
      const frame = revealFrame;
      revealFrame = 0;
      const currentWiper = wiper;
      wiper = null;
      finishPass(currentWiper, false);
      for (const job of [...activeJobs]) releaseJob(job, false);
      if (frame && typeof options.cancelAnimationFrame === 'function') {
        try { options.cancelAnimationFrame(frame); } catch { /* already run */ }
      }
    }

    function clearBatchMarks(batch) {
      for (const item of batch) clearPending(item.node && item.node.parentElement, false);
    }

    function clearAllDecorations() {
      cancelMotion();
      livePending.clear();
      for (const element of decorated) {
        pendingCounts.delete(element);
        effectToken.delete(element);
        if (element.classList) {
          element.classList.remove(PENDING_CLASS);
          element.classList.remove(PENDING_LIVE_CLASS);
          element.classList.remove(FADE_CLASS);
          element.classList.remove(REVEAL_CLASS);
          element.classList.remove(HOLD_CLASS);
          element.classList.remove(PRISM_CLASS);
          element.classList.remove(WIPE_CLASS);
        }
        clearCssVar(element, '--pt-ink');
      }
      decorated.clear();
    }

    function invalidateRects() {
      rectEpoch += 1;
    }

    function anchorPoint(node) {
      const element = node && node.parentElement;
      if (!element || typeof element.getBoundingClientRect !== 'function') return null;
      const cached = rectCache.get(element);
      if (cached && cached.epoch === rectEpoch) return cached;
      const rect = element.getBoundingClientRect();
      const point = {
        epoch: rectEpoch,
        cx: rect.left + (rect.width || 0) / 2,
        cy: rect.top + (rect.height || 0) / 2,
      };
      rectCache.set(element, point);
      return point;
    }

    function sortQueue() {
      if (!prioritizeCursor || !pointer || queue.length < 2) return;
      const ranked = queue.map((item, index) => {
        const point = anchorPoint(item.node);
        let distance = Number.POSITIVE_INFINITY;
        if (point) {
          const dx = point.cx - pointer.x;
          const dy = point.cy - pointer.y;
          distance = dx * dx + dy * dy;
        }
        return { item, index, distance };
      });
      ranked.sort((a, b) => a.distance - b.distance || a.index - b.index);
      queue.splice(0, queue.length, ...ranked.map((row) => row.item));
    }

    function rowOf(element) {
      let node = element;
      for (let depth = 0; depth < 10 && node; depth += 1) {
        const tag = String(node.tagName || '').toUpperCase();
        if (tag === 'A' || tag === 'LI' || tag === 'BUTTON') return node;
        if (!node.parentElement) break;
        node = node.parentElement;
      }
      return element;
    }

    function coverSourceLayers(node, originalCore) {
      const start = node && node.parentElement;
      if (!start || !originalCore) return;
      const row = rowOf(start);
      const record = records.get(node);
      const translatedCore = record ? splitWhitespace(record.translated).core : '';
      const stack = [row];
      while (stack.length) {
        const current = stack.pop();
        if (!current || current.nodeType !== 1) continue;
        if (current !== start) {
          try {
            for (const pseudo of ['::before', '::after']) {
              const pseudoStyle = typeof getComputedStyle === 'function' ? getComputedStyle(current, pseudo) : null;
              const bare = String(pseudoStyle && pseudoStyle.content || '').replace(/^["']|["']$/g, '').trim();
              if (bare && bare !== 'none' && bare !== 'normal' && bare.includes(originalCore) && current.classList) {
                current.classList.add('pt-page-translator-nops');
              }
            }
          } catch { /* 가상 요소가 없으면 넘어간다. */ }
        }
        for (const child of [...(current.childNodes || [])]) {
          if (child.nodeType === 3 && child !== node && originalCore && String(child.nodeValue || '').includes(originalCore)) {
            const parent = child.parentElement;
            const style = parent && computedStyle(parent);
            const pos = style && style.position;
            const ghost = pos === 'absolute' || pos === 'fixed' || (parent && parent.getAttribute && parent.getAttribute('aria-hidden') === 'true');
            if (ghost && parent && parent.classList) parent.classList.add('pt-page-translator-dup');
            // Ordinary siblings own their own translation and wipe. Never
            // partially translate them as a side effect of another label.
          } else if (child.nodeType === 3 && child !== node && translatedCore && String(child.nodeValue || '').includes(translatedCore)) {
            const parent = child.parentElement;
            const style = parent && computedStyle(parent);
            const pos = style && style.position;
            const ghost = pos === 'absolute' || pos === 'fixed' || (parent && parent.getAttribute && parent.getAttribute('aria-hidden') === 'true');
            if (ghost && parent && parent.classList) parent.classList.add('pt-page-translator-dup');
          } else if (child.nodeType === 1) stack.push(child);
        }
      }
    }

    function writeNode(node, value) {
      expectedWrite.set(node, value);
      if (node.nodeValue !== value) node.nodeValue = value;
      syncLineLock(node);
      const record = records.get(node);
      if (record && value === record.translated && record.core) coverSourceLayers(node, record.core);
    }

    function nodeBusy(node) {
      if (revealWait.some(job => job.node === node)) return true;
      for (const job of activeJobs) {
        if (job.node === node && !job.settled) return true;
      }
      return false;
    }

    function applyRecords() {
      const jobs = [];
      for (const [node, record] of records) {
        if (!connected(node) || nodeBusy(node)) continue;
        const target = showOriginal ? record.original : record.translated;
        if (node.nodeValue === target) continue;
        jobs.push({
          node,
          element: node.parentElement,
          original: record.original,
          translated: record.translated,
          target,
        });
      }
      if (!jobs.length) return;
      if (!canAnimate()) {
        lockMutations(() => {
          for (const job of jobs) writeNode(job.node, job.target);
        });
        return;
      }
      for (const job of jobs) {
        if (!queueReveal(job)) writeNode(job.node, job.target);
      }
    }

    function attrHas(map, element, name) {
      return Boolean(map.get(element)?.has(name));
    }

    function attrAdd(map, element, name) {
      let names = map.get(element);
      if (!names) {
        names = new Set();
        map.set(element, names);
      }
      names.add(name);
    }

    function attrDelete(map, element, name) {
      const names = map.get(element);
      if (!names) return;
      names.delete(name);
      if (!names.size) map.delete(element);
    }

    function knownAttr(element, name) {
      return attrRecords.get(element)?.get(name) || null;
    }

    function saveAttr(element, name, record) {
      let bag = attrRecords.get(element);
      if (!bag) {
        bag = new Map();
        attrRecords.set(element, bag);
      }
      bag.set(name, record);
    }

    function applyTitleRecords() {
      for (const [element, bag] of attrRecords) {
        if (!element || element.isConnected === false || typeof element.setAttribute !== 'function') continue;
        for (const [name, record] of bag) {
          element.setAttribute(name, enabled && !showOriginal ? record.translated : record.original);
        }
      }
    }

    function finishTitle(item, ok) {
      if (typeof item.resolve === 'function') item.resolve(ok);
    }

    function flushTitles() {
      attrTimer = null;
      const batch = attrWait.splice(0);
      const pending = [];
      for (const item of batch) {
        attrDelete(attrQueued, item.element, item.name);
        if (!started || !enabled || item.element.isConnected === false) {
          finishTitle(item, false);
          continue;
        }
        if (item.element.getAttribute(item.name) !== item.current) {
          finishTitle(item, false);
          continue;
        }
        attrAdd(attrInflight, item.element, item.name);
        pending.push(item);
      }
      if (!pending.length) return;
      notify();
      sendBatch(pending.map((item) => item.core)).then((response) => {
        const translations = response?.ok && Array.isArray(response.translations) && response.translations.length === pending.length
          ? response.translations
          : null;
        pending.forEach((item, index) => {
          try {
            if (!translations) {
              finishTitle(item, false);
              return;
            }
            const translated = `${item.lead}${fitTranslation(item.core, translations[index], 'single')}${item.trail}`;
            saveAttr(item.element, item.name, { original: item.current, translated });
            if (enabled && !showOriginal && item.element.getAttribute(item.name) === item.current) {
              item.element.setAttribute(item.name, translated);
            }
            finishTitle(item, true);
          } finally {
            attrDelete(attrInflight, item.element, item.name);
          }
        });
      }, () => {
        for (const item of pending) {
          attrDelete(attrInflight, item.element, item.name);
          finishTitle(item, false);
        }
      }).finally(notify);
    }

    function scheduleTitleFlush() {
      if (attrTimer != null) return;
      const delay = Number.isFinite(options.titleFlushMs) ? options.titleFlushMs : 50;
      attrTimer = setTimer(flushTitles, Math.max(0, delay));
    }

    function queueAttribute(element, name) {
      if (!started || !enabled || !element || !ATTR_NAMES.includes(name) || typeof element.getAttribute !== 'function') {
        return Promise.resolve(false);
      }
      if (attrHas(attrInflight, element, name) || attrHas(attrQueued, element, name)) return Promise.resolve(false);
      const current = element.getAttribute(name);
      const known = knownAttr(element, name);
      if (known && (current === known.original || current === known.translated)) {
        const next = showOriginal ? known.original : known.translated;
        if (current !== next) element.setAttribute(name, next);
        return Promise.resolve(true);
      }
      const parts = splitWhitespace(current || '');
      if (!isTranslatable(parts.core)) return Promise.resolve(false);
      if (isAlreadyTargetLanguage(parts.core, targetLanguage)) return Promise.resolve(true);
      return new Promise((resolve) => {
        attrAdd(attrQueued, element, name);
        attrWait.push({
          element,
          name,
          current,
          core: parts.core,
          lead: parts.lead,
          trail: parts.trail,
          resolve,
        });
        scheduleTitleFlush();
        notify();
      });
    }

    function considerAttrs(element) {
      if (!element || element.nodeType !== 1 || element.id === HOST_ID || element.id === STYLE_ID) return;
      for (const name of ATTR_NAMES) {
        if (element.getAttribute && element.getAttribute(name)) queueAttribute(element, name);
      }
    }

    function translateTitle(element) {
      return queueAttribute(element, 'title');
    }

    function enqueue(node) {
      if (done.has(node) || queued.has(node) || !connected(node)) return;
      const info = meta.get(node);
      if (!info) return;
      queued.add(node);
      queue.push({ node, core: info.core, original: info.original });
      scheduleFlush();
    }

    function considerText(node) {
      if (!node || node.nodeType !== 3 || done.has(node) || queued.has(node)) return;
      if (shouldSkipText(node)) return;
      const original = String(node.nodeValue ?? '');
      const parts = splitWhitespace(original);
      if (!isTranslatable(parts.core)) return;
      const parent = node.parentElement;
      if (!parent || parent.nodeType !== 1 || isSkipElement(parent)) return;
      meta.set(node, { core: parts.core, original });
      let bucket = pendingByElement.get(parent);
      if (!bucket) {
        bucket = new Set();
        pendingByElement.set(parent, bucket);
        if (intersectionObserver) intersectionObserver.observe(parent);
      }
      bucket.add(node);
      // 예전 대화에서 화면 밖이었던 칸이 다시 보여도, 지금 보이면 바로 번역한다.
      if (visibility.get(parent) === true || isNearViewport(parent)) {
        visibility.set(parent, true);
        enqueue(node);
      } else {
        if (intersectionObserver) intersectionObserver.observe(parent);
        if (wholePage) {
          pageDirty = true;
          scheduleFlush();
        }
      }
    }

    // 같은 글자 칸을 다음 대화가 다시 쓰면, 저장된 번역과 다르면 새로 번역한다.
    function syncTextNode(node) {
      if (!node || node.nodeType !== 3) return;
      if (expectedWrite.get(node) === node.nodeValue) return;
      if (shouldSkipText(node)) return;
      const record = records.get(node);
      if (record && (node.nodeValue === record.original || node.nodeValue === record.translated)) {
        // React 등에서 같은 원문을 다시 그려도 완료 목록 때문에 원문으로 남지 않게 해요.
        // 이미 보여 준 번역이므로 추가 API 요청이나 프리즘 재생은 필요 없어요.
        if (enabled && !showOriginal && node.nodeValue !== record.translated) writeNode(node, record.translated);
        return;
      }
      if (meta.get(node)?.original === node.nodeValue) {
        considerText(node);
        return;
      }
      if (done.has(node) || queued.has(node) || records.has(node) || meta.has(node)) forgetNode(node);
      considerText(node);
    }

    function resyncElement(element) {
      if (!element || element.nodeType !== 1 || isSkipElement(element)) return;
      const stack = [element];
      let guard = 0;
      while (stack.length && guard < 5000) {
        const current = stack.pop();
        guard += 1;
        for (const child of [...(current.childNodes || [])]) {
          if (child.nodeType === 3) syncTextNode(child);
          else if (child.nodeType === 1 && !isSkipElement(child)) stack.push(child);
        }
      }
    }

    // 열린 그림자는 shadowRoot로, 닫힌 그림자는 확장 프로그램이 원래 볼 수 있는 길로 연다. 새 권한은 없다.
    function shadowOf(element) {
      if (!element || element.nodeType !== 1) return null;
      if (element.shadowRoot) return element.shadowRoot;
      try {
        const opener = globalThis.chrome && globalThis.chrome.dom && globalThis.chrome.dom.openOrClosedShadowRoot;
        if (typeof opener === 'function') return opener.call(globalThis.chrome.dom, element) || null;
      } catch {
        return null;
      }
      return null;
    }

    function watchShadow(rootNode) {
      if (!mutationObserver || !rootNode || rootNode.nodeType !== 11 || watchedShadows.has(rootNode)) return;
      watchedShadows.add(rootNode);
      try {
        mutationObserver.observe(rootNode, watchOptions);
      } catch {
        // 페이지가 닫아 둔 칸은 못 보면 그대로 둔다.
      }
    }

    function noteFrames(node) {
      if (!enabled || !frameHostAdded(node)) return;
      const runtime = globalThis.chrome && globalThis.chrome.runtime;
      if (!runtime || typeof runtime.sendMessage !== 'function') return;
      if (frameNotice != null) return;
      frameNotice = setTimer(() => {
        frameNotice = null;
        if (!enabled) return;
        try {
          const sent = runtime.sendMessage({ type: 'TRANSLATE_FRAMES' });
          if (sent && typeof sent.catch === 'function') sent.catch(() => {});
        } catch {
          // 이 창에서는 확장 프로그램에 말을 걸 수 없다.
        }
      }, 200);
    }

    function walk(node) {
      if (!node) return;
      if (node.nodeType === 1) {
        const shadow = shadowOf(node);
        if (shadow) {
          watchShadow(shadow);
          walk(shadow);
        }
      } else if (node.nodeType === 11) {
        watchShadow(node);
      }
      if (!node.childNodes) return;
      const children = [...node.childNodes];
      for (const child of children) {
        if (child.nodeType === 3) syncTextNode(child);
        else if (child.nodeType === 1) {
          considerAttrs(child);
          if (isSkipElement(child)) continue;
          walk(child);
        } else if (child.nodeType === 11) {
          walk(child);
        }
      }
    }

    function forgetNode(node) {
      done.delete(node);
      queued.delete(node);
      meta.delete(node);
      records.delete(node);
      expectedWrite.delete(node);
      for (let index = queue.length - 1; index >= 0; index -= 1) {
        if (queue[index].node === node) queue.splice(index, 1);
      }
      const parent = node.parentElement;
      const bucket = parent && pendingByElement.get(parent);
      if (bucket) bucket.delete(node);
    }

    function onIntersect(entries) {
      for (const entry of entries) {
        visibility.set(entry.target, Boolean(entry.isIntersecting));
        if (!entry.isIntersecting) continue;
        const bucket = pendingByElement.get(entry.target);
        if (!bucket) continue;
        for (const node of bucket) enqueue(node);
      }
    }

    function onCharacterData(node) {
      syncTextNode(node);
    }

    function onMutations(mutations) {
      // Deliveries are async, so a lock around our write is not enough on its
      // own. Overlay nodes are skipped by class; our nodeValue writes match expectedWrite.
      if (!started || mutationLock > 0) return;
      const resyncTargets = new Set();
      for (const mutation of mutations) {
        if (mutation.type === 'attributes') {
          const element = mutation.target;
          if (element && element.nodeType === 1 && ATTR_NAMES.includes(mutation.attributeName)) queueAttribute(element, mutation.attributeName);
          continue;
        }
        if (mutation.type === 'characterData') {
          if (isOwnNode(mutation.target && mutation.target.parentElement)) continue;
          onCharacterData(mutation.target);
          continue;
        }
        if (mutation.type !== 'childList' || isOwnNode(mutation.target)) continue;
        const changed = [...(mutation.addedNodes || []), ...(mutation.removedNodes || [])];
        // Appending/removing our fixed overlays must not rescan the entire page.
        if (changed.length && changed.every(isOwnNode)) continue;
        for (const node of mutation.addedNodes || []) {
          if (isOwnNode(node)) continue;
          if (node.nodeType === 3) syncTextNode(node);
          else if (node.nodeType === 1) {
            noteFrames(node);
            considerAttrs(node);
            if (!isSkipElement(node)) walk(node);
          } else if (node.nodeType === 11) walk(node);
        }
        if (mutation.target && mutation.target.nodeType === 1 && !isSkipElement(mutation.target)) {
          const shadow = shadowOf(mutation.target);
          if (shadow && !watchedShadows.has(shadow)) {
            watchShadow(shadow);
            walk(shadow);
          }
          resyncTargets.add(mutation.target);
        }
      }
      for (const target of resyncTargets) resyncElement(target);
    }

    function recheck() {
      for (const [element, bucket] of pendingByElement) {
        if (visibility.get(element) === false) continue;
        if (visibility.get(element) === true || isNearViewport(element)) {
          for (const node of bucket) enqueue(node);
        }
      }
    }

    function onScroll() {
      invalidateRects();
      if (scrollTimer != null) return;
      scrollTimer = setTimer(() => {
        scrollTimer = null;
        if (prioritizeCursor) sortQueue();
        recheck();
      }, 150);
    }

    function isRendered(element) {
      if (typeof element.getBoundingClientRect !== 'function') return false;
      const rect = element.getBoundingClientRect();
      return Boolean(rect && (rect.width || rect.height));
    }

    // 아직 화면에서 먼 글을 페이지 순서대로 한 묶음 꺼내요. 숨어 있는 메뉴 등은 보일 때 번역해요.
    function takePageBatch() {
      const batch = [];
      let chars = 0;
      while (wholePage && pageChars < PAGE_MAX_CHARS && batch.length < MAX_ITEMS && chars < MAX_CHARS) {
        if (!pageCursor) {
          if (!pageDirty) break;
          pageDirty = false;
          pageCursor = pendingByElement.entries();
        }
        const next = pageCursor.next();
        if (next.done) {
          pageCursor = null;
          continue;
        }
        const [element, bucket] = next.value;
        const nodes = [...bucket].filter((node) => meta.has(node) && !done.has(node) && !queued.has(node) && connected(node));
        if (!nodes.length || !isRendered(element)) continue;
        for (const node of nodes) {
          const info = meta.get(node);
          queued.add(node);
          batch.push({ node, core: info.core, original: info.original });
          chars += info.core.length;
        }
      }
      pageChars += chars;
      return batch;
    }

    function takeBatch() {
      if (prioritizeCursor) sortQueue();
      const batch = [];
      let chars = 0;
      const limit = quickBatches > 0 ? FIRST_ITEMS : MAX_ITEMS;
      while (queue.length) {
        const size = queue[0].core.length;
        if (batch.length >= limit) break;
        if (batch.length > 0 && chars + size > MAX_CHARS) break;
        const item = queue.shift();
        batch.push(item);
        chars += size;
        if (size > MAX_CHARS) break;
      }
      if (batch.length && quickBatches > 0) quickBatches -= 1;
      return batch;
    }

    function fail(message) {
      pausedForError = true;
      error = message || '번역에 실패했어요.';
      notify();
    }

    function scheduleFlush() {
      if (!started || !enabled || pausedForError) return;
      if (pumping) {
        rerun = true;
        if (wakeFlush && queue.length) wakeFlush();
        return;
      }
      if (scheduled) return;
      scheduled = true;
      idle = idle.then(() => flush()).catch(() => {});
    }

    // 한 묶음(최대 24줄)을 보내고 결과를 붙여요. 실패하면 묶음을 대기열 앞으로 돌려놓고 false.
    // 보내기는 동시에, 결과 붙이기는 보낸 순서대로(before: 앞 묶음이 다 붙을 때까지 기다려요). 위에서부터 차례로 바뀌어요.
    async function runBatch(batch, before, background = false) {
      let response, sendError = null;
      try {
        response = await sendBatch(batch.map((item) => item.core));
      } catch (error) {
        sendError = error;
      }
      await before;
      if (sendError) {
        clearBatchMarks(batch);
        queue.unshift(...batch);
        fail(sendError?.message || '확장 프로그램과 연결이 끊겼어요. 페이지를 새로고침한 뒤 다시 시도해 주세요.');
        return false;
      }
      // 이 묶음만 결과가 잘못 왔으면(형식 오류·덜 된 번역) 그 줄들은 원문 그대로 두고 나머지 번역은 계속해요.
      // 예전에는 묶음 하나 때문에 긴 페이지 번역 전체가 멈췄어요.
      if (response && !response.ok && SKIPPABLE_CODES.has(response.code) && skipStreak < 3) {
        skipStreak += 1;
        for (const item of batch) {
          queued.delete(item.node);
          done.add(item.node);
          clearPending(item.node && item.node.parentElement, false);
        }
        try { console.warn('[BongExtend] 번역하지 못한 줄을 원문으로 두었어요:', batch.length, response.code); } catch { /* 무시 */ }
        notify();
        return true;
      }
      if (!response?.ok || !Array.isArray(response.translations) || response.translations.length !== batch.length) {
        clearBatchMarks(batch);
        queue.unshift(...batch);
        fail(response?.message || '번역 결과를 해석하지 못했어요.');
        return false;
      }
      skipStreak = 0;
      if (response.model) model = response.model;
      batch.forEach((item, index) => {
        queued.delete(item.node);
        const parent = item.node && item.node.parentElement;
        if (!connected(item.node)) {
          clearPending(parent, false);
          return;
        }
        const current = item.node.nodeValue;
        const pageChanged = current !== item.original && expectedWrite.get(item.node) !== current;
        if (pageChanged) {
          clearPending(parent, false);
          forgetNode(item.node);
          considerText(item.node);
          return;
        }
        const parts = splitWhitespace(item.original);
        const line = findLineBox(parent);
        const translated = `${parts.lead}${fitTranslation(parts.core, response.translations[index], line ? line.mode : 'flow')}${parts.trail}`;
        records.set(item.node, {
          original: item.original,
          translated,
          core: item.core,
        });
        done.add(item.node);
        const showTranslation = enabled && !showOriginal;
        if (!showTranslation) {
          clearPending(parent, false);
        } else if (background && !isNearViewport(parent)) {
          // 화면 밖 글은 효과 없이 조용히 바꿔요.
          writeNode(item.node, translated);
        } else if (motionReduced()) {
          writeNode(item.node, translated);
          clearPending(parent, 'fade');
        } else if (!queueReveal({
          node: item.node,
          element: parent,
          original: item.original,
          translated,
        })) {
          writeNode(item.node, translated);
          clearPending(parent, canAnimate() ? false : 'fade');
        }
      });
      // 동시에 보낸 다른 묶음이 실패했으면 그 오류를 지우지 않아요.
      if (!pausedForError) error = null;
      notify();
      return true;
    }

    async function flush() {
      scheduled = false;
      if (pumping || pausedForError || !started || !enabled) return;
      pumping = true;
      notify();
      let sliceStart = nowMs();
      try {
        // 번역 묶음을 한 번에 MAX_INFLIGHT 개까지 동시에 보내요. 예전에는 하나씩 차례로 기다려서 큰 페이지가 아주 느렸어요.
        const running = new Set();
        let order = Promise.resolve();
        while (started && enabled && !pausedForError && (queue.length || running.size || pageDirty || pageCursor)) {
          while (queue.length && running.size < (quickBatches > 0 ? Math.max(maxInflight, FIRST_BATCHES) : maxInflight) && started && enabled && !pausedForError) {
            if (nowMs() - sliceStart > 8) {
              await new Promise(resolve => setTimer(resolve, 0));
              sliceStart = nowMs();
              if (!started || !enabled || pausedForError) break;
            }
            const batch = takeBatch();
            if (!batch.length) break;
            for (const item of batch) markPending(item.node && item.node.parentElement, item.node);
            nearRunning += 1;
            const task = runBatch(batch, order).catch(() => false).finally(() => { nearRunning -= 1; running.delete(task); });
            order = task;
            running.add(task);
          }
          // 화면 근처 글을 다 보냈으면 남는 자리로 페이지 나머지를 번역해요. 한 자리는 스크롤한 화면을 위해 비워 둬요.
          while (!queue.length && running.size < Math.min(PAGE_INFLIGHT, maxInflight) && started && enabled && !pausedForError) {
            const batch = takePageBatch();
            if (!batch.length) break;
            const task = runBatch(batch, null, true).catch(() => false).finally(() => running.delete(task));
            running.add(task);
          }
          if (!running.size) break;
          // 기다리는 동안 스크롤로 새 글이 들어오면 바로 깨어나 먼저 보내요.
          await Promise.race([...running, new Promise((resolve) => { wakeFlush = resolve; })]);
          wakeFlush = null;
        }
        if (running.size) await Promise.allSettled([...running]);
      } finally {
        pumping = false;
        if ((rerun || queue.length) && started && enabled && !pausedForError) {
          rerun = false;
          scheduleFlush();
        } else {
          notify();
        }
      }
    }

    function start() {
      const first = !started;
      // 번역을 다시 켜면 효과도 처음처럼 다시 보여줘요.
      revealedOriginals.clear();
      quickBatches = FIRST_BATCHES;
      started = true;
      enabled = true;
      pausedForError = false;
      error = null;
      model = null;
      showOriginal = false;
      dismissedError = '';
      beginProgress();
      if (first && mutationObserver && root) {
        mutationObserver.observe(root, watchOptions);
        if (typeof options.onBindScroll === 'function') options.onBindScroll(onScroll);
      }
      if (walkRoot) walk(walkRoot);
      applyRecords();
      applyTitleRecords();
      scheduleFlush();
      notify();
    }

    function rescan() {
      if (!started || !enabled) return getStatus();
      if (walkRoot) {
        walk(walkRoot);
        noteFrames(walkRoot);
      }
      scheduleFlush();
      notify();
      return getStatus();
    }

    function setEnabled(value) {
      if (value) {
        if (!started) {
          start();
          return getStatus();
        }
        const wasOff = !enabled || showOriginal;
        if (wasOff) {
          quickBatches = FIRST_BATCHES;
          pageChars = 0;
        }
        enabled = true;
        showOriginal = false;
        pausedForError = false;
        error = null;
        dismissedError = '';
        if (wasOff) {
          beginProgress();
          clearAllDecorations();
        }
        applyRecords();
        applyTitleRecords();
        if (walkRoot) walk(walkRoot);
        if (prioritizeCursor) sortQueue();
        scheduleFlush();
        notify();
        return getStatus();
      }
      enabled = false;
      showOriginal = true;
      hideProgress();
      clearAllDecorations();
      applyRecords();
      applyTitleRecords();
      notify();
      return getStatus();
    }

    function setPrefs(prefs) {
      const next = prefs || {};
      prioritizeCursor = Boolean(next.prioritizeCursor);
      if (typeof next.targetLanguage === 'string' && next.targetLanguage) targetLanguage = next.targetLanguage;
      if (Object.prototype.hasOwnProperty.call(next, 'revealAnimation')) {
        const enabledMotion = next.revealAnimation !== false;
        if (revealAnimation && !enabledMotion) {
          clearAllDecorations();
          revealAnimation = false;
          applyRecords();
        } else {
          revealAnimation = enabledMotion;
        }
      }
      if (prioritizeCursor) sortQueue();
    }

    function notePointer(x, y) {
      pointer = { x: Number(x) || 0, y: Number(y) || 0 };
      if (prioritizeCursor && enabled) sortQueue();
    }

    function setShowOriginal(value) {
      if (!started) return getStatus();
      const next = Boolean(value);
      if (next === showOriginal) {
        notify();
        return getStatus();
      }
      showOriginal = next;
      clearAllDecorations();
      applyRecords();
      applyTitleRecords();
      notify();
      return getStatus();
    }

    function toggleOriginal() {
      return setShowOriginal(!showOriginal);
    }

    async function whenIdle() {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        await idle;
        await Promise.resolve();
        if (!scheduled && !pumping && !rerun && (pausedForError || queue.length === 0)) {
          return getStatus();
        }
      }
      return getStatus();
    }

    return {
      start,
      setEnabled,
      setPrefs,
      notePointer,
      setShowOriginal,
      toggleOriginal,
      translateTitle,
      getStatus,
      recheck,
      rescan,
      whenIdle,
      emitMutations: onMutations,
    };
  }

  const ns = globalThis.__pageTranslator || (globalThis.__pageTranslator = {});
  ns.createSession = createSession;
  ns.splitWhitespace = splitWhitespace;
  ns.isTranslatable = isTranslatable;
  ns.isAlreadyTargetLanguage = isAlreadyTargetLanguage;
  ns.shouldSkipText = shouldSkipText;
  ns.frameHostAdded = frameHostAdded;
  ns.planWiperOrder = planWiperOrder;
  ns.crossProgress = crossProgress;
  ns.wiperSpot = wiperSpot;
  ns.easeInOut = easeInOut;
  ns.lineSample = lineSample;
  ns.WIPER_MS = WIPER_MS;
  ns.hasHardBreak = hasHardBreak;
  ns.flattenHardBreaks = flattenHardBreaks;
  ns.textLineMode = textLineMode;
  ns.fitTranslation = fitTranslation;
  ns.slotRect = slotRect;

  function install() {
    function sendBatchOverPort(texts) {
      return new Promise((resolve, reject) => {
        let port;
        try {
          port = chrome.runtime.connect({ name: 'bongextend-translation-batch' });
        } catch (error) {
          reject(error);
          return;
        }
        let settled = false;
        const finish = (callback, value) => {
          if (settled) return;
          settled = true;
          port.onMessage.removeListener(onMessage);
          port.onDisconnect.removeListener(onDisconnect);
          callback(value);
          try { port.disconnect(); } catch { /* The service worker may have closed the port already. */ }
        };
        const onMessage = (message) => {
          if (message?.type !== 'BONGEXTEND_TRANSLATION_BATCH_RESULT') return;
          finish(resolve, message.response);
        };
        const onDisconnect = () => {
          const reason = chrome.runtime.lastError?.message;
          finish(reject, new Error(reason || '확장 프로그램과 연결이 끊겼어요. 페이지를 새로고침한 뒤 다시 시도해 주세요.'));
        };
        port.onMessage.addListener(onMessage);
        port.onDisconnect.addListener(onDisconnect);
        try {
          port.postMessage({ type: 'BONGEXTEND_TRANSLATION_BATCH', texts });
        } catch (error) {
          finish(reject, error instanceof Error ? error : new Error(String(error)));
        }
      });
    }

    let progressPort = null;
    let mainFrame = false;
    try { mainFrame = window.top === window; } catch { mainFrame = false; }
    const session = createSession({
      wholePage: mainFrame,
      showProgress: mainFrame,
      root: document.documentElement,
      walkRoot: document.body || document.documentElement,
      sendBatch(texts) {
        return sendBatchOverPort(texts);
      },
      onStatus(status) {
        try {
          if (!progressPort) {
            const port = chrome.runtime.connect({ name: 'bongextend-translation-progress' });
            port.onDisconnect.addListener(() => { if (progressPort === port) progressPort = null; });
            progressPort = port;
          }
          progressPort.postMessage(status);
        } catch {
          progressPort = null;
        }
      },
      onBindScroll(handler) {
        document.addEventListener('scroll', handler, true);
        window.addEventListener('resize', handler);
      },
    });
    let pointerTimer = null;
    let latestPointer = null;
    document.addEventListener('mousemove', (event) => {
      latestPointer = { x: event.clientX, y: event.clientY };
      if (pointerTimer != null) return;
      pointerTimer = setTimeout(() => {
        pointerTimer = null;
        const point = latestPointer;
        latestPointer = null;
        if (point) session.notePointer(point.x, point.y);
      }, 150);
    }, { passive: true });
    document.addEventListener('mouseover', (event) => {
      const target = event.target && event.target.closest ? event.target.closest('[title]') : null;
      if (target) session.translateTitle(target).catch(() => {});
    }, { passive: true });
    let topFrame = true;
    try {
      topFrame = window.top === window;
    } catch {
      topFrame = false;
    }
    if (topFrame) {
      window.addEventListener('pagehide', () => {
        bongSafeSend({ type: 'CLEAR_BADGE' }).catch(() => {});
      });
    }
    ns.session = session;
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      const onRoute = () => {
        if (session.getStatus().enabled) session.rescan();
      };
      window.addEventListener('hashchange', onRoute);
      window.addEventListener('popstate', onRoute);
    }
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object') return;
      if (message.type === 'START_TRANSLATE') {
        session.start();
        sendResponse(session.getStatus());
        return;
      }
      if (message.type === 'SET_ORIGINAL') {
        sendResponse(session.setShowOriginal(Boolean(message.showOriginal)));
        return;
      }
      if (message.type === 'TOGGLE_ORIGINAL') {
        sendResponse(session.toggleOriginal());
        return;
      }
      if (message.type === 'GET_STATUS') {
        sendResponse(session.getStatus());
        return;
      }
      if (message.type === 'SET_PREFS') {
        session.setPrefs(message.prefs || {});
      }
    });
    bongSafeSend({ type: 'GET_PREFS' }).then((prefs) => {
      if (prefs) session.setPrefs(prefs);
    }).catch(() => {});
  }

  if (ns.libraryOnly || ns.installed) return;
  if (globalThis.chrome?.runtime?.onMessage) {
    ns.installed = true;
    install();
  }
}());
