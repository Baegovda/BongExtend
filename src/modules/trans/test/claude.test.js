import assert from "node:assert/strict";
import test from "node:test";
import {checkClaudeKey, claudeRequestBody, classifyClaudeError, translateWithClaude} from "../lib/claude.js";
import {isUntranslatedProse} from "../lib/translation-quality.js";
import {normalizeSettings, resolveModel} from "../lib/settings.js";

const reply = (status, body) => ({ok: status >= 200 && status < 300, status, headers: {get: () => null}, json: async () => body});
const textReply = (text, extra = {}) => reply(200, {model: "claude-opus-5-5", stop_reason: "end_turn", content: [{type: "text", text}], ...extra});

test("claude provider and model choice are stored and resolved", () => {
    const s = normalizeSettings({provider: "claude", claudeKey: " sk-ant-x "});
    assert.equal(s.provider, "claude");
    assert.equal(s.claudeKey, "sk-ant-x");
    assert.equal(resolveModel(s), "claude-sonnet-5-6");
    // 이미 골라 둔 모델은 기본값이 바뀌어도 그대로예요.
    assert.equal(resolveModel(normalizeSettings({provider: "claude", claudeModelChoice: "claude-opus-5-5"})), "claude-opus-5-5");
    assert.equal(resolveModel(normalizeSettings({provider: "claude", claudeModelChoice: "claude-haiku-5-5"})), "claude-haiku-5-5");
    assert.equal(resolveModel(normalizeSettings({provider: "claude", claudeModelChoice: "custom", claudeCustomModel: "claude-sonnet-5"})), "claude-sonnet-5");
    assert.equal(normalizeSettings({provider: "claude", claudeModelChoice: "nope"}).claudeModelChoice, "claude-sonnet-5-6");
    assert.throws(() => resolveModel(normalizeSettings({provider: "claude", claudeModelChoice: "custom"})));
});

test("request uses JSON output, low effort, and server fallback only where supported", () => {
    const opus = claudeRequestBody(["a"], "claude-opus-5-5", "ko");
    assert.equal(opus.output_config.effort, "low");
    assert.equal(opus.output_config.format.type, "json_schema");
    assert.equal(opus.fallbacks, "default");
    assert.equal("temperature" in opus, false);
    assert.equal(claudeRequestBody(["a"], "claude-haiku-5-5", "ko").fallbacks, undefined);
    assert.deepEqual(claudeRequestBody(["a"], "claude-haiku-5-5", "ko").thinking, {type: "disabled"});
    assert.deepEqual(claudeRequestBody(["a"], "claude-sonnet-5-5", "ko").thinking, {type: "between_tools"});
    assert.equal(opus.thinking, undefined);
    // 5.6 모델은 생각 단계를 끌 수 없어서 thinking 값을 보내면 거부돼요.
    for (const id of ["claude-opus-5-6", "claude-sonnet-5-6"]) {
        const body = claudeRequestBody(["a"], id, "ko");
        assert.equal(body.thinking, undefined);
        assert.equal(body.output_config.effort, "low");
        assert.equal(body.fallbacks, "default");
        assert.equal(resolveModel(normalizeSettings({provider: "claude", claudeModelChoice: id})), id);
    }
});

test("translates through the Messages API with browser headers", async () => {
    let seen;
    const fetchImpl = async (url, init) => { seen = {url, init}; return textReply(JSON.stringify({translations: ["안녕", "세계"]})); };
    const out = await translateWithClaude(["hello", "world"], {claudeKey: "sk-ant-k", model: "claude-opus-5-5", targetLanguage: "ko"}, {fetchImpl});
    assert.deepEqual(out.translations, ["안녕", "세계"]);
    assert.equal(seen.url, "https://api.anthropic.com/v1/messages");
    assert.equal(seen.init.headers["x-api-key"], "sk-ant-k");
    assert.equal(seen.init.headers["anthropic-dangerous-direct-browser-access"], "true");
    assert.equal(seen.init.headers["anthropic-beta"], "server-side-fallback-2026-07-01");
});

test("errors map to plain messages and refusals are not retried or split", async () => {
    assert.equal(classifyClaudeError(401, {error: {type: "authentication_error"}}).code, "INVALID_KEY");
    assert.equal(classifyClaudeError(404, {error: {type: "not_found_error", message: "model"}}).code, "MODEL_NOT_FOUND");
    assert.equal(classifyClaudeError(400, {error: {type: "invalid_request_error", message: "Your credit balance is too low"}}).code, "QUOTA");
    assert.equal(classifyClaudeError(529, {error: {type: "overloaded_error"}}).code, "OVERLOADED");
    let calls = 0;
    const fetchImpl = async () => { calls += 1; return reply(200, {stop_reason: "refusal", content: []}); };
    await assert.rejects(translateWithClaude(["a", "b"], {claudeKey: "k", model: "claude-opus-5-5"}, {fetchImpl}), /거절/);
    assert.equal(calls, 1);
});

test("a wrong-length batch is split once, overload is retried", async () => {
    const answers = [textReply('{"translations":["x"]}'), textReply('{"translations":["A"]}'), textReply('{"translations":["B"]}')];
    const out = await translateWithClaude(["a", "b"], {claudeKey: "k", model: "claude-haiku-5-5"}, {fetchImpl: async () => answers.shift()});
    assert.deepEqual(out.translations, ["A", "B"]);
    const seq = [reply(529, {error: {type: "overloaded_error"}}), textReply('{"translations":["ok"]}')];
    const again = await translateWithClaude(["a"], {claudeKey: "k", model: "claude-haiku-5-5"}, {fetchImpl: async () => seq.shift(), sleep: async () => {}});
    assert.deepEqual(again.translations, ["ok"]);
});

test("key check lists models then probes the chosen one", async () => {
    const fetchImpl = async (url) => String(url).includes("/v1/models") ? reply(200, {data: [{id: "claude-opus-5-5"}]}) : textReply('{"translations":["ok"]}');
    const ok = await checkClaudeKey("k", "claude-opus-5-5", {fetchImpl});
    assert.equal(ok.code, "VALID");
    const bad = await checkClaudeKey("k", "claude-opus-5-5", {fetchImpl: async () => reply(401, {error: {type: "authentication_error"}})});
    assert.equal(bad.code, "INVALID_KEY");
});

test("the numbered schema fixes the line count and nested bad batches keep splitting", async () => {
    const body = claudeRequestBody(["a", "b", "c"], "claude-haiku-5-5", "ko");
    assert.deepEqual(body.output_config.format.schema.required, ["0", "1", "2"]);
    assert.equal(body.output_config.format.schema.additionalProperties, false);
    // 보내는 글에도 같은 번호가 있어야 줄이 밀리지 않아요.
    assert.ok(body.messages[0].content.includes('{"0":"a","1":"b","2":"c"}'));
    const ok = await translateWithClaude(["a", "b"], {claudeKey: "k", model: "claude-haiku-5-5"}, {fetchImpl: async () => textReply('{"0":"가","1":"나"}')});
    assert.deepEqual(ok.translations, ["가", "나"]);
    // 4줄 → 2+2 → 첫 2줄이 또 틀리면 1+1까지 나눠요.
    const answers = [textReply('{"translations":["x"]}'), textReply('{"translations":["y"]}'), textReply('{"0":"A"}'), textReply('{"0":"B"}'), textReply('{"0":"C","1":"D"}')];
    const out = await translateWithClaude(["a", "b", "c", "d"], {claudeKey: "k", model: "claude-haiku-5-5"}, {fetchImpl: async () => answers.shift()});
    assert.deepEqual(out.translations, ["A", "B", "C", "D"]);
});

test("a schema the server rejects falls back to the plain array request", async () => {
    const bodies = [];
    const seq = [reply(400, {error: {type: "invalid_request_error", message: "Schema is too complex for compilation."}}), textReply('["가","나"]')];
    const out = await translateWithClaude(["a", "b"], {claudeKey: "k", model: "claude-haiku-5-5"}, {fetchImpl: async (url, init) => { bodies.push(JSON.parse(init.body)); return seq.shift(); }});
    assert.deepEqual(out.translations, ["가", "나"]);
    assert.ok(bodies[0].output_config.format);
    assert.equal(bodies[1].output_config.format, undefined);
});

test("a shifted answer (a sentence left in English) is asked again in smaller pieces, not stored", async () => {
    const texts = ["+125% Critical damage rating.", "Each of these buffs has a 10 seconds duration."];
    const seq = [
        textReply(JSON.stringify({0: texts[1], 1: "이 버프는 10초 동안 지속돼요."})),
        textReply(JSON.stringify({0: "치명타 피해 등급 +125%."})),
        textReply(JSON.stringify({0: "이 버프는 10초 동안 지속돼요."})),
    ];
    const out = await translateWithClaude(texts, {claudeKey: "k", model: "claude-sonnet-5-5", targetLanguage: "ko"}, {fetchImpl: async () => seq.shift()});
    assert.deepEqual(out.translations, ["치명타 피해 등급 +125%.", "이 버프는 10초 동안 지속돼요."]);
    assert.equal(seq.length, 0);
    // 짧은 이름·코드, 로마자 언어는 다시 묻지 않아요.
    assert.equal(isUntranslatedProse("Secret World Legends", "ko"), false);
    assert.equal(isUntranslatedProse("11f61a8461c7861ae861b4c61cd86205c111741130311", "ko"), false);
    assert.equal(isUntranslatedProse("this is a normal english sentence", "en"), false);
});
