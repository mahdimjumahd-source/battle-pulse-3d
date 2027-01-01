// Procedural Web Audio API synthesizer for FPS SFX & energetic background pulse loop
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.musicEnabled = false;
    this.musicTimer = null;
    this.stepIdx = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!on) this.stopMusic();
  }

  setMusic(on) {
    this.musicEnabled = !!on;
    if (on && this.enabled) this.startMusic();
    else this.stopMusic();
  }

  playShot(weaponId, silenced = false) {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const gainScale = silenced ? 0.35 : 1.0;

    // Noise burst for gunshot punch
    const dur = weaponId === "sniper" ? 0.28 : weaponId === "launcher" ? 0.32 : weaponId === "smg" ? 0.08 : 0.14;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (data.length * 0.28));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = silenced ? "lowpass" : "bandpass";
    filter.frequency.setValueAtTime(
      weaponId === "sniper" ? 520 : weaponId === "launcher" ? 260 : weaponId === "pistol" ? 1300 : weaponId === "smg" ? 1800 : 950,
      now
    );

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28 * gainScale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter).connect(g).connect(this.ctx.destination);
    noise.start(now);

    // Sub punch oscillator
    const osc = this.ctx.createOscillator();
    osc.type = weaponId === "launcher" ? "sine" : "triangle";
    const startFreq = weaponId === "sniper" ? 170 : weaponId === "launcher" ? 120 : weaponId === "smg" ? 240 : 195;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.12);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.22 * gainScale, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(og).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playHit(headshot = false) {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = headshot ? "sine" : "square";
    osc.frequency.setValueAtTime(headshot ? 1240 : 620, now);
    if (headshot) osc.frequency.exponentialRampToValueAtTime(1780, now + 0.09);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(headshot ? 0.2 : 0.1, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (headshot ? 0.16 : 0.06));
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playReload() {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [0, 0.22, 0.48].forEach((offset, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(320 + i * 160, now + offset);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.09, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.06);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.07);
    });
  }

  playExplosion() {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const dur = 0.65;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (data.length * 0.35));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(380, now);
    filter.frequency.exponentialRampToValueAtTime(60, now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter).connect(g).connect(this.ctx.destination);
    src.start(now);
  }

  playStep(surface = "city") {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    const base = surface === "factory" ? 130 : surface === "desert" ? 80 : 100;
    osc.frequency.setValueAtTime(base + Math.random() * 25, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.045, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  playJump() {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.11);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playLand() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  startMusic() {
    if (this.musicTimer || !this.enabled || !this.musicEnabled) return;
    this.unlock();
    const notes = [110, 110, 130.8, 110, 146.8, 130.8, 98, 123.5];
    this.musicTimer = setInterval(() => {
      if (!this.ctx || !this.enabled || !this.musicEnabled) return;
      const now = this.ctx.currentTime;
      const freq = notes[this.stepIdx % notes.length];
      this.stepIdx++;
      const osc = this.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, now);
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(340, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.032, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      osc.connect(filter).connect(g).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.21);
    }, 230);
  }

  stopMusic() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }
}
