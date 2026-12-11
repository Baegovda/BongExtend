import test from "node:test";
import assert from "node:assert/strict";
import {tradingViewOriginRule, TV_ORIGIN_RULE_ID} from "../background.js";

test("the TradingView quote socket from this extension is sent with the TradingView origin (else the server answers 403)", () => {
    const rule = tradingViewOriginRule("abc");
    assert.equal(rule.id, TV_ORIGIN_RULE_ID);
    assert.deepEqual(rule.action.requestHeaders, [{header: "origin", operation: "set", value: "https://www.tradingview.com"}]);
    assert.deepEqual(rule.condition, {requestDomains: ["data.tradingview.com"], initiatorDomains: ["abc"], resourceTypes: ["websocket"]});
});
