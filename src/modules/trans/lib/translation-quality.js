// Deliberately limited to the confirmed Relay prose, not arbitrary Latin words.
// Never remove source substrings: quotes, addresses and brands must survive.
const RELAY_PROSE = [ /\bforwarded\s+from\b/i, /\bemail\s+trackers\s+removed\b/i, /\bmanage\s+this\s+mask\b/i ];
export function isIncompleteTranslation(source, result, language) {
  if (language !== 'ko' || typeof result !== 'string') return false;
  const prose = text => text.replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '');
  const input = prose(source), output = prose(result);
  // Match the forwarding notice or an isolated UI label, not a Korean explanation
  // which deliberately quotes an English button name or an example message.
  const isolatedLabel = /^(?:forwarded\s+from|email\s+trackers\s+removed|manage\s+this\s+mask)$/i.test(input.trim());
  const notice = /(?:^|\s[-–—]\s)forwarded\s+from\b[\s\S]*?\bby\s+Firefox\s+Relay\b/i.test(input.trim());
  if (!isolatedLabel && !notice) return false;
  return RELAY_PROSE.some(phrase => phrase.test(input) && phrase.test(output));
}

// 목표 언어 글자가 하나도 없이 로마자 단어만 5개 이상이면 번역되지 않은 문장이에요. 이름·코드 같은 짧은 글은 제외돼요.
const TARGET_SCRIPT = {
  ko: /\p{Script=Hangul}/u,
  ja: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
  zh: /\p{Script=Han}/u,
  ru: /\p{Script=Cyrillic}/u,
  th: /\p{Script=Thai}/u,
};
export function isUntranslatedProse(result, language) {
  const script = TARGET_SCRIPT[String(language || '').toLowerCase().split('-')[0]];
  if (!script || typeof result !== 'string' || script.test(result)) return false;
  const words = result.replace(/https?:\/\/\S+|\S+@\S+/g, ' ').match(/(?<![\p{L}\d])\p{Script=Latin}*\p{Ll}\p{Script=Latin}*(?![\p{L}\d])/gu) || [];
  return words.length >= 5;
}

export function incompleteTranslationError() {
  const error = new Error('메일 미리보기의 영어 안내가 번역되지 않았어요. 잠시 후 다시 번역해 주세요.');
  error.code = 'INCOMPLETE_TRANSLATION';
  return error;
}
