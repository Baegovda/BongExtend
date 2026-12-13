import { checkClaudeKey, translateWithClaude } from './lib/claude.js';
import { paintToolbarBadge } from '../toolbar-badge.js';
import { createIdbCache } from './lib/cache.js';
import { checkApiKey, translateWithGemini } from './lib/gemini.js';
import { checkDeeplKey, translateWithDeepl } from './lib/deepl.js';
import { MESSAGES } from './lib/messages.js';
import { canTranslateUrl, contentPrefs, normalizeSettings, resolveModel } from './lib/settings.js';
import { originPermissionPattern } from './lib/origin-permission.js';
import { loadSettings } from './lib/settings-store.js';
import { STORAGE_KEY } from './lib/settings.js';
import { isModuleEnabled } from '../core-modules.js';
import { createTranslator } from './lib/translator.js';
import { bindToolbarProgress } from './toolbar-progress.js';

// 공통 메뉴 초기화에서 호출해요. 각 모듈은 자기 메뉴만 정리해요.
export function createTransMenus() {
  return chrome.contextMenus.create({
    id: 'toggle-translation',
    title: '이 페이지 번역하기',
    contexts: ['all'],
    documentUrlPatterns: ['http://*/*', 'https://*/*', `${chrome.runtime.getURL('checkerplus-popup.html')}*`],
  });
}

// BongExtend: 서비스 워커는 background.ts 하나다. 거기서 이 함수를 한 번 불러 번역 모듈 처리기를 붙인다.
let started = false;
export function startTransBackground() {
if (started) return;
started = true;
const toolbarProgress = bindToolbarProgress();

const persistentCache = createIdbCache({
  getPolicy: async () => {
    const settings = await loadSettings();
    return { maxAgeDays: settings.cacheMaxAgeDays, maxBytes: settings.cacheMaxBytes };
  },
});
const ALWAYS_ORIGINS_KEY = 'trans.alwaysOrigins';

function originOf(url) {
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) ? parsed.origin : '';
  } catch {
    return '';
  }
}

async function alwaysOrigins() {
  const stored = await chrome.storage.local.get(ALWAYS_ORIGINS_KEY);
  return Array.isArray(stored[ALWAYS_ORIGINS_KEY]) ? stored[ALWAYS_ORIGINS_KEY].filter((x) => typeof x === 'string') : [];
}

async function siteAlways(tabId) {
  const tab = await requireTab(tabId);
  const origin = originOf(tab.url);
  return { origin, always: Boolean(origin) && (await alwaysOrigins()).includes(origin) };
}

async function setSiteAlways(tabId, enabled) {
  const tab = await requireTab(tabId);
  const origin = originOf(tab.url);
  if (!origin) throw new Error(MESSAGES.PAGE_BLOCKED);
  const next = new Set(await alwaysOrigins());
  if (enabled) next.add(origin); else next.delete(origin);
  await chrome.storage.local.set({ [ALWAYS_ORIGINS_KEY]: [...next].sort() });
  if (!enabled) {
    const pattern = originPermissionPattern(origin);
    if (pattern) {
      try { await chrome.permissions.remove({ origins: [pattern] }); } catch { /* 설치할 때 받은 권한은 지워지지 않아요 */ }
    }
  }
  return { ok: true, origin, always: Boolean(enabled) };
}

const translator = createTranslator({
  persistentCache,
  translateFn: (texts, settings) => {
    if (settings.provider === 'deepl') return translateWithDeepl(texts, settings);
    if (settings.provider === 'claude') return translateWithClaude(texts, settings);
    return translateWithGemini(texts, settings);
  },
  loadSettings,
});

persistentCache.prune(true).catch(() => {});


function isTopResult(result) {
  return result?.frameId === 0 || result?.frameId == null;
}

function statusFromResults(results) {
  const top = (results || []).find((result) => isTopResult(result) && result.result);
  return top?.result || (results || []).find((result) => result.result)?.result || null;
}

async function requireTab(tabId) {
  let tab = null;
  if (tabId != null) {
    tab = await chrome.tabs.get(tabId);
  } else {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    tab = active || null;
  }
  if (!tab?.id) {
    const error = new Error('현재 탭을 찾지 못했어요.');
    error.code = 'NO_TAB';
    throw error;
  }
  if (!(await isModuleEnabled('trans'))) {
    const error = new Error('번역 모듈이 꺼져 있어요. BongExtend 팝업의 번역 탭에서 켜 주세요.');
    error.code = 'MODULE_OFF';
    throw error;
  }
  if (tab.url && !canTranslateUrl(tab.url)) {
    const error = new Error(MESSAGES.PAGE_BLOCKED);
    error.code = 'PAGE_BLOCKED';
    throw error;
  }
  return tab;
}

function mainTarget(tabId) {
  return { tabId, frameIds: [0] };
}

function injectFailed() {
  const error = new Error(MESSAGES.INJECT_FAILED);
  error.code = 'INJECT_FAILED';
  return error;
}

async function injectFile(target) {
  await chrome.scripting.executeScript({ target, files: ['trans/content/content.js'] });
}

function callInPage(target, func, args) {
  const details = { target, func };
  if (Array.isArray(args)) details.args = args;
  return chrome.scripting.executeScript(details);
}

function injectRemainingFrames(tabId, func, args) {
  const target = { tabId, allFrames: true };
  injectFile(target)
    .then(() => callInPage(target, func, args))
    .catch(() => {});
}

async function runInFrames(tabId, func, args) {
  const main = mainTarget(tabId);
  try {
    await injectFile(main);
    const results = await callInPage(main, func, args);
    injectRemainingFrames(tabId, func, args);
    return results;
  } catch (error) {
    console.warn('[page-translator] inject', error?.message || error);
    throw injectFailed();
  }
}

function enableInPage() {
  const session = globalThis.__pageTranslator?.session;
  if (!session) return null;
  let top = true;
  try {
    top = window.top === window;
  } catch {
    top = false;
  }
  const status = session.setEnabled(true);
  return top ? status : null;
}

function disableInPage() {
  const session = globalThis.__pageTranslator?.session;
  if (!session) return null;
  let top = true;
  try {
    top = window.top === window;
  } catch {
    top = false;
  }
  const status = session.setEnabled(false);
  return top ? status : null;
}

function readStatusInPage() {
  const session = globalThis.__pageTranslator?.session;
  let top = true;
  try {
    top = window.top === window;
  } catch {
    top = false;
  }
  if (!top) return null;
  return session ? session.getStatus() : null;
}

function setBadge(tabId) {
  if (tabId == null) return;
  chrome.action.setBadgeText({ tabId, text: null }).catch(() => {});
  paintToolbarBadge().catch(() => {});
}

function clearBadge(tabId) {
  setBadge(tabId);
}

const enabledTabs = new Set();
const frameRetry = new Map();

function rememberEnabled(tabId, enabled) {
  if (tabId == null) return;
  if (enabled) enabledTabs.add(tabId);
  else enabledTabs.delete(tabId);
}

function scheduleFramePass(tabId) {
  if (tabId == null || !enabledTabs.has(tabId) || frameRetry.has(tabId)) return;
  const timer = setTimeout(() => {
    frameRetry.delete(tabId);
    setEnabled(tabId, true).catch(() => {});
  }, 250);
  frameRetry.set(tabId, timer);
}

chrome.tabs.onRemoved.addListener((tabId) => {
  const timer = frameRetry.get(tabId);
  if (timer != null) clearTimeout(timer);
  frameRetry.delete(tabId);
  rememberEnabled(tabId, false);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (typeof changeInfo.url === 'string') clearBadge(tabId);
  if (changeInfo.status === 'complete' && canTranslateUrl(tab?.url)) {
    const origin = originOf(tab.url);
    alwaysOrigins().then((origins) => {
      if (origins.includes(origin)) setEnabled(tabId, true).catch(() => {});
    }).catch(() => {});
  }
});

async function setEnabled(tabId, enabled) {
  const tab = await requireTab(tabId);
  if (!enabled) {
    let results = [];
    try {
      results = await chrome.scripting.executeScript({
        target: mainTarget(tab.id),
        func: disableInPage,
      });
    } catch {
      throw injectFailed();
    }
    injectRemainingFrames(tab.id, disableInPage);
    const status = statusFromResults(results);
    if (status?.enabled) {
      return { ok: false, code: 'INJECT_FAILED', message: MESSAGES.INJECT_FAILED };
    }
    const settled = status || { enabled: false, showOriginal: true, started: false, done: 0, pending: 0 };
        setBadge(tab.id);
    rememberEnabled(tab.id, false);
    toolbarProgress.clear(tab.id);
    return { ok: true, status: settled };
  }
  const results = await runInFrames(tab.id, enableInPage);
  const status = statusFromResults(results);
  if (!status?.enabled) {
    return { ok: false, code: 'INJECT_FAILED', message: MESSAGES.INJECT_FAILED };
  }
  rememberEnabled(tab.id, true);
  setBadge(tab.id);
  return { ok: true, status };
}

async function toggleTranslation(tabId) {
  const tab = await requireTab(tabId);
  let enabled = false;
  try {
    const current = await getStatus(tab.id);
    enabled = Boolean(current.status?.enabled);
  } catch {
    enabled = false;
  }
  return setEnabled(tab.id, !enabled);
}

function broadcastPrefs(settings) {
  const prefs = contentPrefs(settings);
  chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).then((tabs) => {
    for (const tab of tabs) {
      if (tab.id == null) continue;
      chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: (next) => {
          globalThis.__pageTranslator?.session?.setPrefs(next);
        },
        args: [prefs],
      }).catch(() => {});
    }
  }).catch(() => {});
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes[STORAGE_KEY]) return;
  const settings = normalizeSettings(changes[STORAGE_KEY].newValue);
  broadcastPrefs(settings);
  persistentCache.prune(true).catch(() => {});
});

async function getStatus(tabId) {
  const tab = await requireTab(tabId);
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [0] },
      func: readStatusInPage,
    });
    return { ok: true, status: results?.[0]?.result || null };
  } catch {
    return { ok: true, status: null };
  }
}

function fromExtensionPage(sender) {
  const url = sender?.url || '';
  try {
    return url.startsWith(chrome.runtime.getURL(''));
  } catch {
    return false;
  }
}

async function checkKeyMessage(message) {
  const draft = normalizeSettings(message.settings || await loadSettings());
  if (draft.provider === 'deepl') return { ok: true, ...(await checkDeeplKey(draft.deeplKey)) };
  if (draft.provider === 'claude') {
    let claudeModel = '';
    try { claudeModel = resolveModel(draft); } catch (error) { return { ok: true, code: 'NO_MODEL', message: error.message || MESSAGES.NO_MODEL, models: [] }; }
    return { ok: true, ...(await checkClaudeKey(draft.claudeKey, claudeModel)) };
  }
  let model = '';
  try {
    model = resolveModel(draft);
  } catch (error) {
    return {
      code: error.code || 'NO_MODEL',
      message: error.message || MESSAGES.NO_MODEL,
      models: [],
      presetAvailability: {},
      probe: null,
    };
  }
  return checkApiKey(draft.apiKey, model);
}

function publicError(error) {
  return {
    ok: false,
    code: error?.code || 'API_ERROR',
    message: error?.message || '번역에 실패했어요.',
  };
}

// 페이지 번역은 전용 포트로 받아요. Checker Plus와 Chrono도 메시지 수신기를
// 등록하므로, 일반 메시지 응답이 서로 먼저 도착해 번역 응답을 가리지 않게 해요.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'bongextend-translation-batch' || port.sender?.id !== chrome.runtime.id) return;
  let connected = true;
  port.onDisconnect.addListener(() => { connected = false; });
  const reply = (message) => {
    if (!connected) return;
    try { port.postMessage(message); } catch { connected = false; }
  };
  port.onMessage.addListener((message) => {
    if (!message || message.type !== 'BONGEXTEND_TRANSLATION_BATCH') return;
    translator.translateMany(message.texts).then(
      (result) => reply({
        type: 'BONGEXTEND_TRANSLATION_BATCH_RESULT',
        response: { ok: true, translations: result.translations, model: result.model },
      }),
      (error) => {
        console.warn('[page-translator]', error?.code || 'API_ERROR', error?.status || '');
        reply({
          type: 'BONGEXTEND_TRANSLATION_BATCH_RESULT',
          response: publicError(error),
        });
      },
    );
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !message || typeof message !== 'object') return;
  if (message.type === 'TRANSLATE_BATCH') {
    translator.translateMany(message.texts).then(
      (result) => sendResponse({ ok: true, translations: result.translations, model: result.model }),
      (error) => {
        console.warn('[page-translator]', error?.code || 'API_ERROR', error?.status || '');
        sendResponse(publicError(error));
      },
    );
    return true;
  }
  if (message.type === 'PROGRESS') {
    if (sender.tab?.id != null) setBadge(sender.tab.id);
    return;
  }
  if (message.type === 'CLEAR_BADGE') {
    if (sender.tab?.id != null) clearBadge(sender.tab.id);
    return;
  }
  if (message.type === 'TRANSLATE_FRAMES') {
    if (sender.tab?.id != null) scheduleFramePass(sender.tab.id);
    return;
  }
  if (message.type === 'GET_PREFS') {
    loadSettings().then((settings) => {
      sendResponse(contentPrefs(settings));
    }, (error) => sendResponse(publicError(error)));
    return true;
  }
  if (message.type === 'TRANSLATE_TAB' || message.type === 'SET_ENABLED') {
    const enabled = message.type === 'TRANSLATE_TAB' ? true : Boolean(message.enabled);
    setEnabled(message.tabId, enabled).then(sendResponse, (error) => sendResponse(publicError(error)));
    return true;
  }
  if (message.type === 'GET_STATUS') {
    getStatus(message.tabId).then(sendResponse, (error) => sendResponse(publicError(error)));
    return true;
  }
  if (message.type === 'GET_SITE_MODE') {
    siteAlways(message.tabId).then((result) => sendResponse({ ok: true, ...result }), (error) => sendResponse(publicError(error)));
    return true;
  }
  if (message.type === 'SET_SITE_ALWAYS') {
    setSiteAlways(message.tabId, Boolean(message.enabled)).then(sendResponse, (error) => sendResponse(publicError(error)));
    return true;
  }
  if (message.type === 'OPEN_SHORTCUTS') {
    if (!fromExtensionPage(sender)) return;
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }).then(
      () => sendResponse({ ok: true }),
      () => sendResponse({ ok: false, message: '단축키 설정 화면을 열지 못했어요.' }),
    );
    return true;
  }
  if (message.type === 'CHECK_KEY') {
    if (!fromExtensionPage(sender)) {
      sendResponse({ ok: false, code: 'FORBIDDEN', message: '설정 페이지에서만 키를 확인해요.' });
      return;
    }
    checkKeyMessage(message).then(
      (result) => sendResponse({ ok: true, ...result }),
      (error) => sendResponse(publicError(error)),
    );
    return true;
  }
  if (message.type === 'GET_CACHE_STATS' || message.type === 'RESET_CACHE_STATS' || message.type === 'CLEAR_CACHE') {
    if (!fromExtensionPage(sender)) {
      sendResponse({ ok: false, code: 'FORBIDDEN', message: '설정 페이지에서만 캐시를 다뤄요.' });
      return;
    }
    const run = message.type === 'CLEAR_CACHE'
      ? translator.clearCache().then(() => persistentCache.summary())
      : message.type === 'RESET_CACHE_STATS'
        ? persistentCache.resetStats().then(() => persistentCache.summary())
        : persistentCache.summary();
    run.then(
      (summary) => sendResponse({ ok: true, ...summary }),
      (error) => sendResponse(publicError(error)),
    );
    return true;
  }
  return undefined;
});

chrome.commands.onCommand.addListener((command) => {
  if (command === 'toggle-translation') {
    toggleTranslation().catch((error) => console.warn('[page-translator]', error?.code || error?.message));
  }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'toggle-translation') {
    const mailPage = [info.frameUrl, info.pageUrl].find(url => typeof url === 'string' && url.startsWith(chrome.runtime.getURL('checkerplus-popup.html')));
    if (mailPage) {
      chrome.runtime.sendMessage({type: 'BONGEXTEND_TRANSLATE_MAIL_PAGE', documentUrl: mailPage}).catch(() => {});
    } else {
      setEnabled(tab?.id, true).catch((error) => console.warn('[page-translator]', error?.code || error?.message));
    }
  }
});
}
