// orbit.js - 簡易環繞攝影機控制器（滑鼠右鍵拖曳 / 觸控雙指），不依賴 three 的 addons
import * as THREE from '../../vendor/three.module.js';

export class OrbitCamera {
    constructor(camera, domElement) {
        this.camera = camera;
        this.dom = domElement;
        this.target = new THREE.Vector3(0, 0.6, 0);
        this.theta = Math.PI * 0.25;   // 水平角
        this.phi = Math.PI * 0.32;     // 仰角（自頂部量起）
        this.radius = 12;
        this.minRadius = 4;
        this.maxRadius = 28;
        this.minPhi = 0.15;
        this.maxPhi = Math.PI * 0.48;  // 不允許轉到地面以下
        this.update();
    }

    /** 依球座標更新攝影機位置 */
    update() {
        const sinPhi = Math.sin(this.phi);
        this.camera.position.set(
            this.target.x + this.radius * sinPhi * Math.sin(this.theta),
            this.target.y + this.radius * Math.cos(this.phi),
            this.target.z + this.radius * sinPhi * Math.cos(this.theta)
        );
        this.camera.lookAt(this.target);
    }

    rotate(dx, dy) {
        this.theta -= dx * 0.008;
        this.phi -= dy * 0.008;
        this.phi = Math.max(this.minPhi, Math.min(this.maxPhi, this.phi));
        this.update();
    }

    zoom(delta) {
        this.radius *= (1 + delta * 0.0015);
        this.radius = Math.max(this.minRadius, Math.min(this.maxRadius, this.radius));
        this.update();
    }

    /**
     * 依關卡尺寸自動取景：以模型包圍球配合垂直/水平視角求出剛好容納的距離，
     * 因此在手機的窄長畫面也不會被裁切或離得太遠。
     */
    frame(width, depth, height, aspect) {
        const h = height === undefined ? 2 : height;
        const a = (aspect && aspect > 0) ? aspect : 1;
        const radiusOfModel = 0.5 * Math.sqrt(width * width + depth * depth + h * h);
        const vFov = (this.camera.fov * Math.PI) / 180;
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * a);
        const distV = radiusOfModel / Math.sin(vFov / 2);
        const distH = radiusOfModel / Math.sin(hFov / 2);
        const dist = Math.max(distV, distH) * 1.16;
        this.radius = Math.max(this.minRadius, Math.min(this.maxRadius, dist));
        this.target.set(0, h / 2, 0);
        this.update();
    }

    reset() {
        this.theta = Math.PI * 0.25;
        this.phi = Math.PI * 0.32;
        this.update();
    }
}
