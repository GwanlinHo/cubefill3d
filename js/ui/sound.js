// sound.js - 以 WebAudio 即時合成音效，不需要任何音檔，完全離線可用
export class Sound {
    constructor(enabled) {
        this.enabled = !!enabled;
        this.ctx = null;
    }

    /** 首次使用者操作時建立/解鎖音訊環境（iOS 需要） */
    unlock() {
        if (!this.ctx) {
            const Ctor = window.AudioContext || window.webkitAudioContext;
            if (!Ctor) return;
            try { this.ctx = new Ctor(); } catch (e) { this.ctx = null; return; }
        }
        if (this.ctx.state === 'suspended') this.ctx.resume();
    }

    setEnabled(v) {
        this.enabled = !!v;
    }

    /** 播放單一音 */
    tone(freq, duration, type, gainValue) {
        if (!this.enabled || !this.ctx) return;
        const t0 = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        const g = gainValue === undefined ? 0.12 : gainValue;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(g, t0 + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(t0);
        osc.stop(t0 + duration + 0.02);
    }

    select() { this.tone(520, 0.08, 'triangle', 0.09); }
    rotate() { this.tone(380, 0.07, 'square', 0.05); }
    place() { this.tone(660, 0.11, 'triangle', 0.11); }
    invalid() { this.tone(150, 0.16, 'sawtooth', 0.07); }
    remove() { this.tone(300, 0.08, 'sine', 0.08); }

    win() {
        if (!this.enabled || !this.ctx) return;
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, i) => {
            setTimeout(() => this.tone(f, 0.22, 'triangle', 0.12), i * 110);
        });
    }
}
