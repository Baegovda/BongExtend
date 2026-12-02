import test from "node:test";
import assert from "node:assert/strict";
import {ringColor, usageRing, usageIdlePicture} from "../ring.js";
import {startDownloadSpinner} from "../../downloads/toolbar-spinner.js";

test("the ring follows the Claude 5-hour usage and changes colour as it fills", () => {
    const snap = {claude: {windows: [{id: "five_hour", label: "5시간", usedPercent: 42.4}, {id: "seven_day", label: "주간", usedPercent: 71}]}};
    assert.deepEqual(usageRing(snap), {percent: 42, color: ringColor(42), title: "Claude 5시간 42% 사용 · 주간 71%"});
    assert.equal(ringColor(10), "#5ee08a");
    assert.equal(ringColor(75), "#ffb547");
    assert.equal(ringColor(95), "#ff5d5d");
    assert.equal(usageRing({claude: {windows: []}}), null);
    assert.equal(usageRing(null), null);
});

test("no ring when the usage feature is off", async () => {
    const api = {storage: {local: {get: async () => ({"usage.snapshot": {claude: {windows: [{id: "five_hour", usedPercent: 50}]}}, "core.modules": {usage: false}})}}};
    assert.equal(await usageIdlePicture(api, async () => ({16: 1}))(), null);
});

test("with no download the toolbar shows the usage ring, and a download takes over", async () => {
    const calls = [], timers = [], state = {items: []};
    const api = {
        runtime: {getManifest: () => ({action: {default_icon: {16: "i.png"}, default_title: "BongExtend"}}), getURL: (p) => p},
        action: {setIcon: async (v) => { calls.push(v.path ? "path" : v.imageData?.tag || "frame"); }, setTitle: async (v) => { calls.push("title:" + v.title); }},
        downloads: {search: async () => state.items, onCreated: {addListener() {}}, onChanged: {addListener() {}}, onErased: {addListener() {}}},
        storage: {local: {get: async () => ({})}, onChanged: {addListener() {}}}
    };
    const flush = () => new Promise((r) => setImmediate(r));
    const spinner = startDownloadSpinner(api, {setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer() {}, drawPercent: async () => ({tag: "dl"}), idle: async () => ({imageData: {tag: "usage"}, title: "Claude 5시간 40% 사용"})});
    await flush(); await flush();
    assert.ok(calls.includes("usage"), "usage ring painted when idle");
    assert.ok(calls.includes("title:BongExtend · Claude 5시간 40% 사용"));
    state.items = [{state: "in_progress", bytesReceived: 5, totalBytes: 10}];
    await spinner.check(); await flush(); await flush();
    assert.ok(calls.includes("dl"), "download progress wins while downloading");
    calls.length = 0; state.items = [];
    await spinner.check(); await flush(); await flush();
    assert.ok(calls.includes("usage"), "back to the usage ring after the download");
});
