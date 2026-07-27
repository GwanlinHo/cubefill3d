// records.js - 本地紀錄與設定（localStorage），無帳號、無連線
const RECORDS_KEY = 'cubefill3d.records';
const SETTINGS_KEY = 'cubefill3d.settings';

const EMPTY = () => ({ best: null, cleared: 0, totalTime: 0, streak: 0, bestStreak: 0 });

function safeParse(raw, fallback) {
    if (!raw) return fallback;
    try {
        const v = JSON.parse(raw);
        return (v && typeof v === 'object') ? v : fallback;
    } catch (e) {
        return fallback;
    }
}

export function loadRecords() {
    const stored = safeParse(localStorage.getItem(RECORDS_KEY), {});
    const out = {};
    for (const key of ['easy', 'advanced', 'hard']) {
        out[key] = Object.assign(EMPTY(), stored[key] || {});
    }
    return out;
}

export function saveRecords(records) {
    try {
        localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
    } catch (e) {
        // 儲存空間不可用時靜默略過，不影響遊玩
    }
}

/** 完成一關：更新最佳/平均/完成數/連勝 */
export function recordClear(difficulty, elapsedMs) {
    const records = loadRecords();
    const r = records[difficulty];
    r.cleared += 1;
    r.totalTime += elapsedMs;
    if (r.best === null || elapsedMs < r.best) r.best = elapsedMs;
    r.streak += 1;
    if (r.streak > r.bestStreak) r.bestStreak = r.streak;
    saveRecords(records);
    return records;
}

/** 放棄目前關卡（未完成就換題）：連勝歸零 */
export function recordAbandon(difficulty) {
    const records = loadRecords();
    records[difficulty].streak = 0;
    saveRecords(records);
    return records;
}

export function resetRecords() {
    try {
        localStorage.removeItem(RECORDS_KEY);
    } catch (e) { /* 忽略 */ }
    return loadRecords();
}

export const THEMES = ['warm', 'dark'];

export function loadSettings() {
    const s = Object.assign(
        { sound: true, theme: 'warm' },
        safeParse(localStorage.getItem(SETTINGS_KEY), {})
    );
    if (!THEMES.includes(s.theme)) s.theme = 'warm';
    return s;
}

export function saveSettings(settings) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (e) { /* 忽略 */ }
}

/** 毫秒格式化為 mm:ss（超過一小時顯示 h:mm:ss） */
export function formatTime(ms) {
    if (ms === null || ms === undefined) return '--:--';
    const total = Math.floor(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
}
