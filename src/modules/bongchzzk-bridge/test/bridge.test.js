import assert from "node:assert/strict";
import test from "node:test";
import {createBridge, readLogin} from "../background.js";

const jar = (values) => ({
    get: async ({name}) => (values[name] ? {value: values[name]} : null),
    getAll: async () => []
});
const okFetch = (calls) => async (url, init) => { calls.push({url, init}); return {ok: true, json: async () => ({ok: true})}; };

test("reads both cookies or nothing", async () => {
    assert.deepEqual(await readLogin(jar({NID_AUT: "a", NID_SES: "b"})), {nid_aut: "a", nid_ses: "b"});
    assert.equal(await readLogin(jar({NID_AUT: "a"})), null);
});

test("sends once, then only when values change", async () => {
    const calls = [];
    const values = {NID_AUT: "a", NID_SES: "b"};
    const bridge = createBridge({cookies: jar(values), fetchImpl: okFetch(calls), enabled: async () => true});
    assert.equal(await bridge.send(), true);
    await bridge.tick();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "http://127.0.0.1:47653/login");
    assert.equal(calls[0].init.headers["X-BongChzzk"], "1");
    assert.deepEqual(JSON.parse(calls[0].init.body), {nid_aut: "a", nid_ses: "b"});
    values.NID_SES = "c";
    await bridge.tick();
    assert.equal(calls.length, 2);
});

test("retries on tick after failure and stays quiet", async () => {
    const logs = [];
    let up = false;
    const calls = [];
    const fetchImpl = async (url, init) => { if (!up) throw new TypeError("down"); return okFetch(calls)(url, init); };
    const bridge = createBridge({cookies: jar({NID_AUT: "a", NID_SES: "b"}), fetchImpl, enabled: async () => true, log: (m) => logs.push(m)});
    assert.equal(await bridge.send(), false);
    await bridge.tick();
    assert.equal(logs.length, 1);
    up = true;
    assert.equal(await bridge.tick(), true);
    assert.equal(calls.length, 1);
});

test("sends nothing when logged out or turned off", async () => {
    const calls = [];
    const out = createBridge({cookies: jar({}), fetchImpl: okFetch(calls), enabled: async () => true});
    assert.equal(await out.send(), false);
    const off = createBridge({cookies: jar({NID_AUT: "a", NID_SES: "b"}), fetchImpl: okFetch(calls), enabled: async () => false});
    assert.equal(await off.send(), false);
    assert.equal(calls.length, 0);
});
