import "@/modules/theme/theme.css";
import "@/modules/theme/ui.js";
import {canApplyVersion, checkLatestRelease, isBongExtendManifest, type LatestRelease} from "@/core/update/release";
import {installSession, pendingDecision, shouldAutoStartInstall, versionLine, type WriteProgress} from "@/core/update/installPlan";
import {fileKey, type PendingUpdate, type ZipFile} from "@/core/update/types";
import {extractAll} from "@/core/update/zip";
import {computeProgress, createMonotonic, pickTotalBytes, readAllWithProgress, type ProgressStage} from "@/core/update/progress";
import {INSTALL_STATE_KEY, withInstallLock, type InstallState} from "@/core/update/autoInstall";
import {isNewerVersion} from "@/core/update/availability";

const $ = (id: string) => document.getElementById(id);
const statusEl = $("status");
const errorEl = $("error");
const versionEl = $("ver");
const startButton = $("start") as HTMLButtonElement | null;
const resumeButton = $("resume") as HTMLButtonElement | null;

const setStatus = (text: string) => {
    if (statusEl) { statusEl.textContent = text; statusEl.classList.toggle("be-prism-current", text.startsWith("최신 버전이에요.")); }
};

const progressWrap = $("progress");
const progressBar = $("progressBar");
const progressText = $("progressText");
let monotonic = createMonotonic();
const BASE_TITLE = document.title || "BongExtend 업데이트";
const megabytes = (bytes: number) => (bytes / 1048576).toFixed(1);

const showProgress = (stage: ProgressStage, done = 0, total: number | null = null) => {
    const view = computeProgress(stage, done, total);
    const percent = monotonic(view.percent);
    if (progressWrap) {
        progressWrap.hidden = false;
        progressWrap.classList.toggle("indeterminate", percent === null);
        if (percent === null) progressWrap.removeAttribute("aria-valuenow");
        else progressWrap.setAttribute("aria-valuenow", String(Math.round(percent)));
    }
    if (progressBar) progressBar.style.width = percent === null ? "" : `${percent}%`;
    // 받는 중엔 용량(MB), 설치 중엔 파일 개수(n/n)를 같이 보여줘요.
    const detail = total && total > 0
        ? (stage === "write" ? `${done}/${total}` : stage === "download" ? `${megabytes(done)}/${megabytes(total)}MB` : "")
        : "";
    const percentText = percent === null ? "" : `${Math.floor(percent)}%`;
    if (progressText) progressText.textContent = percent === null ? "" : `전체 ${percentText}${detail ? ` · ${detail}` : ""}`;
    // 탭을 보고 있지 않아도 탭 이름만으로 진행 상황을 알 수 있게 제목에 넣어요.
    document.title = stage === "done" ? "✓ 업데이트 완료 · BongExtend"
        : percentText || detail ? `${[percentText, detail].filter(Boolean).join(" ")} · ${BASE_TITLE}` : BASE_TITLE;
    setStatus(view.label);
};

const resetProgress = () => {
    monotonic = createMonotonic();
    if (progressWrap) progressWrap.hidden = true;
    if (progressBar) progressBar.style.width = "0%";
    document.title = BASE_TITLE;
};

const setError = (text: string) => {
    if (errorEl) errorEl.textContent = text || "";
};

const showFirefox = () => {
    if (versionEl) versionEl.textContent = browser.runtime.getManifest().version;
    setStatus("파이어폭스용 설치 파일은 없어요. 업데이트는 크롬에서만 할 수 있어요.");
    document.querySelector(".note")?.setAttribute("hidden", "");
    if (startButton) startButton.hidden = true;
    if (resumeButton) resumeButton.hidden = true;
};

if (import.meta.env.FIREFOX) {
    showFirefox();
} else {
    const running = browser.runtime.getManifest().version;
    let release: LatestRelease | null = null;
    const automatic = new URLSearchParams(location.search).has('auto');
    const manualInstall = new URLSearchParams(location.search).get('manual') === '1';
    const publishInstall = async (phase: InstallState['phase'], message: string, version = release?.latest || running) => {
        await browser.storage.local.set({[INSTALL_STATE_KEY]: {version, phase, message}});
    };
    const needFolder = async (version: string) => {
        const message = '업데이트하려면 버튼을 한 번 눌러 주세요. 전에 고른 폴더가 있으면 다시 고르지 않아도 돼요. 크롬이 물으면 "항상 허용"을 고르면 다음부터는 저절로 돼요.';
        setStatus(message);
        await publishInstall('blocked', message, version);
        if (automatic) await browser.notifications.create('refresher-update-available', {
            type: 'basic', iconUrl: browser.runtime.getURL('/icons/128.png'), title: 'BongExtend 설치 폴더 설정', message
        }).catch(() => {});
    };

    const openDb = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
        const request = indexedDB.open("bongextend-install", 1);
        request.onupgradeneeded = () => {
            const db = request.result;
            for (const name of ["kv", "pending"]) {
                if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
            }
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
    });

    const idb = async <T>(store: string, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(store, mode);
            const request = fn(tx.objectStore(store));
            tx.oncomplete = () => {db.close(); resolve(request.result);};
            tx.onerror = () => {db.close(); reject(tx.error);};
        });
    };

    const loadDir = () => idb<FileSystemDirectoryHandle | undefined>("kv", "readonly", (store) => store.get("installDir")).catch(() => null);
    const saveDir = async (handle: FileSystemDirectoryHandle) => {
        await idb("kv", "readwrite", (store) => store.put(handle, "installDir"));
        localStorage.setItem("bongextend.installDirSaved", "1");
    };
    const loadPending = () => idb<PendingUpdate | undefined>("pending", "readonly", (store) => store.get("pending")).catch(() => null);
    const savePending = async (pending: PendingUpdate): Promise<void> => {
        await idb("pending", "readwrite", (store) => store.put(pending, "pending"));
    };
    const clearPending = () => idb("pending", "readwrite", (store) => store.delete("pending")).catch(() => undefined);

    class StepError extends Error {
        constructor(step: string, cause: unknown) {
            const detail = cause instanceof Error ? `${cause.name} - ${cause.message}` : String(cause);
            super(`${step}: ${detail}`);
            this.name = "StepError";
        }
    }

    const manifestText = async (dir: FileSystemDirectoryHandle): Promise<string> => {
        try {
            const handle = await dir.getFileHandle("manifest.json");
            return await (await handle.getFile()).text();
        } catch {
            return "";
        }
    };

    const verifyDir = async (dir: FileSystemDirectoryHandle) => {
        if (!isBongExtendManifest(await manifestText(dir))) {
            throw new Error("선택한 폴더는 BongExtend 확장 프로그램 폴더가 아니에요. chrome://extensions 에서 불러온 압축을 푼 BongExtend 폴더(manifest.json이 있는 곳)를 선택해 주세요. 다운로드나 바탕화면 폴더 자체는 크롬이 고르지 못하게 막아요.");
        }
    };

    const permissionGranted = async (dir: FileSystemDirectoryHandle): Promise<boolean> => {
        const options = {mode: "readwrite" as const};
        let state = await dir.queryPermission(options);
        if (state !== "granted") state = await dir.requestPermission(options);
        return state === "granted";
    };

    const getInstallDir = async (allowPick: boolean): Promise<FileSystemDirectoryHandle> => {
        const saved = await loadDir();
        if (saved && await permissionGranted(saved)) {
            try {
                await verifyDir(saved);
                return saved;
            } catch {
                // 저장된 폴더가 더 이상 BongExtend가 아니면 다시 고른다.
            }
        }

        if (!allowPick) {
            throw new Error("저장된 설치 폴더에 접근할 수 없어요. “폴더 고르고 업데이트 시작”을 다시 눌러 주세요.");
        }

        if (!window.showDirectoryPicker) {
            throw new Error("이 브라우저는 폴더 선택을 지원하지 않아요.");
        }

        setStatus("확장 프로그램 설치 폴더(압축을 푼 BongExtend 폴더)를 선택해 주세요…");
        let dir: FileSystemDirectoryHandle;
        try {
            dir = await window.showDirectoryPicker({mode: "readwrite", id: "bongextend-install"});
        } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") {
                const cancel = new Error("폴더 선택이 취소됐어요.");
                cancel.name = "AbortError";
                throw cancel;
            }
            throw new StepError("폴더 선택 실패", error);
        }

        await verifyDir(dir);
        await saveDir(dir);
        return dir;
    };

    const findGrantedInstallDir = async (): Promise<FileSystemDirectoryHandle | null> => {
        const saved = await loadDir();
        if (!saved) return null;
        try {
            if (await saved.queryPermission({mode: "readwrite"}) !== "granted") return null;
            await verifyDir(saved);
            return saved;
        } catch {
            return null;
        }
    };

    // 버튼을 누른 순간, 전에 고른 폴더가 있으면 그 폴더 권한만 다시 물어요(크롬 창에서 "항상 허용"을 고르면 다음부터는 묻지 않아요).
    // 저장된 폴더가 없거나 거절하면 null → 그때만 폴더 고르기 창을 열어요.
    const askSavedDir = async (): Promise<FileSystemDirectoryHandle | null> => {
        const saved = await loadDir();
        if (!saved) return null;
        try {
            if (await saved.requestPermission({mode: "readwrite"}) !== "granted") return null;
            await verifyDir(saved);
            return saved;
        } catch {
            return null;
        }
    };

    // 폴더에 이미 새 버전 파일이 들어 있으면(예: 직접 복사해 넣은 경우) 폴더를 고를 필요 없이 다시 불러오기만 하면 돼요.
    const versionOnDisk = async (): Promise<string> => {
        try {
            const response = await fetch(browser.runtime.getURL("/manifest.json"), {cache: "no-store"});
            return String((await response.json())?.version || "");
        } catch {
            return "";
        }
    };

    const readExisting = async (dir: FileSystemDirectoryHandle, path: string[]): Promise<Uint8Array | null> => {
        try {
            let current = dir;
            for (const part of path.slice(0, -1)) current = await current.getDirectoryHandle(part);
            const handle = await current.getFileHandle(path.at(-1)!);
            return new Uint8Array(await (await handle.getFile()).arrayBuffer());
        } catch {
            return null;
        }
    };

    const writeOne = async (dir: FileSystemDirectoryHandle, file: ZipFile) => {
        const name = fileKey(file);
        try {
            let current = dir;
            for (const part of file.path.slice(0, -1)) {
                current = await current.getDirectoryHandle(part, {create: true});
            }
            const handle = await current.getFileHandle(file.path.at(-1)!, {create: true});
            const writable = await handle.createWritable();
            try {
                const copy = new ArrayBuffer(file.data.byteLength);
                new Uint8Array(copy).set(file.data);
                await writable.write(copy);
                await writable.close();
            } catch (error) {
                await writable.abort().catch(() => undefined);
                throw error;
            }
        } catch (error) {
            throw new StepError(`쓰기 실패(${name})`, error);
        }
    };

    const reportProgress = (progress: WriteProgress) => {
        showProgress("write", progress.done, progress.total);
        if (progress.skipped) setStatus(`${statusEl?.textContent ?? ""} · 변경 없는 ${progress.skipped}개 건너뜀`);
    };

    const manifestVersionOf = (files: ZipFile[]): string => {
        const manifest = files.find((file) => fileKey(file) === "manifest.json");
        if (!manifest) return "";
        try {
            const version = JSON.parse(new TextDecoder().decode(manifest.data)).version;
            return typeof version === "string" ? version : "";
        } catch {
            return "";
        }
    };

    const installFiles = async (dir: FileSystemDirectoryHandle, files: ZipFile[], to: string) => {
        if (manifestVersionOf(files) !== to || !files.some(file => fileKey(file) === 'manifest.json' && isBongExtendManifest(new TextDecoder().decode(file.data)))) {
            throw new Error('저장된 업데이트 파일의 버전과 내용을 확인하지 못했어요. 새로 업데이트해 주세요.');
        }
        await withInstallLock(navigator.locks, async () => {
            await verifyDir(dir);
            await publishInstall('working', `${to} 파일을 설치하고 있어요.`, to);
            const result = await installSession({
                files,
                toVersion: to,
                savePending,
                clearPending,
                readExisting: (path) => readExisting(dir, path),
                writeOne: (file) => writeOne(dir, file),
                onProgress: reportProgress
            });
            if (result.aborted) return;

            showProgress("done");
            setStatus(`${versionLine(running, to)} 업데이트 완료, 다시 로드해요`);
            await publishInstall('done', `${to} 업데이트를 마쳤어요. 확장을 다시 불러와요.`, to);
            setTimeout(() => browser.runtime.reload(), 800);
        }, () => setStatus('다른 업데이트 화면에서 이미 설치 중이에요. 완료될 때까지 기다려 주세요.'));
    };

    const normalizePending = (value: PendingUpdate | null | undefined): PendingUpdate | null => {
        if (!value || !Array.isArray(value.files)) return value ?? null;
        return {
            version: value.version,
            files: value.files.map((file) => ({
                path: file.path,
                data: file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data)
            }))
        };
    };

    const init = async () => {
        if (automatic && !manualInstall && (await browser.storage.local.get('core.update:autoCheck'))['core.update:autoCheck'] === false) {
            setStatus('자동 업데이트가 꺼져 있어요. 설정에서 다시 켤 수 있어요.');
            return;
        }
        const pending = normalizePending(await loadPending());
        const decision = pendingDecision(pending, running);
        if (decision === "clear") await clearPending();
        if (decision === "resume" && pending && resumeButton && versionEl) {
            versionEl.textContent = versionLine(running, pending.version);
            setStatus("이전 업데이트가 중간에 멈췄어요. 아래 버튼을 눌러 마저 설치해 주세요.");
            resumeButton.hidden = false;
            const dir = await findGrantedInstallDir();
            if (dir) {
                resumeButton.disabled = true;
                try {await installFiles(dir, pending.files, pending.version);} catch (error) {showFail(error); resumeButton.disabled = false;}
            } else await needFolder(pending.version);
            return;
        }

        try {
            release = await checkLatestRelease(running);
            if (versionEl) versionEl.textContent = release.upToDate ? running : versionLine(running, release.latest);
            if (release.upToDate) {
                setStatus(release.message);
                await publishInstall('done', release.message);
                return;
            }
            if (!release.assetUrl) {
                setStatus(release.message);
                setError("릴리스에 Chrome용 zip(*-chrome.zip)이 없어요.");
                await publishInstall('error', 'Chrome용 설치 파일이 아직 없어요. 다음 확인 때 다시 시도해요.');
                return;
            }
            const onDisk = await versionOnDisk();
            if (onDisk && onDisk !== running && !isNewerVersion(release.latest, onDisk)) {
                const message = `${onDisk} 새 버전이 이미 BongExtend 폴더에 있어요. 다시 불러올게요.`;
                setStatus(message);
                await publishInstall('done', message, onDisk);
                setTimeout(() => browser.runtime.reload(), 800);
                return;
            }
            setStatus("업데이트를 확인했어요.");
            if (startButton) startButton.disabled = false;
            const savedDir = await findGrantedInstallDir();
            if (shouldAutoStartInstall({updateAvailable: true, pending: decision, directoryPermission: savedDir ? "granted" : "missing"})) {
                setStatus("저장된 BongExtend 폴더를 확인했어요. 업데이트를 바로 설치해요.");
                void runUpdate(savedDir!);
            } else {
                await needFolder(release.latest);
            }
        } catch (error) {
            if (decision !== "resume") {
                setStatus("업데이트 정보를 가져오지 못했어요.");
                setError(error instanceof Error ? error.message : "");
                await publishInstall('error', error instanceof Error ? error.message : '업데이트 확인에 실패했어요.');
            }
        }
    };

    const showFail = (error: unknown) => {
        const cancel = error instanceof Error && error.name === "AbortError";
        if (progressWrap) progressWrap.classList.remove("indeterminate");
        setStatus(cancel ? "폴더 선택이 취소됐어요." : "업데이트하지 못했어요.");
        if (!cancel) {
            setError(error instanceof Error ? error.message : String(error));
        }
        void publishInstall(cancel ? 'blocked' : 'error', cancel ? '폴더 선택을 기다리고 있어요.' : '업데이트에 실패했어요. 다음 자동 확인 때 다시 시도해요.').catch(() => {});
    };

    const runUpdate = async (savedDir?: FileSystemDirectoryHandle, selectedDir?: Promise<FileSystemDirectoryHandle>) => {
        if (!startButton || !release?.assetUrl) return;
        startButton.disabled = true;
        setError("");

        try {
            const dir = savedDir || (selectedDir ? await selectedDir : await getInstallDir(true));
            if (selectedDir) {
                await verifyDir(dir);
                await saveDir(dir);
            }
            resetProgress();
            await publishInstall('working', `${release.latest} 새 버전을 내려받고 있어요.`);
            showProgress("download", 0, release.assetSize);
            let bytes: ArrayBuffer;
            try {
                const response = await fetch(release.assetUrl, {signal: AbortSignal.timeout(120_000)});
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const total = pickTotalBytes(response.headers.get("content-length"), release.assetSize);
                if (response.body) {
                    bytes = await readAllWithProgress(response.body.getReader(), (received) => showProgress("download", received, total));
                } else {
                    bytes = await response.arrayBuffer();
                }
                showProgress("download", bytes.byteLength, total ?? bytes.byteLength);
            } catch (error) {
                throw new StepError("다운로드 실패", error);
            }

            showProgress("unzip");
            let files: ZipFile[];
            try {
                files = await extractAll(bytes);
            } catch (error) {
                throw new StepError("압축 해제 실패", error);
            }

            const manifest = files.find((file) => fileKey(file) === "manifest.json");
            const text = manifest ? new TextDecoder().decode(manifest.data) : "";
            if (!isBongExtendManifest(text)) throw new Error("다운로드한 zip이 BongExtend가 아니에요.");

            const to = manifestVersionOf(files) || release.latest;
            if (!canApplyVersion(running, to)) {
                throw new Error("다운로드한 버전이 지금 버전보다 높지 않아요.");
            }

            await installFiles(dir, files, to);
        } catch (error) {
            showFail(error);
            startButton.disabled = false;
        }
    };
    startButton?.addEventListener("click", () => {
        if (!window.showDirectoryPicker) {
            void runUpdate(undefined, Promise.reject(new Error("이 브라우저는 폴더 선택을 지원하지 않아요.")));
            return;
        }
        void (async () => {
            // 전에 고른 폴더가 있으면 폴더를 다시 고르지 않고 권한만 다시 받아요.
            const saved = await askSavedDir();
            if (saved) { void runUpdate(saved); return; }
            const selectedDir = window.showDirectoryPicker({mode: "readwrite", id: "bongextend-install"});
            void runUpdate(undefined, selectedDir);
        })();
    });

    resumeButton?.addEventListener("click", async () => {
        if (!resumeButton) return;
        resumeButton.disabled = true;
        setError("");
        if (!window.showDirectoryPicker) {
            setError("이 브라우저는 폴더 선택을 지원하지 않아요.");
            resumeButton.disabled = false;
            return;
        }
        const saved = await askSavedDir();
        const selectedDir = saved ? Promise.resolve(saved) : window.showDirectoryPicker({mode: "readwrite", id: "bongextend-install"});

        try {
            const pending = normalizePending(await loadPending());
            if (pendingDecision(pending, running) !== "resume" || !pending) {
                setStatus("이어서 할 업데이트가 없어요.");
                await clearPending();
                return;
            }

            const dir = await selectedDir;
            await verifyDir(dir);
            await saveDir(dir);
            resetProgress();
            showProgress("unzip");
            await installFiles(dir, pending.files, pending.version);
        } catch (error) {
            showFail(error);
            resumeButton.disabled = false;
        }
    });

    void init();
}
