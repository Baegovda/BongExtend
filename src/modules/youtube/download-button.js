// 유튜브 영상 화면에 '다운로드' 버튼을 붙여요. 누르면 PC 보조 프로그램이 최대 4K로 다운로드 폴더에 바로 저장해요.
// 실제로 받는 일은 배경(src/modules/downloads/video.js)이 해요. 여기서는 영상 번호만 보내고 상태를 받아 그려요.
export const YOUTUBE_DOWNLOAD_ID = "bongextend-youtube-download";
export const YOUTUBE_DOWNLOAD_FILE = "content-scripts/youtube-download.js";
const HOST_ID = "bongextend-yt-download";
const DONE_MS = 6000;
const NOTE_MS = 9000;

export function videoIdOf(href) {
    try {
        const url = new URL(href);
        const id = url.pathname === "/watch" ? url.searchParams.get("v") || "" : "";
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : "";
    } catch { return ""; }
}

// yt-dlp의 영어 오류를 쉬운 말로 바꿔요. 모르는 오류는 원문을 뒤에 붙여요.
export function friendlyError(message) {
    const text = String(message || "").trim();
    const low = text.toLowerCase();
    if (!text) return "다운로드하지 못했어요. 잠시 뒤 다시 눌러 주세요.";
    if (low.includes("not a bot")) return "유튜브가 잠시 막았어요. 조금 뒤에 다시 눌러 주세요.";
    if (low.includes("confirm your age") || low.includes("age-restricted")) return "나이 확인이 필요한 영상이라 받을 수 없어요.";
    if (low.includes("private video")) return "비공개 영상이라 받을 수 없어요.";
    if (low.includes("members-only") || low.includes("join this channel")) return "멤버십 전용 영상이라 받을 수 없어요.";
    if (low.includes("video unavailable") || low.includes("not available")) return "지금은 볼 수 없는 영상이라 받을 수 없어요.";
    if (low.includes("live event will begin") || low.includes("premieres in")) return "아직 시작하지 않은 영상이에요.";
    if (low.includes("no space left") || low.includes("not enough space")) return "디스크 공간이 부족해요. 자리를 비우고 다시 눌러 주세요.";
    return /[가-힣]/.test(text) ? text : `다운로드하지 못했어요. (${text.slice(0, 160)})`;
}

// 배경이 알려 준 상태 → 버튼 모습. 영상과 소리를 차례로 받아서 퍼센트가 두 번 올라가요. 그래서 한 번 오른 값은 내리지 않아요.
export function nextView(previous, status) {
    switch (status?.type) {
        case "started":
        case "connecting": return previous.kind === "progress" ? previous : {kind: "busy", label: "준비 중…", percent: 0};
        case "progress": {
            const value = Math.max(0, Math.min(100, Number(status.percent) || 0));
            const peak = Math.max(previous.kind === "progress" ? previous.percent : 0, value);
            return {kind: "progress", percent: peak, label: peak >= 100 ? "마무리 중…" : `받는 중 ${Math.floor(peak)}%`};
        }
        case "done": return {kind: "done", label: "저장 완료", percent: 0};
        case "missing": return {kind: "error", label: "다시 받기", percent: 0, note: "처음 한 번 PC 연결이 필요해요. 새로 열린 창의 안내를 따라 주세요."};
        case "error": return {kind: "error", label: "다시 받기", percent: 0, note: friendlyError(status.message)};
        default: return {kind: "idle", label: "다운로드", percent: 0};
    }
}

// 창이 좁으면 유튜브 버튼 줄이 넘치지 않게 그림만 보여요.
const COMPACT_BELOW = 800;
// 유튜브의 색 변수(--yt-spec-…)는 이름이 자주 바뀌어서 쓰지 않아요. 어두운 화면은 <html dark>로 알아봐요.
const CSS = `
:host{--fg:#0f0f0f;--chip:rgba(0,0,0,.05);--hover:rgba(0,0,0,.1);display:inline-flex;position:relative;margin-left:8px;flex:none;font-family:Roboto,"Noto Sans KR",Arial,sans-serif}
:host-context(html[dark]){--fg:#f1f1f1;--chip:rgba(255,255,255,.1);--hover:rgba(255,255,255,.2)}
button{font-family:inherit;border:0;cursor:pointer;color:var(--fg)}
.main{position:relative;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:40px;height:40px;padding:0 16px 0 12px;border-radius:20px;white-space:nowrap;font-size:14px;font-weight:500;background:var(--chip)}
:host(.compact) .main{padding:0 10px}
:host(.compact) .label{display:none}
.main:hover:not(:disabled){background:var(--hover)}
.main:disabled{cursor:default}
.main:focus-visible,.stop:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.fill{position:absolute;inset:0 auto 0 0;width:0;background:rgba(62,166,255,.38);transition:width .3s}
svg{position:relative;width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.label{position:relative;font-variant-numeric:tabular-nums}
.stop{width:40px;height:40px;margin-left:4px;padding:10px;border-radius:50%;background:transparent}
.stop:hover{background:var(--hover)}
.note{position:absolute;top:48px;left:0;cursor:pointer;z-index:3000;width:max-content;max-width:300px;padding:10px 14px;border-radius:10px;background:#212121;color:#fff;font-size:13px;line-height:1.5;box-shadow:0 4px 16px rgba(0,0,0,.4);word-break:keep-all;overflow-wrap:anywhere}
[hidden]{display:none!important}`;
const PATHS = {idle: "M12 4v11M7 10.5l5 5 5-5M5 20h14", done: "M5 12.5l4.5 4.5L19 7.5", error: "M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5", stop: "M6 6l12 12M18 6L6 18"};

export function installDownloadButton(win, {send, onStatus}) {
    const doc = win.document;
    let host = null, parts = null, view = nextView({}, null), videoId = "", asked = 0, cancelling = false, resetTimer = null, noteTimer = null;

    const icon = (path) => {
        const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        const line = doc.createElementNS("http://www.w3.org/2000/svg", "path");
        line.setAttribute("d", path);
        svg.append(line);
        return {svg, line};
    };
    const build = () => {
        host = doc.createElement("div");
        host.id = HOST_ID;
        const root = host.attachShadow({mode: "open"});
        const make = (tag, name) => { const el = doc.createElement(tag); el.className = name; return el; };
        const style = doc.createElement("style");
        style.textContent = CSS;
        const main = make("button", "main"), stop = make("button", "stop"), fill = make("span", "fill"), label = make("span", "label"), note = make("div", "note");
        const mainIcon = icon(PATHS.idle), stopIcon = icon(PATHS.stop);
        main.type = stop.type = "button";
        note.setAttribute("role", "status");
        stop.title = "다운로드 멈추기";
        stop.setAttribute("aria-label", stop.title);
        main.append(fill, mainIcon.svg, label);
        stop.append(stopIcon.svg);
        root.append(style, main, stop, note);
        // 사용자가 직접 누른 것만 받아요(페이지 코드가 흉내 낸 클릭은 무시해요).
        main.addEventListener("click", (event) => { if (event.isTrusted) void start(); });
        stop.addEventListener("click", (event) => { if (event.isTrusted) { cancelling = true; void send({action: "cancel"}); } });
        note.addEventListener("click", () => { note.hidden = true; });
        parts = {main, stop, fill, label, note, line: mainIcon.line};
        paint();
    };
    const paint = () => {
        if (!parts) return;
        const busy = view.kind === "busy" || view.kind === "progress";
        parts.label.textContent = view.label;
        parts.main.disabled = busy;
        parts.main.setAttribute("aria-label", view.label);
        parts.main.title = busy ? view.label : "최대 4K로 다운로드 폴더에 저장해요";
        parts.stop.hidden = !busy;
        parts.fill.style.width = view.kind === "progress" ? `${view.percent}%` : "0";
        parts.line.setAttribute("d", PATHS[view.kind] || PATHS.idle);
        parts.note.hidden = !view.note;
        parts.note.textContent = view.note || "";
    };
    const show = (next) => {
        view = next;
        win.clearTimeout(resetTimer);
        win.clearTimeout(noteTimer);
        if (view.kind === "done") resetTimer = win.setTimeout(() => show(nextView({}, null)), DONE_MS);
        if (view.note) noteTimer = win.setTimeout(() => { if (parts) parts.note.hidden = true; }, NOTE_MS);
        paint();
    };
    const apply = (status) => {
        if (cancelling && ["error", "missing", "done"].includes(status?.type)) {
            cancelling = false;
            if (status.type !== "done") { show(nextView({}, null)); return; }
        }
        show(nextView(view, status));
    };
    async function start() {
        if (!videoId || view.kind === "busy" || view.kind === "progress") return;
        const id = videoId;
        cancelling = false;
        show({kind: "busy", label: "준비 중…", percent: 0});
        let reply;
        try { reply = await send({action: "download", videoId: id}); }
        catch { reply = {ok: false, message: "BongExtend가 새로 바뀌었어요. 이 페이지를 새로고침해 주세요."}; }
        if (!reply?.ok && id === videoId) show(nextView({}, {type: "error", message: reply?.message}));
    }
    // 유튜브는 페이지를 새로 열지 않고 영상만 바꿔서, 주소가 바뀔 때마다 버튼을 다시 맞춰요.
    const sync = async () => {
        const id = videoIdOf(win.location.href);
        if (id !== videoId) {
            videoId = id;
            cancelling = false;
            host?.remove();
            host = parts = null;
            show(nextView({}, null));
            if (id) {
                const ticket = ++asked;
                let state = null;
                try { state = await send({action: "state"}); } catch { /* 배경이 답하지 않으면 버튼을 달지 않아요. */ }
                if (ticket !== asked || id !== videoId) return;
                if (!state?.ok) { videoId = ""; return; }
                if (!state.enabled) return;
                build();
                if (state.busy && state.videoId === id) apply(state.status);
            }
        }
        if (!host) return;
        // 구독 버튼 바로 옆. 좋아요 줄에 넣으면 좁은 창에서 줄이 두 줄로 어긋나요.
        const box = doc.querySelector("ytd-watch-metadata"), place = box?.querySelector("#owner");
        if (!place) return;
        if (host.parentNode !== place) place.append(host);
        host.classList.toggle("compact", box.getBoundingClientRect().width < COMPACT_BELOW);
    };
    onStatus((message) => { if (host && message.videoId === videoId) apply(message.status); });
    doc.addEventListener("yt-navigate-finish", () => void sync());
    const timer = win.setInterval(() => void sync(), 1000);
    void sync();
    return {sync, stop: () => { win.clearInterval(timer); host?.remove(); }};
}
