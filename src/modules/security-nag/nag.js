// 은행·카드 결제 화면이 띄우는 "보안프로그램을 설치해야 해요" 창(alert/confirm)을 띄우지 않고 '취소'로 넘겨요.
// 페이지(MAIN world)에서 돌아요. 다른 내용의 창은 그대로 둬요.

export const NAG_SCRIPT_ID = "bongextend-security-nag";
export const NAG_SCRIPT_FILE = "content-scripts/security-nag.js";
export const NAG_KEY = "core.blockSecurityNag";

const PROGRAM = /보안\s*(?:프로그램|모듈|솔루션)|키보드\s*보안|백신\s*프로그램/;
const INSTALL = /설치/;

export function isSecurityNag(message) {
    const text = String(message ?? "");
    return PROGRAM.test(text) && INSTALL.test(text);
}

export function installNagBlock(win) {
    if (!win || win.__bongextendSecurityNag) return false;
    try { Object.defineProperty(win, "__bongextendSecurityNag", {value: true}); } catch { win.__bongextendSecurityNag = true; }
    const origConfirm = win.confirm;
    const origAlert = win.alert;
    const log = message => { try { win.console?.info?.("[BongExtend] 보안프로그램 설치 안내 창을 막았어요:", String(message).slice(0, 80)); } catch { /* 무시 */ } };
    if (typeof origConfirm === "function") {
        win.confirm = function confirm(message) {
            if (isSecurityNag(message)) { log(message); return false; }
            return origConfirm.apply(this, arguments);
        };
    }
    if (typeof origAlert === "function") {
        win.alert = function alert(message) {
            if (isSecurityNag(message)) { log(message); return undefined; }
            return origAlert.apply(this, arguments);
        };
    }
    return true;
}
