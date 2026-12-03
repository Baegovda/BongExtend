import test from "node:test";
import assert from "node:assert/strict";
import {createMailTabOpener, mailTabUrl} from "../open-mail-tab.js";

test("the mail tab address carries only a safe mail id", () => {
    assert.equal(mailTabUrl({mail: "18c0abc"}), "popup.html?tab=gmail&mail=18c0abc");
    assert.equal(mailTabUrl({naverMail: "123"}), "popup.html?tab=gmail&naverMail=123");
    assert.equal(mailTabUrl({mail: "x\"><script>", naverMail: "abc"}), "popup.html?tab=gmail");
});

function fakeApi({failPopup = false, win = {id: 7, focused: false, state: "normal"}} = {}) {
    const calls = [];
    return {calls, api: {
        windows: {getLastFocused: async () => win, update: async (id, v) => calls.push(["focus", id, v.focused]), create: async (v) => calls.push(["window", v.url])},
        action: {setPopup: async (v) => calls.push(["setPopup", v.popup]), openPopup: async (v) => { if (failPopup) throw new Error("no"); calls.push(["openPopup", v.windowId]); }},
        runtime: {getURL: (p) => "chrome-extension://x/" + p}
    }};
}

test("clicking a mail notification opens that mail in the BongExtend mail tab and restores the popup", async () => {
    const f = fakeApi();
    assert.equal(await createMailTabOpener({api: f.api})({mail: "abc"}), "popup");
    assert.deepEqual(f.calls, [["focus", 7, true], ["setPopup", "popup.html?tab=gmail&mail=abc"], ["openPopup", 7], ["setPopup", "popup.html"]]);
});

test("when the popup cannot open, a small BongExtend window opens instead", async () => {
    const f = fakeApi({failPopup: true});
    assert.equal(await createMailTabOpener({api: f.api})({naverMail: "5"}), "window");
    assert.deepEqual(f.calls.at(-1), ["window", "chrome-extension://x/popup.html?tab=gmail&naverMail=5&window=1"]);
    assert.deepEqual(f.calls.at(-2), ["setPopup", "popup.html"], "popup is restored first");
});
