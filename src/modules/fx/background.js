// 환율 탭 배지용 시세. 트레이딩뷰 표를 먼저 받고, 실패하면 기존 환율표로 돌아간다.

import {isModuleEnabled} from "../core-modules.js";
import {FX_BADGE_REFRESH_MS} from "./convert.js";
import {refreshStoredRates} from "./refresh.js";

const ALARM = "fx-rates";

// 트레이딩뷰 실시간 시세 서버는 확장 프로그램에서 온 연결(Origin: chrome-extension://…)을 403으로 거절해요.
// 그래서 BongExtend 창을 열 때마다 연결 실패 오류가 쌓였어요. 이 확장 프로그램이 여는 연결에만 Origin 을 트레이딩뷰 주소로 바꿔 보내요.
export const TV_ORIGIN_RULE_ID = 7301;
export function tradingViewOriginRule(extensionId) {
    return {
        id: TV_ORIGIN_RULE_ID,
        priority: 1,
        action: {type: "modifyHeaders", requestHeaders: [{header: "origin", operation: "set", value: "https://www.tradingview.com"}]},
        condition: {requestDomains: ["data.tradingview.com"], initiatorDomains: [extensionId], resourceTypes: ["websocket"]}
    };
}
async function allowQuoteStream() {
    try {
        await chrome.declarativeNetRequest.updateSessionRules({removeRuleIds: [TV_ORIGIN_RULE_ID], addRules: [tradingViewOriginRule(chrome.runtime.id)]});
    } catch (error) {
        console.warn("트레이딩뷰 실시간 시세 연결 규칙을 넣지 못했어요.", error);
    }
}

export function startFxBackground() {
    void allowQuoteStream();
    const minutes = Math.max(1, Math.round(FX_BADGE_REFRESH_MS / 60000));
    const tick = async () => {
        try {
            if (!(await isModuleEnabled("fx"))) return;
            await refreshStoredRates({
                storage: chrome.storage.local,
                fetchImpl: globalThis.fetch.bind(globalThis)
            });
        } catch (error) {
            console.error("환율표를 다시 받지 못했어요.", error);
        }
    };
    chrome.alarms.onAlarm.addListener((alarm) => {
        if (alarm.name === ALARM) void tick();
    });
    void chrome.alarms.create(ALARM, {periodInMinutes: minutes, delayInMinutes: minutes});
    void tick();
}
