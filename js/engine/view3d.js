// view3d.js - Three.js 場景：底板、兩層外框籠、積木、幽靈預覽與滑鼠/觸控拾取
import * as THREE from '../../vendor/three.module.js';
import { OrbitCamera } from './orbit.js';

const CELL = 1;

/** 3D 場景配色，與 css/style.css 的兩套主題對應 */
export const THEMES_3D = {
    warm: {
        clear: 0xf2ecdf,
        plate: 0xc4b393,
        // 線材質不受光照影響，淺底下必須夠深才看得出目標空間的邊界
        cage: 0x6f5c42,
        cageOpacity: 0.95,
        edge: 0x4a3f33,
        edgeOpacity: 0.32,
        ghostEdgeOpacity: 0.2,
        hemiSky: 0xfff6e6,
        hemiGround: 0xa8977a,
        fill: 0xffe3bd,
    },
    dark: {
        clear: 0x10141b,
        plate: 0x51617a,
        cage: 0x8fb0d6,
        cageOpacity: 0.62,
        edge: 0x101418,
        edgeOpacity: 0.85,
        ghostEdgeOpacity: 0.4,
        hemiSky: 0xdfe9ff,
        hemiGround: 0x1b2028,
        fill: 0x99bbff,
    },
};

export class View3D {
    constructor(canvas, themeName = 'warm') {
        this.canvas = canvas;
        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
        this.orbit = new OrbitCamera(this.camera, canvas);

        // 光源：半球光提供環境亮度，平行光提供立體感
        this.hemi = new THREE.HemisphereLight(0xdfe9ff, 0x1b2028, 1.05);
        this.scene.add(this.hemi);
        const dir = new THREE.DirectionalLight(0xffffff, 1.15);
        dir.position.set(6, 12, 8);
        this.scene.add(dir);
        this.fillLight = new THREE.DirectionalLight(0x99bbff, 0.35);
        this.fillLight.position.set(-8, 6, -6);
        this.scene.add(this.fillLight);

        this.boardGroup = new THREE.Group();
        this.cageGroup = new THREE.Group();
        this.piecesGroup = new THREE.Group();
        this.ghostGroup = new THREE.Group();
        this.scene.add(this.boardGroup, this.cageGroup, this.piecesGroup, this.ghostGroup);

        this.raycaster = new THREE.Raycaster();
        this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

        this.offX = 0;
        this.offY = 0;
        this.puzzle = null;
        this.footprintKeys = new Set();

        this.cubeGeo = new THREE.BoxGeometry(0.94, 0.94, 0.94);
        this.edgeGeo = new THREE.EdgesGeometry(this.cubeGeo);
        // 底板與外框籠的幾何/材質全場共用；標記 __shared 讓 clearGroup 不要釋放它們，
        // 換主題時只需改這兩個材質的顏色，不必重建整個場景。
        this.plateGeo = new THREE.BoxGeometry(0.98, 0.16, 0.98);
        this.cageGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 2, 1));
        this.plateMat = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.0 });
        this.cageMat = new THREE.LineBasicMaterial({ transparent: true });
        [this.cubeGeo, this.edgeGeo, this.plateGeo, this.cageGeo, this.plateMat, this.cageMat]
            .forEach((o) => { o.__shared = true; });

        this.setTheme(themeName);

        this._running = false;
        this._onResize = () => this.resize();
        window.addEventListener('resize', this._onResize);
    }

    /** 由格座標換算世界座標（y 軸為高度） */
    worldOf(cell) {
        return new THREE.Vector3(
            cell[0] - this.offX,
            cell[2] + 0.5,
            cell[1] - this.offY
        );
    }

    /** 由世界座標換算回底面格座標 */
    cellOf(point) {
        return [
            Math.round(point.x + this.offX),
            Math.round(point.z + this.offY),
        ];
    }

    /** 載入關卡：重建底板與外框籠 */
    setPuzzle(puzzle) {
        this.puzzle = puzzle;
        this.clearGroup(this.boardGroup);
        this.clearGroup(this.cageGroup);
        this.clearGroup(this.piecesGroup);
        this.clearGhost();

        const xs = puzzle.footprint.map((c) => c[0]);
        const ys = puzzle.footprint.map((c) => c[1]);
        const minX = Math.min(...xs), maxX = Math.max(...xs);
        const minY = Math.min(...ys), maxY = Math.max(...ys);
        this.offX = (minX + maxX) / 2;
        this.offY = (minY + maxY) / 2;
        this.footprintKeys = new Set(puzzle.footprint.map((c) => c.join(',')));

        for (const [x, y] of puzzle.footprint) {
            const plate = new THREE.Mesh(this.plateGeo, this.plateMat);
            const w = this.worldOf([x, y, 0]);
            plate.position.set(w.x, -0.06, w.z);
            this.boardGroup.add(plate);

            // 兩層高的外框線籠，標示合法空間
            const cage = new THREE.LineSegments(this.cageGeo, this.cageMat);
            cage.position.set(w.x, 1, w.z);
            this.cageGroup.add(cage);
        }

        // 先更新畫布尺寸取得正確長寬比，再依關卡大小取景
        this.resize();
        this.boardWidth = maxX - minX + 1;
        this.boardDepth = maxY - minY + 1;
        this.orbit.frame(this.boardWidth, this.boardDepth, 2, this.camera.aspect);
    }

    clearGroup(group) {
        while (group.children.length) {
            const c = group.children.pop();
            if (c.geometry && !c.geometry.__shared) c.geometry.dispose();
            if (c.material && c.material.dispose && !c.material.__shared) c.material.dispose();
        }
    }

    /**
     * 套用主題：只改共用材質與光源顏色，不重建場景。
     * 已放置的積木有各自的描邊材質，需由呼叫端在換色後重繪（renderPlaced）。
     */
    setTheme(name) {
        const t = THEMES_3D[name] || THEMES_3D.warm;
        this.themeName = THEMES_3D[name] ? name : 'warm';
        this.theme = t;
        this.renderer.setClearColor(t.clear, 1);
        this.plateMat.color.setHex(t.plate);
        this.cageMat.color.setHex(t.cage);
        this.cageMat.opacity = t.cageOpacity;
        this.hemi.color.setHex(t.hemiSky);
        this.hemi.groundColor.setHex(t.hemiGround);
        this.fillLight.color.setHex(t.fill);
    }

    /** 建立一塊積木的 3D 物件 */
    buildPieceObject(cells, color, opts = {}) {
        const group = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(color),
            roughness: 0.55,
            metalness: 0.05,
            transparent: !!opts.transparent,
            opacity: opts.opacity === undefined ? 1 : opts.opacity,
        });
        const edgeMat = new THREE.LineBasicMaterial({
            color: this.theme.edge,
            transparent: true,
            opacity: opts.transparent ? this.theme.ghostEdgeOpacity : this.theme.edgeOpacity,
        });
        for (const cell of cells) {
            const mesh = new THREE.Mesh(this.cubeGeo, mat);
            mesh.position.copy(this.worldOf(cell));
            group.add(mesh);
            const edges = new THREE.LineSegments(this.edgeGeo, edgeMat);
            edges.position.copy(mesh.position);
            group.add(edges);
        }
        return group;
    }

    /** 依遊戲狀態重繪已放置的積木 */
    renderPlaced(gameState) {
        this.clearGroup(this.piecesGroup);
        for (const [pieceId, entry] of gameState.placed) {
            const piece = this.puzzle.pieces[pieceId];
            const obj = this.buildPieceObject(entry.cells, piece.color);
            obj.userData.pieceId = pieceId;
            obj.children.forEach((c) => { c.userData.pieceId = pieceId; });
            this.piecesGroup.add(obj);
        }
    }

    /** 顯示幽靈預覽：合法為綠、非法為紅 */
    setGhost(cells, valid) {
        this.clearGhost();
        const color = valid ? 0x54d98c : 0xe0574a;
        const obj = this.buildPieceObject(cells, color, { transparent: true, opacity: 0.45 });
        this.ghostGroup.add(obj);
    }

    clearGhost() {
        this.clearGroup(this.ghostGroup);
    }

    /** 螢幕座標轉為 NDC 並設定射線 */
    setRayFromEvent(clientX, clientY) {
        // 相機矩陣平時只在 render 時更新；剛轉完視角就點擊會拿到上一幀的舊矩陣，需先同步
        this.camera.updateMatrixWorld();
        const rect = this.canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2(
            ((clientX - rect.left) / rect.width) * 2 - 1,
            -((clientY - rect.top) / rect.height) * 2 + 1
        );
        this.raycaster.setFromCamera(ndc, this.camera);
    }

    /** 拾取底面格：與 y=0 平面求交，回傳 [x,y] 或 null（落在外框之外亦回傳座標） */
    pickCell(clientX, clientY) {
        this.setRayFromEvent(clientX, clientY);
        const hit = new THREE.Vector3();
        if (!this.raycaster.ray.intersectPlane(this.groundPlane, hit)) return null;
        return this.cellOf(hit);
    }

    /** 拾取已放置的積木，回傳 pieceId 或 null */
    pickPlacedPiece(clientX, clientY) {
        this.setRayFromEvent(clientX, clientY);
        const hits = this.raycaster.intersectObjects(this.piecesGroup.children, true);
        for (const h of hits) {
            const id = h.object.userData.pieceId;
            if (id !== undefined) return id;
        }
        return null;
    }

    resize() {
        const parent = this.canvas.parentElement;
        if (!parent) return;
        const w = parent.clientWidth;
        const h = parent.clientHeight;
        if (w === 0 || h === 0) return;
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
    }

    render() {
        this.renderer.render(this.scene, this.camera);
    }

    start() {
        if (this._running) return;
        this._running = true;
        const loop = () => {
            if (!this._running) return;
            this.render();
            requestAnimationFrame(loop);
        };
        loop();
    }

    stop() {
        this._running = false;
    }
}
