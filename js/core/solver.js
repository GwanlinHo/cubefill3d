// solver.js - 精確覆蓋(Exact Cover)求解器
// 目標：把給定的積木全部用完，恰好覆蓋目標體積的每一個立方格，不重疊、不超出。
// 以位元遮罩 + MRV(最少剩餘候選優先) 回溯搜尋實作；本遊戲體積不超過 30 格，位元遮罩足夠。

import { orientations, extent } from './polycube.js';

export const MAX_HEIGHT = 2; // 規則：最多兩層高

/** 取得(或計算)積木的所有姿態 */
function orientationsOf(piece) {
    if (!piece.orientations) piece.orientations = orientations(piece.cells);
    return piece.orientations;
}

/**
 * 為每塊積木列出所有合法擺放(落在體積內、高度不超過兩層)。
 * 回傳 { placements, cellIndex }。
 */
export function buildPlacements(volumeCells, pieces, maxHeight = MAX_HEIGHT) {
    if (volumeCells.length > 30) {
        throw new Error('體積超過 30 格，位元遮罩無法處理');
    }
    const cellIndex = new Map();
    volumeCells.forEach((c, i) => cellIndex.set(c.join(','), i));

    const placements = [];
    pieces.forEach((piece, pieceIdx) => {
        const oris = orientationsOf(piece);
        oris.forEach((ori, orientIdx) => {
            if (extent(ori)[2] > maxHeight) return; // 高度超過兩層，直接排除
            // 以姿態的第一格對齊到體積中的每一格，涵蓋所有可能平移
            for (const target of volumeCells) {
                const dx = target[0] - ori[0][0];
                const dy = target[1] - ori[0][1];
                const dz = target[2] - ori[0][2];
                let mask = 0;
                let ok = true;
                const cells = [];
                for (const c of ori) {
                    const x = c[0] + dx, y = c[1] + dy, z = c[2] + dz;
                    const idx = cellIndex.get(x + ',' + y + ',' + z);
                    if (idx === undefined) { ok = false; break; }
                    mask |= (1 << idx);
                    cells.push([x, y, z]);
                }
                if (ok) {
                    placements.push({ piece: pieceIdx, orient: orientIdx, offset: [dx, dy, dz], mask, cells });
                }
            }
        });
    });
    return { placements, cellIndex };
}

/**
 * 求解。
 * @param {Array} volumeCells 目標體積的所有格
 * @param {Array} pieces      積木陣列(每個含 cells)
 * @param {Object} opts       { limit: 最多找幾組解 }
 * @returns {Array} 解的陣列，每組解是 placements 的清單
 */
export function solve(volumeCells, pieces, opts = {}) {
    const limit = opts.limit === undefined ? 1 : opts.limit;
    const totalCells = volumeCells.length;
    const totalPieceCells = pieces.reduce((s, p) => s + p.cells.length, 0);
    // 立方總數必須相等，否則無解
    if (totalPieceCells !== totalCells) return [];

    const { placements } = buildPlacements(volumeCells, pieces, opts.maxHeight);
    // 每個格對應可覆蓋它的擺放清單，供 MRV 使用
    const byCell = Array.from({ length: totalCells }, () => []);
    for (const p of placements) {
        for (let i = 0; i < totalCells; i++) {
            if (p.mask & (1 << i)) byCell[i].push(p);
        }
    }

    const FULL = totalCells === 31 ? -1 : (1 << totalCells) - 1;
    const solutions = [];
    const chosen = [];

    function recurse(covered, usedPieces) {
        if (covered === FULL) {
            solutions.push(chosen.slice());
            return solutions.length >= limit;
        }
        // MRV：挑選候選最少的未覆蓋格，能大幅剪枝
        let bestCell = -1;
        let bestCandidates = null;
        for (let i = 0; i < totalCells; i++) {
            if (covered & (1 << i)) continue;
            const cands = byCell[i].filter(
                (p) => !(p.mask & covered) && !(usedPieces & (1 << p.piece))
            );
            if (cands.length === 0) return false; // 此格無法被覆蓋，剪枝
            if (bestCandidates === null || cands.length < bestCandidates.length) {
                bestCell = i;
                bestCandidates = cands;
                if (cands.length === 1) break;
            }
        }
        if (bestCell === -1) return false;
        for (const p of bestCandidates) {
            chosen.push(p);
            const done = recurse(covered | p.mask, usedPieces | (1 << p.piece));
            chosen.pop();
            if (done) return true;
        }
        return false;
    }

    recurse(0, 0);
    return solutions;
}

/** 是否有解 */
export function isSolvable(volumeCells, pieces) {
    return solve(volumeCells, pieces, { limit: 1 }).length > 0;
}

/** 計算解的數量(上限 limit)，用於難度評分 */
export function countSolutions(volumeCells, pieces, limit = 200) {
    return solve(volumeCells, pieces, { limit }).length;
}
