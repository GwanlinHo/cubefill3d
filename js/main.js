// main.js - 遊戲流程與輸入控制
import { generatePuzzle, DIFFICULTIES } from './core/generator.js';
import { GameState } from './core/gamestate.js';
import { rotateAxis, normalize, keyOf } from './core/polycube.js';
import { View3D } from './engine/view3d.js';
import { drawPolycube } from './ui/thumbnail.js';
import { Sound } from './ui/sound.js';
import {
    loadRecords, recordClear, recordAbandon, resetRecords,
    loadSettings, saveSettings, formatTime, THEMES,
} from './ui/records.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

// 取回積木需長按；移動超過門檻視為拖曳（轉視角），兩者都是為了避免誤觸拆積木
const LONG_PRESS_MS = 450;
const TAP_MOVE_PX = 8;
// 手持積木時，按在離盤面這個格數以內視為要放置，更遠視為拖背景轉視角。
// 取 2 是因為幽靈預覽以包圍盒角落為錨點，L 形積木的合法錨點最遠可離盤面 2 格。
const BOARD_MARGIN = 2;

const state = {
    view: null,
    puzzle: null,
    gs: null,
    difficulty: 'easy',
    heldPieceId: null,
    heldCells: null,      // 目前手持積木的姿態（正規化）
    layerMode: 'auto',    // auto | 0 | 1
    ghostCells: null,
    ghostValid: false,
    timerId: null,
    pointers: new Map(),
    dragMode: 'none',     // none | orbit | orbitMulti | place | pressPiece
    lastPointer: null,
    pinchDistance: 0,
    press: null,          // 長按取回中：{ pieceId, x, y, timer }
    boardNear: null,      // 盤面附近格 Set('x,y')，判斷按下時是要放積木還是轉視角
    settings: loadSettings(),
};

const sound = new Sound(state.settings.sound);

// ---------- 主題 ----------
const THEME_LABEL = { warm: '暖色', dark: '深色' };
const THEME_META = { warm: '#f6f1e7', dark: '#10141b' };

/** 套用主題：CSS 變數靠 data-theme 切換，3D 場景需另行換色並重繪 */
function applyTheme(name) {
    const theme = THEMES.includes(name) ? name : 'warm';
    state.settings.theme = theme;
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_META[theme]);
    if (state.view) {
        state.view.setTheme(theme);
        // 積木與幽靈預覽的描邊材質是各自建立的，換主題後要重繪才會套到新色
        if (state.gs) state.view.renderPlaced(state.gs);
        if (state.ghostCells) state.view.setGhost(state.ghostCells, state.ghostValid);
    }
    const btn = $('#btn-theme');
    if (btn) btn.textContent = '主題：' + THEME_LABEL[theme];
}

// ---------- 畫面切換 ----------
function showScreen(name) {
    $('#screen-menu').hidden = (name !== 'menu');
    $('#screen-game').hidden = (name !== 'game');
    if (name === 'game' && state.view) {
        requestAnimationFrame(() => state.view.resize());
    }
}

function toast(message, bad) {
    const el = $('#toast');
    el.textContent = message;
    el.className = 'toast' + (bad ? ' bad' : '');
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, 1900);
}

// ---------- 關卡流程 ----------
function startGame(difficulty) {
    state.difficulty = difficulty;
    sound.unlock();
    if (!state.view) {
        state.view = new View3D($('#view'), state.settings.theme);
        bindCanvasEvents(state.view);
        state.view.start();
    }
    showScreen('game');
    newPuzzle(false);
}

function newPuzzle(countAbandon) {
    if (countAbandon && state.gs && !state.gs.isSolved()) {
        recordAbandon(state.difficulty);
    }
    let puzzle;
    try {
        puzzle = generatePuzzle(state.difficulty);
    } catch (e) {
        toast('關卡生成失敗，請再試一次', true);
        return;
    }
    state.puzzle = puzzle;
    state.gs = new GameState(puzzle);
    state.heldPieceId = null;
    state.heldCells = null;
    state.ghostCells = null;
    cancelPress();
    state.boardNear = new Set();
    for (const [x, y] of puzzle.footprint) {
        for (let dx = -BOARD_MARGIN; dx <= BOARD_MARGIN; dx++) {
            for (let dy = -BOARD_MARGIN; dy <= BOARD_MARGIN; dy++) {
                state.boardNear.add((x + dx) + ',' + (y + dy));
            }
        }
    }

    $('#hud-difficulty').textContent = DIFFICULTIES[state.difficulty].label;
    state.view.setPuzzle(puzzle);
    state.view.renderPlaced(state.gs);
    state.view.clearGhost();
    buildTray();
    startTimer();
    updateTimerDisplay();
}

function startTimer() {
    stopTimer();
    state.gs.start(performance.now());
    state.timerId = setInterval(updateTimerDisplay, 200);
}

function stopTimer() {
    if (state.timerId) {
        clearInterval(state.timerId);
        state.timerId = null;
    }
}

function updateTimerDisplay() {
    if (!state.gs) return;
    $('#hud-timer').textContent = formatTime(state.gs.elapsed(performance.now()));
}

// ---------- 積木匣 ----------
function buildTray() {
    const tray = $('#tray');
    tray.innerHTML = '';
    for (const piece of state.puzzle.pieces) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'tray-item';
        item.dataset.pieceId = String(piece.id);

        const num = document.createElement('span');
        num.className = 'tray-num';
        num.textContent = piece.label;
        item.appendChild(num);

        const canvas = document.createElement('canvas');
        item.appendChild(canvas);
        tray.appendChild(item);

        // 需先進入版面才有正確尺寸
        requestAnimationFrame(() => drawPolycube(canvas, piece.cells, piece.color));

        item.addEventListener('click', () => onTrayClick(piece.id));
    }
    refreshTray();
}

function refreshTray() {
    for (const item of $$('.tray-item')) {
        const id = Number(item.dataset.pieceId);
        item.classList.toggle('placed', state.gs.placed.has(id));
        item.classList.toggle('selected', state.heldPieceId === id);
        // 選取中的積木縮圖顯示目前姿態
        const canvas = item.querySelector('canvas');
        const piece = state.puzzle.pieces[id];
        const cells = (state.heldPieceId === id && state.heldCells) ? state.heldCells : piece.cells;
        drawPolycube(canvas, cells, piece.color);
    }
}

function onTrayClick(pieceId) {
    sound.unlock();
    if (state.gs.placed.has(pieceId)) {
        // 已放置：取回並選取
        state.gs.remove(pieceId);
        state.view.renderPlaced(state.gs);
        sound.remove();
    }
    selectPiece(pieceId);
}

function selectPiece(pieceId) {
    state.heldPieceId = pieceId;
    state.heldCells = normalize(state.puzzle.pieces[pieceId].cells);
    // 一選取就在底板中央顯示預覽與旋轉箭頭，讓「拿著積木時」就看得到怎麼轉
    showCenterPreview();
    sound.select();
    refreshTray();
}

/** 把手上的積木預覽（含旋轉箭頭）放到底板中央；之後移到別處放置時箭頭會跟著走 */
function showCenterPreview() {
    if (!state.heldCells) return;
    let mx = 0, my = 0;
    for (const c of state.heldCells) { mx = Math.max(mx, c[0]); my = Math.max(my, c[1]); }
    const tx = Math.round(state.view.offX - mx / 2);
    const ty = Math.round(state.view.offY - my / 2);
    const cells = absoluteCellsAt(tx, ty);
    if (!cells) return;
    const check = state.gs.canPlace(state.heldPieceId, cells);
    state.ghostCells = cells;
    state.ghostValid = check.ok;
    state.ghostReason = check.reason;
    // 中央預覽用積木本色（中性）且較實，避免一選取就看到紅色誤以為出錯；移到盤面定位時才判定綠/紅
    state.view.setGhost(cells, check.ok, state.puzzle.pieces[state.heldPieceId].color, 0.9);
    state.view.setRotGizmo(cells);
}

function clearSelection() {
    state.heldPieceId = null;
    state.heldCells = null;
    state.ghostCells = null;
    state.view.clearGhost();
    state.view.clearRotGizmo();
    refreshTray();
}

// ---------- 擺放邏輯 ----------
/** 依目前層模式計算絕對座標；auto 會挑最低的合法層 */
function absoluteCellsAt(tx, ty) {
    if (!state.heldCells) return null;
    const build = (baseZ) => state.heldCells.map((c) => [c[0] + tx, c[1] + ty, c[2] + baseZ]);
    if (state.layerMode === 'auto') {
        for (const z of [0, 1]) {
            const cells = build(z);
            if (state.gs.canPlace(state.heldPieceId, cells).ok) return cells;
        }
        return build(0);
    }
    return build(Number(state.layerMode));
}

function updateGhost(clientX, clientY) {
    if (state.heldPieceId === null) return;
    const cell = state.view.pickCell(clientX, clientY);
    if (!cell) return;
    const cells = absoluteCellsAt(cell[0], cell[1]);
    if (!cells) return;
    const check = state.gs.canPlace(state.heldPieceId, cells);
    state.ghostCells = cells;
    state.ghostValid = check.ok;
    state.ghostReason = check.reason;
    state.view.setGhost(cells, check.ok);
    state.view.setRotGizmo(cells);
}

function commitPlacement() {
    if (state.heldPieceId === null || !state.ghostCells) return;
    if (!state.ghostValid) {
        sound.invalid();
        toast(state.ghostReason || '無法放置', true);
        return;
    }
    const ok = state.gs.place(state.heldPieceId, state.ghostCells, 0);
    if (!ok) {
        sound.invalid();
        toast('無法放置', true);
        return;
    }
    sound.place();
    state.view.renderPlaced(state.gs);
    clearSelection();
    checkWin();
}

function removePieceAt(pieceId) {
    state.gs.remove(pieceId);
    state.view.renderPlaced(state.gs);
    sound.remove();
    selectPiece(pieceId);
}

function cancelPress() {
    if (state.press) {
        clearTimeout(state.press.timer);
        state.press = null;
    }
}

/** 按下的位置是否在盤面（含少許緩衝）上；不在則視為背景，可拖曳轉視角 */
function isNearBoard(clientX, clientY) {
    const cell = state.view.pickCell(clientX, clientY);
    if (!cell) return false;
    return state.boardNear !== null && state.boardNear.has(cell[0] + ',' + cell[1]);
}

function checkWin() {
    if (!state.gs.isSolved()) return;
    const total = state.gs.finish(performance.now());
    stopTimer();
    updateTimerDisplay();
    sound.win();

    const records = recordClear(state.difficulty, total);
    const r = records[state.difficulty];
    $('#win-time').textContent = formatTime(total);
    const isBest = (r.best === total);
    $('#win-sub').textContent = isBest
        ? '這是你在「' + DIFFICULTIES[state.difficulty].label + '」的最佳紀錄，連勝 ' + r.streak + ' 關'
        : '最佳 ' + formatTime(r.best) + '，連勝 ' + r.streak + ' 關';
    $('#overlay-win').hidden = false;
    refreshMenuRecords();
}

// ---------- 輸入（滑鼠與觸控統一以 Pointer Events 處理）----------
function bindCanvasEvents(view) {
    const canvas = view.canvas;

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('pointerdown', (e) => {
        sound.unlock();
        // 合成事件（自動化測試）可能沒有實際指標，捕捉失敗不影響操作
        try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        state.lastPointer = { x: e.clientX, y: e.clientY };

        if (state.pointers.size >= 2) {
            cancelPress();
            state.dragMode = 'orbitMulti';
            state.pinchDistance = pointerDistance();
            return;
        }
        if (e.button === 2 || e.button === 1) {
            state.dragMode = 'orbit';
            return;
        }
        // 單指/左鍵：優先處理積木互動
        if (state.heldPieceId !== null) {
            // 按在盤面上才進入放置；按在背景則拖曳轉視角
            if (isNearBoard(e.clientX, e.clientY)) {
                // 先當作可能要放置；若接著拖曳超過門檻，改為轉視角（tap 放置 / drag 轉視角）
                state.dragMode = 'place';
                state.placeStart = { x: e.clientX, y: e.clientY };
                updateGhost(e.clientX, e.clientY);
            } else {
                state.dragMode = 'orbit';
            }
            return;
        }
        const hitPiece = view.pickPlacedPiece(e.clientX, e.clientY);
        if (hitPiece !== null) {
            // 長按才取回；提前放開或拖曳都不會拆積木，避免誤觸
            state.dragMode = 'pressPiece';
            state.press = {
                pieceId: hitPiece,
                x: e.clientX,
                y: e.clientY,
                timer: setTimeout(() => {
                    state.press = null;
                    if (state.dragMode !== 'pressPiece') return;
                    removePieceAt(hitPiece);
                    // 取回後這次按壓結束；等下一次按盤面才開始放置，避免原地放回
                    state.dragMode = 'none';
                }, LONG_PRESS_MS),
            };
            return;
        }
        state.dragMode = 'orbit';
    });

    canvas.addEventListener('pointermove', (e) => {
        if (state.pointers.has(e.pointerId)) {
            state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }

        if (state.dragMode === 'orbitMulti' && state.pointers.size >= 2) {
            const d = pointerDistance();
            if (state.pinchDistance > 0) view.orbit.zoom((state.pinchDistance - d) * 1.4);
            state.pinchDistance = d;
            const c = pointerCentroid();
            if (state.lastPointer) view.orbit.rotate(c.x - state.lastPointer.x, c.y - state.lastPointer.y);
            state.lastPointer = c;
            return;
        }

        if (state.dragMode === 'pressPiece' && state.press) {
            // 移動超過門檻就視為拖曳轉視角，取消長按取回
            if (Math.hypot(e.clientX - state.press.x, e.clientY - state.press.y) > TAP_MOVE_PX) {
                cancelPress();
                state.dragMode = 'orbit';
                state.lastPointer = { x: e.clientX, y: e.clientY };
            }
            return;
        }

        if (state.dragMode === 'orbit' && state.lastPointer) {
            view.orbit.rotate(e.clientX - state.lastPointer.x, e.clientY - state.lastPointer.y);
            state.lastPointer = { x: e.clientX, y: e.clientY };
            return;
        }

        if (state.dragMode === 'place') {
            // 拖曳超過門檻視為轉視角（不放置），還原中央預覽避免 ghost 卡在半途
            if (state.placeStart && Math.hypot(e.clientX - state.placeStart.x, e.clientY - state.placeStart.y) > TAP_MOVE_PX) {
                state.dragMode = 'orbit';
                state.lastPointer = { x: e.clientX, y: e.clientY };
                showCenterPreview();
                return;
            }
            updateGhost(e.clientX, e.clientY);
            return;
        }

        // 滑鼠未按下時的即時預覽
        if (e.pointerType === 'mouse' && state.heldPieceId !== null && state.pointers.size === 0) {
            updateGhost(e.clientX, e.clientY);
        }
    });

    const endPointer = (e) => {
        if (state.dragMode === 'pressPiece') {
            cancelPress();
            toast('長按積木可取回');
        }
        if (state.dragMode === 'place') commitPlacement();
        state.pointers.delete(e.pointerId);
        if (state.pointers.size === 0) {
            state.dragMode = 'none';
            state.lastPointer = null;
        } else {
            state.lastPointer = pointerCentroid();
        }
    };

    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', (e) => {
        cancelPress();
        state.pointers.delete(e.pointerId);
        if (state.pointers.size === 0) {
            state.dragMode = 'none';
            state.lastPointer = null;
        }
    });

    canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        view.orbit.zoom(e.deltaY);
    }, { passive: false });
}

function pointerDistance() {
    const pts = Array.from(state.pointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
}

function pointerCentroid() {
    const pts = Array.from(state.pointers.values());
    const sx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const sy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    return { x: sx, y: sy };
}

// ---------- 鍵盤 ----------
function bindKeyboard() {
    window.addEventListener('keydown', (e) => {
        if ($('#screen-game').hidden) return;
        const map = { q: 'z', e: 'z', w: 'x', s: 'x', a: 'y', d: 'y' };
        const key = e.key.toLowerCase();
        if (map[key]) {
            rotateHeld(map[key]);
            e.preventDefault();
        } else if (key === 'escape') {
            clearSelection();
        } else if (key >= '1' && key <= '9') {
            const idx = Number(key) - 1;
            if (state.puzzle && idx < state.puzzle.pieces.length) onTrayClick(idx);
        }
    });
}

function rotateHeld(axis) {
    if (state.heldPieceId === null) {
        toast('請先點選一塊積木');
        return;
    }
    state.heldCells = rotateAxis(state.heldCells, axis, 2);
    sound.rotate();
    refreshTray();
    // 旋轉後即時更新預覽（含箭頭）
    if (state.ghostCells) {
        const base = state.ghostCells;
        let minX = Infinity, minY = Infinity;
        for (const c of base) { minX = Math.min(minX, c[0]); minY = Math.min(minY, c[1]); }
        const cells = absoluteCellsAt(minX, minY);
        if (cells) {
            const check = state.gs.canPlace(state.heldPieceId, cells);
            state.ghostCells = cells;
            state.ghostValid = check.ok;
            state.ghostReason = check.reason;
            state.view.setGhost(cells, check.ok);
            state.view.setRotGizmo(cells);
        }
    } else {
        showCenterPreview();
    }
}

// ---------- 選單與紀錄 ----------
function refreshMenuRecords() {
    const records = loadRecords();
    for (const key of ['easy', 'advanced', 'hard']) {
        const el = document.querySelector('[data-record="' + key + '"]');
        if (el) el.textContent = '最佳 ' + formatTime(records[key].best);
    }
}

function fillRecordsTable() {
    const records = loadRecords();
    const body = $('#records-body');
    body.innerHTML = '';
    for (const key of ['easy', 'advanced', 'hard']) {
        const r = records[key];
        const avg = r.cleared > 0 ? formatTime(Math.round(r.totalTime / r.cleared)) : '--:--';
        const tr = document.createElement('tr');
        [DIFFICULTIES[key].label, formatTime(r.best), avg, String(r.cleared), String(r.bestStreak)]
            .forEach((text) => {
                const td = document.createElement('td');
                td.textContent = text;
                tr.appendChild(td);
            });
        body.appendChild(tr);
    }
}

function updateSoundButton() {
    $('#btn-sound').textContent = '音效：' + (state.settings.sound ? '開' : '關');
}

// ---------- 綁定 UI ----------
function bindUI() {
    $$('.diff-btn').forEach((btn) => {
        btn.addEventListener('click', () => startGame(btn.dataset.difficulty));
    });

    $('#btn-back').addEventListener('click', () => {
        if (state.gs && !state.gs.isSolved()) recordAbandon(state.difficulty);
        stopTimer();
        refreshMenuRecords();
        showScreen('menu');
    });

    $('#btn-new').addEventListener('click', () => {
        $('#overlay-win').hidden = true;
        newPuzzle(true);
    });

    $('#btn-reset').addEventListener('click', () => {
        state.gs.reset();
        clearSelection();
        state.view.renderPlaced(state.gs);
        toast('已重來');
    });

    $('#btn-hint').addEventListener('click', () => {
        const h = state.gs.hint();
        if (!h) { toast('已經完成了'); return; }
        if (h.stuck) {
            toast('目前的擺法已無解，請取回幾塊再試', true);
            sound.invalid();
            return;
        }
        state.gs.place(h.pieceId, h.cells, 0);
        state.view.renderPlaced(state.gs);
        clearSelection();
        sound.place();
        toast('已提示放上第 ' + state.puzzle.pieces[h.pieceId].label + ' 塊');
        checkWin();
    });

    $('#btn-view-reset').addEventListener('click', () => {
        if (state.view) state.view.orbit.reset();
    });

    $$('.layer-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            $$('.layer-btn').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            state.layerMode = btn.dataset.layer;
        });
    });

    $$('.rot-btn[data-axis]').forEach((btn) => {
        btn.addEventListener('click', () => rotateHeld(btn.dataset.axis));
    });

    $('#btn-win-next').addEventListener('click', () => {
        $('#overlay-win').hidden = true;
        newPuzzle(false);
    });

    $('#btn-win-menu').addEventListener('click', () => {
        $('#overlay-win').hidden = true;
        stopTimer();
        refreshMenuRecords();
        showScreen('menu');
    });

    $('#btn-howto').addEventListener('click', () => { $('#overlay-howto').hidden = false; });
    $('#btn-records').addEventListener('click', () => {
        fillRecordsTable();
        $('#overlay-records').hidden = false;
    });
    $('#btn-clear-records').addEventListener('click', () => {
        resetRecords();
        fillRecordsTable();
        refreshMenuRecords();
    });

    $$('[data-close]').forEach((btn) => {
        btn.addEventListener('click', () => { $('#' + btn.dataset.close).hidden = true; });
    });

    $('#btn-theme').addEventListener('click', () => {
        applyTheme(state.settings.theme === 'warm' ? 'dark' : 'warm');
        saveSettings(state.settings);
    });

    $('#btn-sound').addEventListener('click', () => {
        state.settings.sound = !state.settings.sound;
        saveSettings(state.settings);
        sound.setEnabled(state.settings.sound);
        if (state.settings.sound) { sound.unlock(); sound.select(); }
        updateSoundButton();
    });
}

// ---------- 啟動 ----------
bindUI();
bindKeyboard();
refreshMenuRecords();
updateSoundButton();
applyTheme(state.settings.theme);

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('service-worker.js').catch(() => { /* 離線功能不可用時忽略 */ });
    });
}

// 供自動化測試使用的介面（正式遊玩不需要）
window.__cubefill = {
    state,
    LONG_PRESS_MS,
    TAP_MOVE_PX,
    startGame,
    newPuzzle,
    selectPiece,
    rotateHeld,
    absoluteCellsAt,
    commitPlacement,
    updateGhost,
    applyTheme,
    keyOf,
};
