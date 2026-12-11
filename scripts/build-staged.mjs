// bun run build: 크롬이 지금 읽는 .output/chrome-mv3 를 비우지 않고 새 빌드를 넣어요.
// wxt 는 빌드를 시작할 때 결과 폴더를 통째로 지워요. 그 폴더를 크롬이 "압축해제된 확장"으로 쓰고 있으면
// 빌드하는 30초~1분 동안 서비스 워커가 못 깨어나 "Service worker registration failed. Status code: 3",
// "No SW" 같은 오류가 크롬 오류 목록에 쌓였어요. 그래서 .output/.stage 에 먼저 만들고 바뀐 파일만 옮겨요.
// 옮기는 순서: 새·바뀐 파일 → manifest.json·background.js(마지막) → 없어진 파일 지우기.
import {spawnSync} from "node:child_process";
import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync} from "node:fs";
import {dirname, join, relative} from "node:path";

const stageRoot = ".output/.stage";
const stage = join(stageRoot, "chrome-mv3");
const live = ".output/chrome-mv3";

const run = spawnSync(["wxt", "build", ...process.argv.slice(2)].join(" "), {stdio: "inherit", shell: true, env: {...process.env, BONG_STAGE: "1"}});
if (run.status !== 0) process.exit(run.status ?? 1);
if (!existsSync(join(stage, "manifest.json"))) { console.error(`빌드 결과가 없어요: ${stage}`); process.exit(1); }

const walk = (root) => { const out = []; const go = (d) => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) go(f); else out.push(relative(root, f)); } }; if (existsSync(root)) go(root); return out; };

const fresh = walk(stage);
const old = new Set(walk(live));
const same = (a, b) => { try { const sa = statSync(a), sb = statSync(b); return sa.size === sb.size && readFileSync(a).equals(readFileSync(b)); } catch { return false; } };
const last = new Set(["manifest.json", "background.js"]);
let copied = 0;
const put = (rel) => { const from = join(stage, rel), to = join(live, rel); if (same(from, to)) return; mkdirSync(dirname(to), {recursive: true}); copyFileSync(from, to); copied += 1; };
for (const rel of fresh) if (!last.has(rel)) put(rel);
for (const rel of last) if (fresh.includes(rel)) put(rel);
const keep = new Set(fresh);
let removed = 0;
for (const rel of old) if (!keep.has(rel)) { rmSync(join(live, rel), {force: true}); removed += 1; }
// 빈 폴더 정리
const prune = (d) => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) { prune(f); if (!readdirSync(f).length) rmSync(f, {recursive: true}); } } };
prune(live);
rmSync(stageRoot, {recursive: true, force: true});
console.log(`.output/chrome-mv3 갱신: 바뀐 파일 ${copied}개, 지운 파일 ${removed}개`);
