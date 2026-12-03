// 메일 알림을 누르면 Gmail 웹 대신 BongExtend 메일 탭에서 그 메일을 열어요.
// 아이콘 아래 창(popup)을 잠깐 그 주소로 바꿔 열고 원래대로 돌려놓아요. 열 수 없으면 작은 창으로 열어요.
const SAFE_ID = /^[a-zA-Z0-9_-]{1,128}$/;

export function mailTabUrl({mail, naverMail} = {}) {
    const params = new URLSearchParams({tab: "gmail"});
    if (mail && SAFE_ID.test(String(mail))) params.set("mail", String(mail));
    if (naverMail && /^\d{1,30}$/.test(String(naverMail))) params.set("naverMail", String(naverMail));
    return `popup.html?${params}`;
}

export function createMailTabOpener({api = chrome, defaultPopup = "popup.html"} = {}) {
    let opening = Promise.resolve();
    const open = async (target) => {
        const url = mailTabUrl(target);
        const win = await api.windows.getLastFocused({windowTypes: ["normal"]}).catch(() => null);
        if (win?.id != null) {
            try {
                if (!win.focused || win.state === "minimized") await api.windows.update(win.id, {focused: true, ...(win.state === "minimized" ? {state: "normal"} : {})});
                await api.action.setPopup({popup: url});
                await api.action.openPopup({windowId: win.id});
                return "popup";
            } catch { /* 아래에서 작은 창으로 열어요. */ }
            finally { await api.action.setPopup({popup: defaultPopup}).catch(() => {}); }
        }
        await api.windows.create({url: api.runtime.getURL(`${url}&window=1`), type: "popup", width: 820, height: 640, focused: true});
        return "window";
    };
    return (target = {}) => {
        const result = opening.then(() => open(target));
        opening = result.catch(() => {});
        return result;
    };
}
