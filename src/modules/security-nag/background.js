import {NAG_KEY, NAG_SCRIPT_FILE, NAG_SCRIPT_ID} from "./nag.js";

const ALL_HTTPS = ["https://*/*"];

// 전체 https 권한을 허용했고 설정이 꺼져 있지 않을 때만 등록해요(기본은 켜짐).
export function startSecurityNagBlock(chromeApi = chrome) {
    const sync = async () => {
        try {
            const on = (await chromeApi.storage.local.get(NAG_KEY))[NAG_KEY] !== false;
            let granted = false;
            try { granted = await chromeApi.permissions.contains({origins: ALL_HTTPS}); } catch { granted = false; }
            const registered = await chromeApi.scripting.getRegisteredContentScripts({ids: [NAG_SCRIPT_ID]});
            if (!(on && granted)) {
                if (registered.length) await chromeApi.scripting.unregisterContentScripts({ids: [NAG_SCRIPT_ID]});
                return;
            }
            if (!registered.length) {
                await chromeApi.scripting.registerContentScripts([{
                    id: NAG_SCRIPT_ID, matches: ALL_HTTPS, js: [NAG_SCRIPT_FILE], allFrames: true, matchOriginAsFallback: true,
                    runAt: "document_start", world: "MAIN", persistAcrossSessions: true
                }]);
            }
        } catch (error) { console.warn("보안프로그램 안내 창 막기 등록을 갱신하지 못했어요.", error); }
    };
    void sync();
    chromeApi.storage.onChanged.addListener((changes, area) => { if (area === "local" && changes[NAG_KEY]) void sync(); });
    chromeApi.permissions.onAdded.addListener(() => void sync());
    chromeApi.permissions.onRemoved.addListener(() => void sync());
}
