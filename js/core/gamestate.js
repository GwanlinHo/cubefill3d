// gamestate.js - 單局遊戲狀態機（純邏輯，可獨立測試）
// 負責：已放置/未放置積木的管理、合法性判定、勝利判定、計時、提示。

import { solve } from './solver.js';

export class GameState {
    constructor(puzzle) {
        this.puzzle = puzzle;
        this.volumeKeys = new Set(puzzle.volume.map((c) => c.join(',')));
        this.placed = new Map();   // pieceId -> { cells, orient }
        this.occupied = new Map(); // "x,y,z" -> pieceId
        this.startedAt = null;
        this.finishedAt = null;
        this.elapsedBeforePause = 0;
        this.running = false;
    }

    /** 開始計時（第一次操作或進入關卡時呼叫） */
    start(now) {
        if (this.running || this.finishedAt !== null) return;
        this.startedAt = now;
        this.running = true;
    }

    pause(now) {
        if (!this.running) return;
        this.elapsedBeforePause += now - this.startedAt;
        this.running = false;
        this.startedAt = null;
    }

    resume(now) {
        if (this.running || this.finishedAt !== null) return;
        this.startedAt = now;
        this.running = true;
    }

    /** 目前已用時間（毫秒） */
    elapsed(now) {
        if (this.finishedAt !== null) return this.finishedAt;
        if (!this.running) return this.elapsedBeforePause;
        return this.elapsedBeforePause + (now - this.startedAt);
    }

    /** 尚未放置的積木 */
    remainingPieces() {
        return this.puzzle.pieces.filter((p) => !this.placed.has(p.id));
    }

    /** 目前尚未被填滿的體積格 */
    emptyCells() {
        return this.puzzle.volume.filter((c) => !this.occupied.has(c.join(',')));
    }

    /**
     * 判定某積木擺在指定的絕對座標是否合法。
     * 回傳 { ok, reason }
     */
    canPlace(pieceId, cells) {
        if (this.placed.has(pieceId)) return { ok: false, reason: '此積木已放置' };
        for (const c of cells) {
            const k = c.join(',');
            if (!this.volumeKeys.has(k)) return { ok: false, reason: '超出外框或高於兩層' };
            const owner = this.occupied.get(k);
            if (owner !== undefined && owner !== pieceId) return { ok: false, reason: '與其他積木重疊' };
        }
        return { ok: true, reason: '' };
    }

    /** 放置積木；成功回傳 true */
    place(pieceId, cells, orient) {
        const check = this.canPlace(pieceId, cells);
        if (!check.ok) return false;
        this.placed.set(pieceId, { cells: cells.map((c) => c.slice()), orient });
        for (const c of cells) this.occupied.set(c.join(','), pieceId);
        return true;
    }

    /** 取回已放置的積木 */
    remove(pieceId) {
        const entry = this.placed.get(pieceId);
        if (!entry) return false;
        for (const c of entry.cells) this.occupied.delete(c.join(','));
        this.placed.delete(pieceId);
        return true;
    }

    /** 依座標查出該格屬於哪塊積木 */
    pieceAt(cell) {
        const owner = this.occupied.get(cell.join(','));
        return owner === undefined ? null : owner;
    }

    /** 是否已完成：所有積木用完且體積全滿 */
    isSolved() {
        return this.placed.size === this.puzzle.pieces.length
            && this.occupied.size === this.puzzle.volume.length;
    }

    /** 標記完成並停錶 */
    finish(now) {
        if (this.finishedAt !== null) return this.finishedAt;
        const total = this.elapsed(now);
        this.finishedAt = total;
        this.running = false;
        return total;
    }

    /** 清空所有已放置的積木（重來） */
    reset() {
        this.placed.clear();
        this.occupied.clear();
    }

    /**
     * 提示：在目前局面下求出一組可行解，回傳下一塊該放的積木與位置。
     * 若目前局面已無解，回傳 { stuck: true }。
     */
    hint() {
        const empty = this.emptyCells();
        const remaining = this.remainingPieces();
        if (empty.length === 0 || remaining.length === 0) return null;
        const solutions = solve(empty, remaining, { limit: 1 });
        if (solutions.length === 0) return { stuck: true };
        const step = solutions[0][0];
        return {
            stuck: false,
            pieceId: remaining[step.piece].id,
            cells: step.cells,
        };
    }
}
