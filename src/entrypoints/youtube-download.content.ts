// @ts-ignore plain JS shared with the worker and tests
import {installDownloadButton} from "@/modules/youtube/download-button.js";

// 유튜브 영상 화면의 '다운로드' 버튼. 백그라운드가 권한이 있을 때만 런타임에 등록해요.
export default defineContentScript({
    // 빌드용 값이에요(필수 권한이 늘지 않게 이미 있는 주소만 적어요). 실제 범위는 백그라운드가 런타임에 등록해요.
    matches: ["https://mail.google.com/*"],
    registration: "runtime",
    runAt: "document_idle",
    main() {
        const flag = "__bongextendYoutubeDownload";
        const scope = globalThis as unknown as Record<string, boolean | undefined>;
        if (scope[flag]) return;
        scope[flag] = true;
        installDownloadButton(window, {
            send: (message: object) => chrome.runtime.sendMessage({type: "BONG_YT_VIDEO", ...message}),
            onStatus: (listener: (message: unknown) => void) => chrome.runtime.onMessage.addListener((message, sender) => {
                if (sender.id === chrome.runtime.id && message?.type === "BONG_YT_STATUS") listener(message);
            })
        });
    }
});
