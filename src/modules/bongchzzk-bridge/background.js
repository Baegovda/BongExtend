// BongChzzk 로그인 다리: 네이버 로그인 쿠키(NID_AUT, NID_SES)를 이 PC에서 돌아가는 BongChzzk 앱(127.0.0.1)으로만 보내요.
// 앱이 꺼져 있으면 조용히 실패하고, 로그인이 안 돼 있으면 아무것도 보내지 않아요.
import {isModuleEnabled} from "../core-modules.js";

export const BRIDGE_ORIGIN = "http://127.0.0.1:47653";
export const BRIDGE_ALARM = "bongchzzk-bridge";
export const COOKIE_URLS = ["https://chzzk.naver.com", "https://www.naver.com"];
const NAMES = ["NID_AUT", "NID_SES"];
const DEBOUNCE_MS = 3000;
const TIMEOUT_MS = 4000;

export async function readLogin(cookies = chrome.cookies) {
    const out = {};
    for (const name of NAMES) {
        let value = "";
        for (const url of COOKIE_URLS) {
            try { value = (await cookies.get({url, name}))?.value || ""; } catch { value = ""; }
            if (value) break;
        }
        if (!value) {
            try {
                const rows = await cookies.getAll({domain: ".naver.com", name});
                value = rows?.find((row) => row?.value)?.value || "";
            } catch { value = ""; }
        }
        out[name] = value;
    }
    return out.NID_AUT && out.NID_SES ? {nid_aut: out.NID_AUT, nid_ses: out.NID_SES} : null;
}

export function createBridge({cookies = chrome.cookies, fetchImpl = (...args) => fetch(...args), enabled = () => isModuleEnabled("bongchzzk"), log = (message) => console.debug(message)} = {}) {
    let lastKey = "";
    let lastOk = true;
    let busy = null;
    let warned = false;

    const run = async ({force = false} = {}) => {
        try { if (!(await enabled())) return false; } catch { return false; }
        const login = await readLogin(cookies);
        if (!login) { lastKey = ""; lastOk = true; return false; }
        const key = `${login.nid_aut}\n${login.nid_ses}`;
        if (!force && lastOk && key === lastKey) return true;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        try {
            const response = await fetchImpl(`${BRIDGE_ORIGIN}/login`, {
                method: "POST",
                headers: {"Content-Type": "application/json", "X-BongChzzk": "1"},
                body: JSON.stringify(login),
                signal: controller.signal,
                cache: "no-store"
            });
            const body = response.ok ? await response.json().catch(() => null) : null;
            lastOk = body?.ok === true;
        } catch {
            lastOk = false;
        } finally { clearTimeout(timer); }
        lastKey = key;
        if (!lastOk && !warned) { warned = true; log("BongChzzk 앱에 연결하지 못했어요(앱이 꺼져 있을 수 있어요)."); }
        if (lastOk) warned = false;
        return lastOk;
    };
    // 동시에 두 번 보내지 않아요.
    const send = (options) => {
        if (!busy) busy = run(options).catch(() => false).finally(() => { busy = null; });
        return busy;
    };
    // 1분 알람: 지난번에 실패했거나 쿠키 값이 바뀐 때만 보내요(send가 그 판단을 해요).
    const tick = () => send();
    return {send, tick, state: () => ({lastOk, lastKey})};
}

export function startBongChzzkBridge({chromeApi = chrome, setTimer = setTimeout, clearTimer = clearTimeout} = {}) {
    const bridge = createBridge({cookies: chromeApi.cookies});
    let timer = 0;
    const later = () => { clearTimer(timer); timer = setTimer(() => void bridge.send(), DEBOUNCE_MS); };
    try {
        chromeApi.cookies.onChanged.addListener(({cookie}) => {
            if (cookie && NAMES.includes(cookie.name) && /(^|\.)naver\.com$/.test(cookie.domain || "")) later();
        });
        chromeApi.alarms.onAlarm.addListener((alarm) => { if (alarm?.name === BRIDGE_ALARM) void bridge.tick(); });
        void chromeApi.alarms.create(BRIDGE_ALARM, {delayInMinutes: 1, periodInMinutes: 1});
        chromeApi.storage.onChanged.addListener((changes, area) => { if (area === "local" && changes["core.modules"]) later(); });
    } catch { /* 권한이 없으면 이 기능만 쉬어요. */ }
    void bridge.send({force: true});
    return bridge;
}
