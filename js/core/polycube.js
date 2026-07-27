// polycube.js - 立體積木(polycube)的基本運算：正規化、24 種旋轉、連通性判定
// 本模組為純邏輯，不依賴 DOM 或 Three.js，可獨立測試。

/** 立方格比較器：依 x, y, z 排序，用於正規化後產生穩定順序 */
function compareCells(a, b) {
    return (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]);
}

/** 將座標集平移至最小角為原點，並排序，使同形狀有唯一表示 */
export function normalize(cells) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    for (const c of cells) {
        if (c[0] < minX) minX = c[0];
        if (c[1] < minY) minY = c[1];
        if (c[2] < minZ) minZ = c[2];
    }
    const moved = cells.map((c) => [c[0] - minX, c[1] - minY, c[2] - minZ]);
    moved.sort(compareCells);
    return moved;
}

/** 正規化後的字串鍵，用於去重與比較 */
export function keyOf(cells) {
    return normalize(cells).map((c) => c.join(',')).join(';');
}

/** 3x3 矩陣相乘 */
function matMul(a, b) {
    const r = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
            r[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
        }
    }
    return r;
}

const ROT_X = [[1, 0, 0], [0, 0, -1], [0, 1, 0]];
const ROT_Y = [[0, 0, 1], [0, 1, 0], [-1, 0, 0]];
const ROT_Z = [[0, -1, 0], [1, 0, 0], [0, 0, 1]];
const IDENTITY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** 以 BFS 由三個基本旋轉組合出全部 24 種旋轉矩陣 */
function buildRotationMatrices() {
    const seen = new Map();
    const queue = [IDENTITY];
    seen.set(JSON.stringify(IDENTITY), IDENTITY);
    while (queue.length) {
        const m = queue.shift();
        for (const base of [ROT_X, ROT_Y, ROT_Z]) {
            const next = matMul(base, m);
            const k = JSON.stringify(next);
            if (!seen.has(k)) {
                seen.set(k, next);
                queue.push(next);
            }
        }
    }
    return Array.from(seen.values());
}

export const ROTATIONS = buildRotationMatrices();
export const AXIS_MATRICES = { x: ROT_X, y: ROT_Y, z: ROT_Z };

/** 以旋轉矩陣轉換單一格座標 */
function applyMatrix(m, c) {
    return [
        m[0][0] * c[0] + m[0][1] * c[1] + m[0][2] * c[2],
        m[1][0] * c[0] + m[1][1] * c[1] + m[1][2] * c[2],
        m[2][0] * c[0] + m[2][1] * c[1] + m[2][2] * c[2],
    ];
}

/** 以指定旋轉矩陣旋轉整個形狀(未正規化) */
export function rotateCells(cells, matrix) {
    return cells.map((c) => applyMatrix(matrix, c));
}

/** 取得形狀的所有相異姿態(最多 24 種，對稱形狀會較少) */
export function orientations(cells) {
    const result = [];
    const seen = new Set();
    for (const m of ROTATIONS) {
        const rotated = normalize(rotateCells(cells, m));
        const k = rotated.map((c) => c.join(',')).join(';');
        if (!seen.has(k)) {
            seen.add(k);
            result.push(rotated);
        }
    }
    return result;
}

/**
 * 繞指定軸旋轉 90 度並正規化。
 * 若旋轉後高度超過 maxHeight（無法放進兩層），會沿同軸繼續轉，
 * 直到取得可用姿態或轉滿一圈，避免玩家轉出永遠放不下的方向。
 */
export function rotateAxis(cells, axis, maxHeight = 2) {
    const m = AXIS_MATRICES[axis];
    if (!m) return normalize(cells);
    let current = cells;
    for (let i = 0; i < 4; i++) {
        current = normalize(rotateCells(current, m));
        if (extent(current)[2] <= maxHeight) return current;
    }
    return current;
}

/** 形狀的包圍盒尺寸 [寬, 深, 高] */
export function extent(cells) {
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    for (const c of cells) {
        if (c[0] > maxX) maxX = c[0];
        if (c[1] > maxY) maxY = c[1];
        if (c[2] > maxZ) maxZ = c[2];
        if (c[0] < minX) minX = c[0];
        if (c[1] < minY) minY = c[1];
        if (c[2] < minZ) minZ = c[2];
    }
    return [maxX - minX + 1, maxY - minY + 1, maxZ - minZ + 1];
}

const NEIGHBOR_OFFSETS = [
    [1, 0, 0], [-1, 0, 0],
    [0, 1, 0], [0, -1, 0],
    [0, 0, 1], [0, 0, -1],
];

/** 判定形狀是否為面相鄰的連通體 */
export function isConnected(cells) {
    if (cells.length === 0) return false;
    const pool = new Set(cells.map((c) => c.join(',')));
    const start = cells[0].join(',');
    const stack = [start];
    const visited = new Set([start]);
    while (stack.length) {
        const cur = stack.pop().split(',').map(Number);
        for (const off of NEIGHBOR_OFFSETS) {
            const k = (cur[0] + off[0]) + ',' + (cur[1] + off[1]) + ',' + (cur[2] + off[2]);
            if (pool.has(k) && !visited.has(k)) {
                visited.add(k);
                stack.push(k);
            }
        }
    }
    return visited.size === cells.length;
}

/** 將一組格座標切成連通分量(用於生成器的可行性檢查) */
export function connectedComponents(cellKeys) {
    const pool = new Set(cellKeys);
    const components = [];
    while (pool.size) {
        const start = pool.values().next().value;
        const stack = [start];
        pool.delete(start);
        const comp = [start];
        while (stack.length) {
            const cur = stack.pop().split(',').map(Number);
            for (const off of NEIGHBOR_OFFSETS) {
                const k = (cur[0] + off[0]) + ',' + (cur[1] + off[1]) + ',' + (cur[2] + off[2]);
                if (pool.has(k)) {
                    pool.delete(k);
                    stack.push(k);
                    comp.push(k);
                }
            }
        }
        components.push(comp);
    }
    return components;
}

export { NEIGHBOR_OFFSETS };
