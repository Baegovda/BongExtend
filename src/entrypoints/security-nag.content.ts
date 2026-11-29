// @ts-ignore plain JS shared with the worker and tests
import {installNagBlock} from "@/modules/security-nag/nag.js";

// 은행·카드 결제 화면의 "보안프로그램 설치" 안내 창 막기. 백그라운드가 권한이 있을 때만 런타임에 등록해요.
export default defineContentScript({
    // 빌드용 값이에요(필수 권한이 늘지 않게 이미 있는 주소만 적어요). 실제 범위는 백그라운드가 런타임에 등록해요.
    matches: ["https://mail.google.com/*"],
    registration: "runtime",
    world: "MAIN",
    runAt: "document_start",
    main() {
        installNagBlock(window);
    }
});
