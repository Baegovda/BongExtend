import { GeminiError } from './errors.js';
import { buildPrompt, parseTranslations, sanitizeTranslation } from './prompt.js';
import { languageLabel } from './settings.js';
import { isUntranslatedProse } from './translation-quality.js';

// Claude(Anthropic) API 번역. 사용자의 API 키로 api.anthropic.com 의 Messages API 를 직접 불러요.
// 권한은 DeepL 처럼 설정에서 저장할 때 https://api.anthropic.com/* 하나만 물어봐요.
export const CLAUDE_ORIGIN = 'https://api.anthropic.com/*';
const MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
const MODELS_URL = 'https://api.anthropic.com/v1/models';
const API_VERSION = '2026-10-21';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
// 거절(refusal) 때 같은 요청을 다른 모델로 다시 돌려 주는 서버 기능은 이 모델들에서만 써요.
const SERVER_FALLBACK_MODELS = new Set(['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-sonnet-5-5']);

// 줄마다 번호("0", "1", ...)를 열쇠로 하는 JSON 형식을 강제해요. 그러면 Claude가 줄을 합치거나 빠뜨려 개수가 틀릴 수 없어요.
export function resultSchema(count) {
  const properties = {};
  for (let index = 0; index < count; index += 1) properties[String(index)] = { type: 'string' };
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

export const CLAUDE_MESSAGES = {
  NO_API_KEY: 'Claude API 키가 없어요. 번역 설정에서 키를 넣어 주세요.',
  INVALID_KEY: 'Claude API 키가 거부됐어요. console.anthropic.com에서 키를 다시 확인해 주세요.',
  PERMISSION: '이 Claude API 키로는 이 모델을 쓸 수 없어요. 다른 모델을 골라 주세요.',
  QUOTA: 'Claude API 크레딧이 부족해요. console.anthropic.com의 결제(Billing)에서 확인해 주세요.',
  RATE_LIMIT: 'Claude API 요청이 너무 많아요(429). 잠시 후 다시 시도해 주세요.',
  MODEL_NOT_FOUND: 'Claude 모델을 찾을 수 없어요. 모델 이름을 확인해 주세요.',
  OVERLOADED: 'Claude 서버가 지금 혼잡해요. API 키 문제가 아니에요. 잠시 후 다시 시도해 주세요.',
  UNAVAILABLE: 'Claude API 서버 오류예요. API 키 문제가 아니에요. 잠시 후 다시 시도해 주세요.',
  NETWORK: 'Claude API에 연결하지 못했어요. 네트워크를 확인하고, 설정에서 Claude 접근 권한을 허용했는지 확인해 주세요.',
  BAD_RESPONSE: 'Claude 번역 결과 형식이 올바르지 않아요. 다시 시도해 주세요.',
  REFUSED: 'Claude가 이 글의 번역을 거절했어요.',
  BAD_REQUEST: 'Claude API가 요청을 거부했어요.',
};

function clean(detail) {
  return String(detail || '')
    .replace(/sk-ant-[0-9A-Za-z_-]{6,}/g, '[key]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

function withDetail(base, detail) {
  const text = clean(detail);
  return text ? `${base} ${text}` : base;
}

function retryAfterMs(response) {
  const header = response.headers?.get?.('retry-after');
  const seconds = Number(header);
  return header && Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : null;
}

export function classifyClaudeError(status, body, retryAfter) {
  const type = body?.error?.type || '';
  const message = body?.error?.message || '';
  const extra = { status, retryAfterMs: retryAfter };
  if (status === 401 || type === 'authentication_error') return new GeminiError('INVALID_KEY', CLAUDE_MESSAGES.INVALID_KEY, extra);
  if (status === 403 || type === 'permission_error') return new GeminiError('INVALID_KEY', withDetail(CLAUDE_MESSAGES.PERMISSION, message), extra);
  if (status === 404 || type === 'not_found_error') return new GeminiError('MODEL_NOT_FOUND', withDetail(CLAUDE_MESSAGES.MODEL_NOT_FOUND, message), extra);
  if (/credit balance|billing|insufficient/i.test(message)) return new GeminiError('QUOTA', withDetail(CLAUDE_MESSAGES.QUOTA, message), extra);
  if (status === 429 || type === 'rate_limit_error') return new GeminiError('RATE_LIMIT', withDetail(CLAUDE_MESSAGES.RATE_LIMIT, message), extra);
  if (status === 529 || type === 'overloaded_error') return new GeminiError('OVERLOADED', CLAUDE_MESSAGES.OVERLOADED, extra);
  if (status >= 500) return new GeminiError('UNAVAILABLE', withDetail(CLAUDE_MESSAGES.UNAVAILABLE, message), extra);
  return new GeminiError('API_ERROR', withDetail(CLAUDE_MESSAGES.BAD_REQUEST, message || `HTTP ${status}`), extra);
}

async function readBody(response) {
  try { return await response.json(); } catch { return null; }
}

function headers(key, model) {
  const out = {
    'content-type': 'application/json',
    'x-api-key': key,
    'anthropic-version': API_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  if (SERVER_FALLBACK_MODELS.has(model)) out['anthropic-beta'] = FALLBACK_BETA;
  return out;
}

export function claudeRequestBody(texts, model, targetLanguage, plain = false) {
  const body = {
    model,
    max_tokens: 16000,
    // 번역은 짧고 단순한 일이라 생각을 가장 적게(effort low) 해요. 결과는 JSON 형식으로 받아요.
    output_config: { effort: 'low', format: { type: 'json_schema', schema: resultSchema(texts.length) } },
    messages: [{ role: 'user', content: buildPrompt(texts, languageLabel(targetLanguage), true) }],
  };
  // 생각 단계를 끌 수 있는 모델은 꺼서 첫 글자가 더 빨리 나오게 해요(Opus 5.5·5.6과 Sonnet 5.6은 끌 수 없어 effort low만 써요. thinking을 보내면 400이 나요).
  // 서버가 번호 형식을 거부하면(400 schema) 형식 강제 없이 배열로 받는 예전 방식으로 한 번 더 보내요.
  if (plain) {
    delete body.output_config.format;
    body.messages = [{ role: 'user', content: buildPrompt(texts, languageLabel(targetLanguage)) }];
  }
  if (model === 'claude-haiku-5-5') body.thinking = { type: 'disabled' };
  else if (model === 'claude-sonnet-5-5') body.thinking = { type: 'between_tools' };
  if (SERVER_FALLBACK_MODELS.has(model)) body.fallbacks = 'default';
  return body;
}

function responseText(payload) {
  if (payload?.stop_reason === 'refusal') {
    throw new GeminiError('BAD_RESPONSE', withDetail(CLAUDE_MESSAGES.REFUSED, payload?.stop_details?.explanation), { refused: true });
  }
  if (payload?.stop_reason === 'max_tokens') throw new GeminiError('BAD_RESPONSE', CLAUDE_MESSAGES.BAD_RESPONSE);
  const text = (Array.isArray(payload?.content) ? payload.content : [])
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('');
  if (!text) throw new GeminiError('BAD_RESPONSE', CLAUDE_MESSAGES.BAD_RESPONSE);
  return text;
}

function indexedTranslations(text, count) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || typeof data !== 'object' || Array.isArray(data) || Array.isArray(data.translations)) return null;
  const out = [];
  for (let index = 0; index < count; index += 1) {
    const value = data[String(index)];
    if (typeof value !== 'string') return null;
    out.push(value);
  }
  return out;
}

async function request(url, init, deps) {
  const fetchImpl = deps.fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), deps.timeoutMs ?? 60000);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch {
    throw new GeminiError('NETWORK', CLAUDE_MESSAGES.NETWORK);
  } finally {
    clearTimeout(timeout);
  }
}

async function postOnce(texts, key, model, targetLanguage, deps, plain = false) {
  const response = await request(MESSAGES_URL, {
    method: 'POST',
    headers: headers(key, model),
    body: JSON.stringify(claudeRequestBody(texts, model, targetLanguage, plain)),
  }, deps);
  if (!response.ok) {
    const body = await readBody(response);
    if (!plain && response.status === 400 && /schema/i.test(body?.error?.message || '')) return postOnce(texts, key, model, targetLanguage, deps, true);
    throw classifyClaudeError(response.status, body, retryAfterMs(response));
  }
  const payload = await readBody(response);
  const text = responseText(payload);
  let parsed;
  try {
    parsed = indexedTranslations(text, texts.length) || parseTranslations(text, texts.length);
  } catch {
    throw new GeminiError('BAD_RESPONSE', CLAUDE_MESSAGES.BAD_RESPONSE);
  }
  // 문장이 원문 언어 그대로 돌아왔으면 줄이 밀렸다는 신호예요. 틀린 결과를 저장하지 않고 나눠서 다시 물어봐요.
  if (texts.length > 1 && parsed.some((item) => isUntranslatedProse(item, targetLanguage))) {
    throw new GeminiError('BAD_RESPONSE', CLAUDE_MESSAGES.BAD_RESPONSE);
  }
  return { translations: parsed.map((item, index) => sanitizeTranslation(texts[index], item)), model: String(payload?.model || model) };
}

function canRetry(error) {
  return ['RATE_LIMIT', 'OVERLOADED', 'UNAVAILABLE', 'NETWORK'].includes(error?.code);
}

export async function translateWithClaude(texts, settings, deps = {}) {
  const key = String(settings?.claudeKey || '').trim();
  if (!key) throw new GeminiError('NO_API_KEY', CLAUDE_MESSAGES.NO_API_KEY);
  const model = String(settings?.model || '');
  if (!texts.length) return { translations: [], model };
  const sleep = deps.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const retries = deps.retries ?? 2;
  let delay = 1000;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await postOnce(texts, key, model, settings.targetLanguage, deps);
    } catch (error) {
      if (!canRetry(error) || attempt >= retries) {
        // 결과가 잘못 온 묶음은 반씩 나눠 다시 해 봐요(한 줄이 될 때까지).
        if (error?.code === 'BAD_RESPONSE' && texts.length > 1 && !error.refused) {
          const mid = Math.ceil(texts.length / 2);
          const left = await translateWithClaude(texts.slice(0, mid), settings, deps);
          const right = await translateWithClaude(texts.slice(mid), settings, deps);
          return { translations: left.translations.concat(right.translations), model: left.model };
        }
        throw error;
      }
      await sleep(Math.min(error.retryAfterMs ?? delay, 8000));
      delay = Math.min(delay * 2, 8000);
    }
  }
}

async function listClaudeModels(key, deps) {
  const response = await request(`${MODELS_URL}?limit=100`, { headers: headers(key, '') }, deps);
  if (!response.ok) throw classifyClaudeError(response.status, await readBody(response), retryAfterMs(response));
  const body = await readBody(response);
  return (body?.data || []).map((model) => String(model?.id || '')).filter(Boolean);
}

export async function checkClaudeKey(key, model, deps = {}) {
  const clean = String(key || '').trim();
  if (!clean) return { code: 'NO_API_KEY', message: CLAUDE_MESSAGES.NO_API_KEY, models: [] };
  let models = [];
  try {
    models = await listClaudeModels(clean, deps);
  } catch (error) {
    return { code: error.code || 'NETWORK', message: error.message || CLAUDE_MESSAGES.NETWORK, models: [] };
  }
  try {
    await postOnce(['ok'], clean, model, 'en', deps);
    return { code: 'VALID', message: `Claude API 키가 유효해요. 선택한 모델(${model})도 응답해요.`, models };
  } catch (error) {
    if (error?.code === 'MODEL_NOT_FOUND') return { code: 'MODEL_NOT_FOUND', message: `API 키는 유효해요. 선택한 모델(${model})은 이 키로 쓸 수 없어요.`, models };
    if (error?.code === 'OVERLOADED' || error?.code === 'UNAVAILABLE') return { code: 'OVERLOADED', message: `API 키는 유효해요. 선택한 모델(${model})이 지금 혼잡해요.`, models };
    return { code: error?.code || 'API_ERROR', message: error?.message || CLAUDE_MESSAGES.NETWORK, models };
  }
}
