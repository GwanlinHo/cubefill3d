// generator.js - 關卡生成器
// 策略：先造解、再切割。先決定底面外框(footprint)並展開成兩層體積，
// 再把體積隨機切成數塊連通的立體積木；這些塊本身就是一組解，因此關卡必定可解。

import { normalize, isConnected, connectedComponents, extent } from './polycube.js';
import { solve, countSolutions } from './solver.js';

/** 可重現的偽亂數產生器(mulberry32)，同一 seed 產生同一關卡 */
export function makeRng(seed) {
    let a = seed >>> 0;
    return function rng() {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function randInt(rng, min, max) {
    return min + Math.floor(rng() * (max - min + 1));
}

function pick(rng, arr) {
    return arr[Math.floor(rng() * arr.length)];
}

function shuffle(rng, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

/** 難度參數表 */
export const DIFFICULTIES = {
    easy: {
        key: 'easy', label: '簡單',
        footprint: [5, 5], pieceCount: [3, 3], sizeRange: [3, 4],
        preferMoreSolutions: false, preferSpan: false,
        candidates: 6,
    },
    advanced: {
        key: 'advanced', label: '進階',
        footprint: [6, 7], pieceCount: [4, 4], sizeRange: [3, 5],
        preferMoreSolutions: false, preferSpan: true,
        candidates: 8,
    },
    hard: {
        key: 'hard', label: '困難',
        footprint: [7, 8], pieceCount: [5, 5], sizeRange: [3, 5],
        preferMoreSolutions: false, preferSpan: true,
        candidates: 20,
    },
};

const NEIGHBORS_2D = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** 隨機產生 size 格的連通底面外框 */
export function makeFootprint(rng, size) {
    const cells = [[0, 0]];
    const inSet = new Set(['0,0']);
    while (cells.length < size) {
        const frontier = [];
        for (const c of cells) {
            for (const off of NEIGHBORS_2D) {
                const k = (c[0] + off[0]) + ',' + (c[1] + off[1]);
                if (!inSet.has(k)) frontier.push([c[0] + off[0], c[1] + off[1]]);
            }
        }
        const next = pick(rng, frontier);
        const k = next.join(',');
        if (inSet.has(k)) continue;
        inSet.add(k);
        cells.push(next);
    }
    // 平移至最小角為原點
    let minX = Infinity, minY = Infinity;
    for (const c of cells) { if (c[0] < minX) minX = c[0]; if (c[1] < minY) minY = c[1]; }
    return cells.map((c) => [c[0] - minX, c[1] - minY]).sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
}

/** 由底面外框展開成兩層的目標體積 */
export function footprintToVolume(footprint, height = 2) {
    const volume = [];
    for (const [x, y] of footprint) {
        for (let z = 0; z < height; z++) volume.push([x, y, z]);
    }
    return volume;
}

/** 隨機把 total 拆成 count 份，每份介於 [min,max] */
function randomComposition(rng, total, count, min, max) {
    let remaining = total - count * min;
    if (remaining < 0 || remaining > count * (max - min)) return null;
    const sizes = new Array(count).fill(min);
    while (remaining > 0) {
        const i = Math.floor(rng() * count);
        if (sizes[i] < max) { sizes[i]++; remaining--; }
    }
    return shuffle(rng, sizes);
}

const NEIGHBOR_OFFSETS_3D = [
    [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
];

function neighborKeys(key) {
    const [x, y, z] = key.split(',').map(Number);
    return NEIGHBOR_OFFSETS_3D.map((o) => (x + o[0]) + ',' + (y + o[1]) + ',' + (z + o[2]));
}

/** 由剩餘空間中長出一塊指定大小的連通積木 */
function growPiece(remaining, size, rng) {
    // 種子優先選「自由鄰居最少」的格，避免留下孤立格
    const keys = Array.from(remaining);
    let bestKeys = [];
    let bestCount = Infinity;
    for (const k of keys) {
        const free = neighborKeys(k).filter((n) => remaining.has(n)).length;
        if (free < bestCount) { bestCount = free; bestKeys = [k]; }
        else if (free === bestCount) bestKeys.push(k);
    }
    const seed = pick(rng, bestKeys);

    const piece = new Set([seed]);
    while (piece.size < size) {
        const frontier = [];
        for (const k of piece) {
            for (const n of neighborKeys(k)) {
                if (remaining.has(n) && !piece.has(n)) frontier.push(n);
            }
        }
        if (frontier.length === 0) return null; // 長不到指定大小
        piece.add(pick(rng, frontier));
    }
    return Array.from(piece);
}

/** 由一組塊大小可以湊出的所有總和(子集合和)，用於切割可行性剪枝 */
function subsetSums(sizes) {
    let sums = new Set([0]);
    for (const s of sizes) {
        const next = new Set(sums);
        for (const v of sums) next.add(v + s);
        sums = next;
    }
    return sums;
}

/** 嘗試把體積切成指定塊數與大小的連通積木 */
function tryPartition(volume, sizes, minSize, rng) {
    const remaining = new Set(volume.map((c) => c.join(',')));
    const parts = [];
    for (let i = 0; i < sizes.length; i++) {
        const got = growPiece(remaining, sizes[i], rng);
        if (!got) return null;
        for (const k of got) remaining.delete(k);
        parts.push(got.map((k) => k.split(',').map(Number)));
        // 可行性剪枝：剩餘的每個連通分量，其大小必須能由「尚未使用的塊大小」精確湊出，
        // 否則再怎麼往下切都不可能成功，提早放棄以節省重試次數。
        if (remaining.size > 0) {
            const restSizes = sizes.slice(i + 1);
            const sums = subsetSums(restSizes);
            const comps = connectedComponents(Array.from(remaining));
            for (const comp of comps) {
                if (comp.length < minSize || !sums.has(comp.length)) return null;
            }
        }
    }
    if (remaining.size !== 0) return null;
    return parts;
}

/** 切割體積(含重試) */
export function partitionVolume(volume, pieceCount, sizeRange, rng, attempts = 400) {
    const [minSize, maxSize] = sizeRange;
    for (let a = 0; a < attempts; a++) {
        const sizes = randomComposition(rng, volume.length, pieceCount, minSize, maxSize);
        if (!sizes) return null;
        const parts = tryPartition(volume, sizes, minSize, rng);
        if (parts && parts.every((p) => isConnected(p))) return parts;
    }
    return null;
}

/** 積木配色(高辨識度、色盲友善傾向)；另以編號輔助辨識 */
export const PIECE_COLORS = [
    '#e6584a', '#2f9e6e', '#3d7fd6', '#e8a33d',
    '#8d63c6', '#22a2b8', '#d1608f', '#7a8b3c',
];

/** 由切割結果組裝出關卡物件 */
function buildPuzzle(difficultyKey, footprint, volume, parts, seed) {
    const pieces = parts.map((cells, i) => ({
        id: i,
        cells: normalize(cells),
        color: PIECE_COLORS[i % PIECE_COLORS.length],
        label: String(i + 1),
    }));
    // 生成時的原始擺放即為一組解(供提示與驗證使用)
    const solution = parts.map((cells, i) => ({ piece: i, cells: cells.slice() }));
    return {
        difficulty: difficultyKey,
        footprint,
        volume,
        pieces,
        solution,
        seed,
    };
}

/** 解數量上限：越大越能分辨候選優劣，但求解成本也越高 */
const SOLUTION_CAP = 2000;

/**
 * 評分：依難度偏好挑選較合適的候選關卡。
 *
 * 解數量以對數尺度計分，而非線性後截斷。板子越大解自然越多，
 * 線性截斷會讓大板子的候選全部撞到上限、分數同為 0 而失去鑑別力，
 * 使得跨層加分主導選擇（困難級因此反而挑到解較多的關卡）。
 */
function scorePuzzle(puzzle, config) {
    const solutions = countSolutions(puzzle.volume, puzzle.pieces, SOLUTION_CAP);
    // 跨兩層(z 方向高度為 2)的積木數量，困難級偏好較多
    const spanning = puzzle.pieces.filter((p) => extent(p.cells)[2] === 2).length;
    const spread = Math.log2(solutions + 2);
    let score = config.preferMoreSolutions
        ? spread * 8          // 解越多越簡單
        : 60 / spread;        // 解越少越難
    // 加分刻意壓在鑑別力之下，避免蓋過解數量的主導地位
    if (config.preferSpan) score += spanning * 3;
    return { score, solutions, spanning };
}

/**
 * 生成一個關卡。
 * @param {string} difficultyKey easy | advanced | hard
 * @param {Object} opts { seed, candidates }
 */
export function generatePuzzle(difficultyKey, opts = {}) {
    const config = DIFFICULTIES[difficultyKey];
    if (!config) throw new Error('未知的難度：' + difficultyKey);
    const baseSeed = opts.seed === undefined
        ? Math.floor(Math.random() * 0xffffffff)
        : opts.seed;
    const candidateCount = opts.candidates === undefined
        ? (config.candidates || 6)
        : opts.candidates;

    // 收集候選：切割具隨機性，個別 seed 可能失敗，因此持續換 seed 重試直到取得足夠候選。
    // 這保證玩家按下「新關卡」時不會因單次隨機失敗而拿不到題目。
    const MAX_ATTEMPTS = 60;
    let best = null;
    let found = 0;
    for (let c = 0; c < MAX_ATTEMPTS && found < candidateCount; c++) {
        const seed = (baseSeed + c * 7919) >>> 0;
        const rng = makeRng(seed);
        const fpSize = randInt(rng, config.footprint[0], config.footprint[1]);
        const footprint = makeFootprint(rng, fpSize);
        const volume = footprintToVolume(footprint);
        const pieceCount = randInt(rng, config.pieceCount[0], config.pieceCount[1]);
        const parts = partitionVolume(volume, pieceCount, config.sizeRange, rng);
        if (!parts) continue;
        found++;
        const puzzle = buildPuzzle(difficultyKey, footprint, volume, parts, seed);
        const rating = scorePuzzle(puzzle, config);
        puzzle.solutionCount = rating.solutions;
        if (!best || rating.score > best.score) best = { score: rating.score, puzzle };
    }
    if (!best) {
        throw new Error('關卡生成失敗：' + difficultyKey);
    }
    return best.puzzle;
}

/** 驗證關卡確實可解(保底自我檢查) */
export function verifyPuzzle(puzzle) {
    return solve(puzzle.volume, puzzle.pieces, { limit: 1 }).length > 0;
}
