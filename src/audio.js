// Quiet paper taps made from filtered noise. No audio files needed.
const KEY = 'shook:muted';

export class PaperSound {
  constructor() {
    this.ctx = null;
    this.last = 0;
    try {
      this.muted = localStorage.getItem(KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  // Browsers only allow audio after a user gesture.
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const len = Math.floor(this.ctx.sampleRate * 0.4);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.out = this.ctx.createGain();
      this.out.gain.value = 1;
      this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(m) {
    this.muted = m;
    try {
      localStorage.setItem(KEY, m ? '1' : '0');
    } catch {}
  }

  ready() {
    return !this.muted && this.ctx && this.ctx.state === 'running';
  }

  // Filtered noise burst: the building block of every paper sound.
  noise({ freq, q = 0.8, attack = 0.003, decay = 0.05, peak = 0.03, hp = 500, at = 0 }) {
    const ctx = this.ctx;
    const now = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = hp;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(peak, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);
    src.connect(bp).connect(hpf).connect(env).connect(this.out);
    src.start(now, Math.random() * 0.2, attack + decay + 0.02);
  }

  tone({ freq, to = freq, decay = 0.06, peak = 0.02, at = 0 }) {
    const ctx = this.ctx;
    const now = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(to, now + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
    osc.connect(g).connect(this.out);
    osc.start(now);
    osc.stop(now + decay + 0.02);
  }

  // A soft swish as a crease is pressed.
  fold() {
    if (!this.ready()) return;
    this.noise({ freq: 1100 + Math.random() * 300, q: 0.6, attack: 0.05, decay: 0.16, peak: 0.03, hp: 400 });
  }

  // Cork easing out of the neck.
  lift() {
    if (!this.ready()) return;
    this.noise({ freq: 520, q: 1.2, attack: 0.01, decay: 0.05, peak: 0.025, hp: 200 });
    this.tone({ freq: 260, to: 190, decay: 0.06, peak: 0.014 });
  }

  // Cork settling back: a low, woody tock.
  seat() {
    if (!this.ready()) return;
    this.tone({ freq: 170, to: 140, decay: 0.08, peak: 0.04 });
    this.noise({ freq: 700, q: 1, attack: 0.002, decay: 0.035, peak: 0.025, hp: 250 });
  }

  // A small wall switch: press click, release clack, and a faint tone that
  // falls when the room goes dark and rises when it gets light.
  lightSwitch(dark) {
    if (!this.ready()) return;
    this.noise({ freq: 2600, q: 1.4, attack: 0.001, decay: 0.018, peak: 0.035, hp: 1400 });
    this.noise({ freq: 1500, q: 1.1, attack: 0.001, decay: 0.026, peak: 0.022, hp: 700, at: 0.045 });
    this.tone(dark ? { freq: 540, to: 380, decay: 0.16, peak: 0.01, at: 0.05 } : { freq: 380, to: 560, decay: 0.16, peak: 0.01, at: 0.05 });
  }

  hit(speed, onGlass) {
    const ctx = this.ctx;
    if (this.muted || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (now - this.last < 0.022) return;
    this.last = now;

    const i = Math.min(1, Math.max(0, (speed - 1.1) / 7));
    const peak = 0.01 + 0.07 * Math.pow(i, 1.2);
    const decay = 0.03 + 0.05 * i;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = onGlass ? 2200 + Math.random() * 1200 : 1400 + Math.random() * 1800;
    bp.Q.value = 0.8;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 700;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, now + decay);
    src.connect(bp).connect(hp).connect(env).connect(this.out);
    src.start(now, Math.random() * 0.3, decay + 0.02);

    // A faint glass tick on harder knocks against the jar.
    if (onGlass && i > 0.4) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 3100 + Math.random() * 700;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(0.006 * i, now + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
      osc.connect(g).connect(this.out);
      osc.start(now);
      osc.stop(now + 0.1);
    }
  }
}
