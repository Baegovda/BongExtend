// 도구막대 아이콘 둘레의 원을 Claude 사용량만큼 채워요(다운로드가 없을 때만). 5시간 한도를 기준으로 해요.
import {USAGE_SNAPSHOT_KEY} from "./usage.js";

// 많이 쓸수록 초록 → 노랑 → 빨강으로 바뀌어요.
export const ringColor = (used) => used >= 90 ? "#ff5d5d" : used >= 70 ? "#ffb547" : "#5ee08a";

// 저장된 사용량 → {percent, color, title} (Claude 값이 없으면 null)
export function usageRing(snapshot) {
    const windows = Array.isArray(snapshot?.claude?.windows) ? snapshot.claude.windows : [];
    const main = windows.find((item) => item?.id === "five_hour") || windows[0];
    const used = Number(main?.usedPercent);
    if (!main || !Number.isFinite(used)) return null;
    const percent = Math.min(100, Math.max(0, Math.round(used)));
    const week = windows.find((item) => item?.id === "seven_day");
    const parts = [`Claude ${main.label || "5시간"} ${percent}% 사용`];
    if (week && week !== main && Number.isFinite(Number(week.usedPercent))) parts.push(`${week.label || "주간"} ${Math.round(Number(week.usedPercent))}%`);
    return {percent, color: ringColor(percent), title: parts.join(" · ")};
}

// 다운로드 스피너의 idle 그림: 사용량 기능이 켜져 있고 Claude 값이 있을 때만 원을 그려요.
export function usageIdlePicture(api, draw) {
    return async () => {
        const stored = await api.storage.local.get([USAGE_SNAPSHOT_KEY, "core.modules"]);
        if (stored["core.modules"]?.usage === false) return null;
        const ring = usageRing(stored[USAGE_SNAPSHOT_KEY]);
        if (!ring) return null;
        return {imageData: await draw(ring.percent, ring.color), title: ring.title};
    };
}
