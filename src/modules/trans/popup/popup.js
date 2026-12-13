import { canTranslateUrl, LANGUAGES, normalizeSettings, resolveModel, STORAGE_KEY } from '../lib/settings.js';
import { originPermissionPattern } from '../lib/origin-permission.js';
import { MESSAGES } from '../lib/messages.js';
import { blockedToggle, refreshToggle, settleToggle, startToggle } from '../lib/toggle-state.js';

const enabledBox = document.querySelector('#enabled');
const switchState = document.querySelector('#switchState');
const statusEl = document.querySelector('#status');
const metaEl = document.querySelector('#meta');
const optionsButton = document.querySelector('#options');
const shortcutsButton = document.querySelector('#shortcuts');
const alwaysSiteBox = document.querySelector('#alwaysSite');

function setStatus(text, isError) {
  statusEl.textContent = text || '';
  statusEl.classList.toggle('error', Boolean(isError));
}

function describe(status) {
  const modelLine = status?.model && status.enabled && !status.error ? `\n사용 모델: ${status.model}` : '';
  let text;
  if (status?.error && status.enabled) text = status.error;
  else if (status?.enabled && (status.pending > 0 || status.pumping)) text = `번역 중… ${status.done}개 완료, ${status.pending}개 대기`;
  else if (status?.enabled && status.done > 0) text = `${status.done}개 문장을 번역했어요.`;
  else if (status?.enabled) text = '번역할 문장을 찾지 못했어요.';
  else if (status?.started) text = `번역을 껐어요. 원문으로 되돌렸고 ${status.done}개를 보관 중이에요.`;
  else text = '켜면 보이는 문장부터 번역하고, 스크롤하면 이어져요.';
  return `${text}${modelLine}`;
}

function showSwitch(on) {
  enabledBox.checked = Boolean(on);
  switchState.textContent = on ? '켜짐' : '꺼짐';
}

async function activeTab() {
  const queries = [
    { active: true, currentWindow: true },
    { active: true, lastFocusedWindow: true },
  ];
  let fallback = null;
  for (const query of queries) {
    const [tab] = await chrome.tabs.query(query);
    if (!tab?.id) continue;
    if (!fallback) fallback = tab;
    if (canTranslateUrl(tab.url)) return tab;
  }
  return fallback;
}

let hasKey = false;
let watchedTab = null;
let toggleState = { pending: false, on: false, error: '', tabId: null };
let toggleGeneration = 0;

function applyToggleView() {
  showSwitch(toggleState.on);
  if (toggleState.error) setStatus(toggleState.error, true);
}

async function refresh() {
  const tab = await activeTab();
  watchedTab = tab;
  if (!tab?.id) return;
  if (toggleState.tabId != null && toggleState.tabId !== tab.id && !toggleState.pending) {
    toggleState = { pending: false, on: false, error: '', tabId: tab.id };
  }
  if (tab.url && !canTranslateUrl(tab.url)) {
    toggleState = { ...blockedToggle(MESSAGES.PAGE_BLOCKED), tabId: tab.id };
    enabledBox.disabled = true;
    applyToggleView();
    return;
  }
  if (!toggleState.pending) enabledBox.disabled = false;
  if (toggleState.pending && (toggleState.tabId == null || toggleState.tabId === tab.id)) {
    showSwitch(toggleState.on);
    return;
  }
  const response = await chrome.runtime.sendMessage({ type: 'GET_STATUS', tabId: tab.id });
  const siteMode = await chrome.runtime.sendMessage({ type: 'GET_SITE_MODE', tabId: tab.id }).catch(() => null);
  if (siteMode?.ok && document.activeElement !== alwaysSiteBox) alwaysSiteBox.checked = Boolean(siteMode.always);
  if (toggleState.pending && (toggleState.tabId == null || toggleState.tabId === tab.id)) {
    showSwitch(toggleState.on);
    return;
  }
  const status = response?.status;
  toggleState = { ...refreshToggle(toggleState, status), tabId: tab.id };
  if (document.activeElement !== enabledBox) showSwitch(toggleState.on);
  else switchState.textContent = enabledBox.checked ? '켜짐' : '꺼짐';
  if (toggleState.error) {
    setStatus(toggleState.error, true);
    return;
  }
  if (!hasKey && !status?.started) {
    setStatus(MESSAGES.NO_API_KEY, true);
    return;
  }
  setStatus(response?.ok === false ? response.message : describe(status), Boolean(status?.error || response?.ok === false));
}

// 지금 크롬에 정해진 번역 단축키를 바로 보여줘요(사용자가 Alt+Q 처럼 바꿔 둔 값). 정해진 키가 없으면 그렇다고 알려요.
async function showShortcut() {
  let key = '';
  try {
    const commands = await chrome.commands.getAll();
    key = commands.find((command) => command.name === 'toggle-translation')?.shortcut || '';
  } catch { /* 모르면 아래 기본 안내만 둬요. */ }
  for (const kbd of document.querySelectorAll('[data-shortcut-key]')) {
    kbd.textContent = key || '없음';
    kbd.classList.toggle('is-empty', !key);
  }
  const note = document.querySelector('#shortcutNote');
  if (note && !key) note.textContent = '단축키가 비어 있어요. 오른쪽 버튼을 눌러 정해 주세요 (기본값 Alt+Q)';
}

window.addEventListener('focus', () => { void showShortcut(); });

async function init() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const settings = normalizeSettings(stored[STORAGE_KEY]);
  let model = settings.modelChoice;
  try {
    model = resolveModel(settings);
  } catch {
    model = '모델 이름을 확인해 주세요';
  }
  metaEl.textContent = `${(LANGUAGES.find((l) => l.code === settings.targetLanguage) || { native: settings.targetLanguage }).native} · ${model}`;
  hasKey = Boolean(settings.provider === 'deepl' ? settings.deeplKey : settings.provider === 'claude' ? settings.claudeKey : settings.apiKey);
  document.querySelector('#connectionHint').textContent = hasKey
    ? 'API 키가 저장돼 있어요. 언어나 모델은 설정에서 바꿀 수 있어요.'
    : '처음 사용하시나요? 설정을 열어 API 키를 저장한 뒤 페이지 번역을 켜 주세요.';
  optionsButton.textContent = hasKey ? '번역 설정' : 'API 키 설정하기';
  optionsButton.classList.toggle('primary', !hasKey);
  if (!hasKey) setStatus(MESSAGES.NO_API_KEY, true);
  optionsButton.addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('trans/options/options.html') }));
  void showShortcut();
  shortcutsButton.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'OPEN_SHORTCUTS' }));
  alwaysSiteBox.addEventListener('change', async () => {
    const want = alwaysSiteBox.checked;
    const tab = watchedTab || await activeTab();
    const pattern = originPermissionPattern(tab?.url || '');
    if (want) {
      if (!tab?.id || !pattern) {
        alwaysSiteBox.checked = false;
        setStatus('이 페이지는 자동 번역을 켤 수 없어요.', true);
        return;
      }
      let granted = false;
      try {
        granted = await chrome.permissions.request({ origins: [pattern] });
      } catch {
        granted = false;
      }
      if (!granted) {
        alwaysSiteBox.checked = false;
        setStatus('나중에 이 사이트를 열어도 번역하려면 권한을 허용해야 해요. 요청을 거절해서 켜지 않았어요.', true);
        return;
      }
    }
    if (!tab?.id) {
      alwaysSiteBox.checked = !want;
      setStatus('현재 탭을 찾지 못했어요.', true);
      return;
    }
    const response = await chrome.runtime.sendMessage({ type: 'SET_SITE_ALWAYS', tabId: tab.id, enabled: want });
    if (!response?.ok) {
      alwaysSiteBox.checked = !want;
      setStatus(response?.message || '사이트 자동 번역 설정을 저장하지 못했어요.', true);
      return;
    }
    if (want && !toggleState.on) {
      enabledBox.checked = true;
      enabledBox.dispatchEvent(new Event('change'));
    }
  });
  enabledBox.addEventListener('change', () => {
    const turnOn = enabledBox.checked;
    const generation = ++toggleGeneration;
    toggleState = { ...startToggle(turnOn), tabId: toggleState.tabId, generation };
    showSwitch(turnOn);
    applyToggle(turnOn, generation).catch((error) => {
      if (generation !== toggleGeneration) return;
      toggleState = { ...settleToggle(turnOn, { ok: false, message: error?.message }), tabId: toggleState.tabId, generation };
      enabledBox.disabled = false;
      applyToggleView();
    });
  });
  refresh().catch(() => {});
  setInterval(() => {
    refresh().catch(() => {});
  }, 500);
}

async function applyToggle(turnOn, generation) {
  const tab = await activeTab();
  if (generation !== toggleGeneration) return;
  if (!tab?.id) {
    toggleState = { ...blockedToggle('현재 탭을 찾지 못했어요.'), generation };
    enabledBox.disabled = false;
    applyToggleView();
    return;
  }
  if (tab.url && !canTranslateUrl(tab.url)) {
    toggleState = { ...blockedToggle(MESSAGES.PAGE_BLOCKED), tabId: tab.id, generation };
    enabledBox.disabled = true;
    applyToggleView();
    return;
  }
  toggleState = { ...toggleState, tabId: tab.id };
  setStatus(turnOn ? '이 페이지 번역을 켜는 중…' : '원문으로 되돌리는 중…');
  let response;
  try {
    response = await chrome.runtime.sendMessage({
      type: 'SET_ENABLED',
      tabId: tab.id,
      enabled: turnOn,
    });
  } catch (error) {
    response = { ok: false, message: error?.message || '번역 상태를 바꾸지 못했어요.' };
  }
  if (generation !== toggleGeneration) return;
  toggleState = {
    ...settleToggle(turnOn, response),
    tabId: tab.id,
    generation,
  };
  enabledBox.disabled = !canTranslateUrl(tab.url) && Boolean(tab.url);
  applyToggleView();
  if (!toggleState.error) {
    setStatus(describe(response?.status), Boolean(response?.status?.error && response?.status?.enabled));
  }
}

init().catch((error) => setStatus(error.message, true));
