import assert from "node:assert/strict";
import test from "node:test";
import {checkClaudeKey, claudeRequestBody, classifyClaudeError, translateWithClaude} from "../lib/claude.js";
import {normalizeSettings, resolveModel} from "../lib/settings.js";

const reply = (status, body) => ({ok: status >= 200 && status < 300, status, headers: {get: () => null}, json: async () => body});
const textReply = (text, extra = {}) => reply(200, {model: "claude-opus-5-5", stop_reason: "end_turn", content: [{type: "text", text}], ...extra});

test("claude provider and model choice are stored and resolved", () => {
    const s = normalizeSettings({provider: "claude", claudeKey: " sk-ant-x "});
    assert.equal(s.provider, "claude");
    assert.equal(s.claudeKey, "sk-ant-x");
    assert.equal(resolveModel(s), "claude-opus-5-5");
    assert.equal(resolveModel(normalizeSettings({provider: "claude", claudeModelChoice: "claude-haiku-5-5"})), "claude-haiku-5-5");
    assert.equal(resolveModel(normalizeSettings({provider: "claude", claudeModelChoice: "custom", claudeCustomModel: "claude-sonnet-5"})), "claude-sonnet-5");
    assert.equal(normalizeSettings({provider: "claude", claudeModelChoice: "nope"}).claudeModelChoice, "claude-opus-5-5");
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
