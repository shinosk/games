// Procedural Web Audio sound effects (no external audio assets required)

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        try {
          this.ctx = new AudioCtx();
        } catch {
          return null;
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  playTone(freq, duration = 0.1, type = 'triangle', volume = 0.08, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  clickHarvest() {
    this.playTone(520 + Math.random() * 90, 0.07, 'sine', 0.06);
  }

  build() {
    this.playTone(293.66, 0.09, 'triangle', 0.08, 0);
    this.playTone(440, 0.12, 'triangle', 0.08, 0.055);
  }

  syncSuccess(combo = 1) {
    const base = 440 * Math.pow(1.06, Math.min(combo, 6));
    this.playTone(base, 0.14, 'sine', 0.09, 0);
    this.playTone(base * 1.25, 0.16, 'sine', 0.08, 0.06);
    this.playTone(base * 1.5, 0.22, 'triangle', 0.08, 0.12);
  }

  skillActivate() {
    [392, 493.88, 587.33, 783.99].forEach((f, idx) => {
      this.playTone(f, 0.22, 'triangle', 0.075, idx * 0.05);
    });
  }

  stormAlert() {
    this.playTone(196, 0.18, 'sawtooth', 0.04, 0);
    this.playTone(174.61, 0.24, 'sawtooth', 0.04, 0.16);
  }

  ascend() {
    [261.63, 329.63, 392, 523.25, 659.25].forEach((f, idx) => {
      this.playTone(f, 0.35, 'sine', 0.08, idx * 0.08);
    });
  }
}

export const sound = new SoundEngine();
