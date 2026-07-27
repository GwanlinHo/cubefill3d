// thumbnail.js - 以等角(isometric)投影在 2D canvas 上畫出積木縮圖
// 用於積木匣，避免為每塊積木開一個 WebGL context。

/** 將顏色調亮或調暗，用於區分立方體三個面 */
function shade(hex, amount) {
    const c = hex.replace('#', '');
    const r = parseInt(c.substring(0, 2), 16);
    const g = parseInt(c.substring(2, 4), 16);
    const b = parseInt(c.substring(4, 6), 16);
    const f = (v) => Math.max(0, Math.min(255, Math.round(v + amount)));
    return 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')';
}

/**
 * 在 canvas 上畫出一塊 polycube。
 * @param {HTMLCanvasElement} canvas
 * @param {Array} cells 正規化後的格座標
 * @param {string} color 積木顏色
 */
export function drawPolycube(canvas, cells, color) {
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.clientWidth || 64;
    const cssH = canvas.clientHeight || 64;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // 依包圍盒決定縮放，讓積木填滿縮圖
    let maxX = 0, maxY = 0, maxZ = 0;
    for (const c of cells) {
        if (c[0] > maxX) maxX = c[0];
        if (c[1] > maxY) maxY = c[1];
        if (c[2] > maxZ) maxZ = c[2];
    }
    const spanW = (maxX + maxY + 2);
    const spanH = (maxX + maxY + 2) * 0.5 + (maxZ + 1) * 0.8;
    const s = Math.min(cssW / (spanW * 1.05), cssH / (spanH * 1.05));

    const w = s;              // 等角半寬
    const hh = s * 0.5;       // 等角半高
    const ch = s * 0.8;       // 立方高度

    // 計算整體中心以置中
    const pts = cells.map((c) => ({
        x: (c[0] - c[1]) * w,
        y: (c[0] + c[1]) * hh - c[2] * ch,
    }));
    const minPx = Math.min(...pts.map((p) => p.x)) - w;
    const maxPx = Math.max(...pts.map((p) => p.x)) + w;
    const minPy = Math.min(...pts.map((p) => p.y));
    const maxPy = Math.max(...pts.map((p) => p.y)) + 2 * hh + ch;
    const ox = cssW / 2 - (minPx + maxPx) / 2;
    const oy = cssH / 2 - (minPy + maxPy) / 2;

    // 等角畫家演算法：沿視線方向 (1,1,1) 由遠而近繪製
    const order = cells.slice().sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));

    const top = shade(color, 38);
    const left = shade(color, -34);
    const right = shade(color, -8);

    for (const c of order) {
        const px = ox + (c[0] - c[1]) * w;
        const py = oy + (c[0] + c[1]) * hh - c[2] * ch;

        // 上面（菱形）
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + w, py + hh);
        ctx.lineTo(px, py + 2 * hh);
        ctx.lineTo(px - w, py + hh);
        ctx.closePath();
        ctx.fillStyle = top;
        ctx.fill();
        ctx.strokeStyle = 'rgba(10,14,20,0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // 左面
        ctx.beginPath();
        ctx.moveTo(px - w, py + hh);
        ctx.lineTo(px, py + 2 * hh);
        ctx.lineTo(px, py + 2 * hh + ch);
        ctx.lineTo(px - w, py + hh + ch);
        ctx.closePath();
        ctx.fillStyle = left;
        ctx.fill();
        ctx.stroke();

        // 右面
        ctx.beginPath();
        ctx.moveTo(px, py + 2 * hh);
        ctx.lineTo(px + w, py + hh);
        ctx.lineTo(px + w, py + hh + ch);
        ctx.lineTo(px, py + 2 * hh + ch);
        ctx.closePath();
        ctx.fillStyle = right;
        ctx.fill();
        ctx.stroke();
    }
}
