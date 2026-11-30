// Lightweight zero-dependency Web Audio API procedural sound effects

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.lastHitTime = 0;
    this.lastGemTime = 0;
    this.gemCombo = 0;
  }

  setEnabled(val) {
    this.enabled = Boolean(val);
  }

  unlock() {
    if (!this.enabled) return;
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _tone(freq, endFreq, duration, type = 'triangle', gainVal = 0.08, delay = 0) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
    }
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(gainVal, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.01);
  }

  playGem() {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const now = performance.now();
    if (now - this.lastGemTime < 35) return;
    if (now - this.lastGemTime < 380) {
      this.gemCombo = Math.min(12, this.gemCombo + 1);
    } else {
      this.gemCombo = 0;
    }
    this.lastGemTime = now;
    const base = 540 * Math.pow(1.055, this.gemCombo);
    this._tone(base, base * 1.25, 0.075, 'sine', 0.055);
  }

  playHit(isCrit = false) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const now = performance.now();
    if (now - this.lastHitTime < 45) return;
    this.lastHitTime = now;
    if (isCrit) {
      this._tone(320, 140, 0.08, 'sawtooth', 0.06);
    } else {
      this._tone(180, 95, 0.05, 'triangle', 0.045);
    }
  }

  playDash() {
    this._tone(420, 140, 0.14, 'sine', 0.09);
    this._tone(680, 260, 0.1, 'triangle', 0.05, 0.02);
  }

  playPlayerHurt() {
    this._tone(190, 65, 0.22, 'sawtooth', 0.11);
  }

  playLevelUp() {
    this._tone(440, 440, 0.12, 'triangle', 0.09, 0);
    this._tone(554.37, 554.37, 0.12, 'triangle', 0.09, 0.08);
    this._tone(659.25, 659.25, 0.14, 'triangle', 0.1, 0.16);
    this._tone(880, 920, 0.28, 'sine', 0.11, 0.24);
  }

  playChest() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this._tone(n, n * 1.02, 0.16, 'triangle', 0.1, i * 0.075);
    });
  }

  playBossWarn() {
    this._tone(160, 120, 0.25, 'sawtooth', 0.11, 0);
    this._tone(160, 110, 0.35, 'sawtooth', 0.11, 0.28);
  }

  playBomb() {
    this._tone(140, 32, 0.45, 'sawtooth', 0.15);
    this._tone(240, 48, 0.35, 'square', 0.09);
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((n, i) => {
      this._tone(n, n, 0.22, 'triangle', 0.1, i * 0.09);
    });
  }

  playDefeat() {
    this._tone(311, 220, 0.2, 'sawtooth', 0.09, 0);
    this._tone(220, 110, 0.38, 'sawtooth', 0.09, 0.22);
  }
}

export const sound = new SoundEngine();
