import assert from "node:assert/strict";
import test from "node:test";
import {friendlyError, nextView, videoIdOf} from "../download-button.js";
import {startVideoHost} from "../../downloads/video.js";

test("only a watch page gives a video id", () => {
    assert.equal(videoIdOf("https://www.youtube.com/watch?v=HTPbHeqstT0&t=11s"), "HTPbHeqstT0");
    assert.equal(videoIdOf("https://www.youtube.com/watch?v=bad"), "");
    assert.equal(videoIdOf("https://www.youtube.com/results?search_query=x"), "");
});

test("the percentage never goes back when the sound follows the picture", () => {
    let view = nextView({}, {type: "started"});
    assert.equal(view.label, "준비 중…");
    view = nextView(view, {type: "progress", percent: 42.7});
    assert.equal(view.label, "받는 중 42%");
    view = nextView(view, {type: "progress", percent: 100});
    view = nextView(view, {type: "progress", percent: 3});
    assert.equal(view.label, "마무리 중…");
    assert.equal(nextView(view, {type: "done"}).kind, "done");
});

test("errors are plain Korean", () => {
    assert.match(friendlyError("ERROR: [youtube] x: Private video. Sign in"), /비공개/);
    assert.equal(friendlyError("다운로드가 중단됐어요."), "다운로드가 중단됐어요.");
    assert.match(friendlyError("ERROR: weird"), /다운로드하지 못했어요.*weird/);
});

test("the button request is limited to YouTube tabs and becomes a 4K download into Downloads", async () => {
    let listener, nativeMessage, gone;
    const sent = [], told = [], opened = [], state = {};
    const make = () => ({postMessage: (m) => sent.push(m), disconnect() {}, onMessage: {addListener: (f) => nativeMessage = f}, onDisconnect: {addListener: (f) => gone = f}});
    globalThis.chrome = {
        runtime: {id: "test", getURL: (p) => "chrome-extension://test/" + p, onMessage: {addListener: (f) => listener = f}, connectNative: make},
        storage: {local: {get: async (k) => ({[k]: state[k]}), set: async (v) => Object.assign(state, v)}},
        tabs: {sendMessage: async (id, m) => { told.push([id, m]); }, create: async (o) => { opened.push(o.url); }}
    };
    startVideoHost();
    const from = {id: "test", url: "https://www.youtube.com/watch?v=HTPbHeqstT0", frameId: 0, tab: {id: 7}};
    const ask = (message, sender = from) => new Promise((resolve) => { if (listener({type: "BONG_YT_VIDEO", ...message}, sender, resolve) === undefined) setImmediate(() => resolve("ignored")); });
    assert.equal(await ask({action: "download", videoId: "HTPbHeqstT0"}, {...from, url: "https://evil.example/"}), "ignored");
    assert.equal((await ask({action: "download", videoId: "../../x"})).ok, false);
    assert.equal((await ask({action: "download", videoId: "HTPbHeqstT0"})).ok, true);
    assert.deepEqual(sent, [{type: "download", url: "https://www.youtube.com/watch?v=HTPbHeqstT0", quality: "2160", folder: "downloads"}]);
    assert.equal((await ask({action: "download", videoId: "aqz-KE-bpKQ"})).ok, false);
    nativeMessage({type: "progress", percent: 10});
    assert.deepEqual(told.at(-1), [7, {type: "BONG_YT_STATUS", videoId: "HTPbHeqstT0", status: {type: "progress", percent: 10}}]);
    assert.equal((await ask({action: "state"})).busy, true);
    nativeMessage({type: "done", filename: "a.mkv"});
    assert.equal(told.at(-1)[1].status.type, "done");
    // 보조 프로그램이 없으면 설치 안내를 열어요.
    await ask({action: "download", videoId: "HTPbHeqstT0"});
    gone();
    assert.equal(told.at(-1)[1].status.type, "missing");
    assert.match(opened[0], /video-downloader\.html\?url=/);
});
