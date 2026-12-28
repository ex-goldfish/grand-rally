/* Grand Rally — sound: every effect is synthesised with Web Audio, so there are no files to load. */
(function (root) {
  'use strict';
  const TG = root.TG = root.TG || {};
  const A = TG.Audio = {
    ctx: null, out: null, noise: null, amb: null, muted: false,
    // Must be called from a tap or key press: browsers only start audio on a user gesture.
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
      try {
        const AC = root.AudioContext || root.webkitAudioContext;
        if (!AC) return;
        const c = this.ctx = new AC();
        this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.9;
        const comp = c.createDynamicsCompressor();
        this.out.connect(comp); comp.connect(c.destination);
        const n = c.sampleRate * 2, buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
        this.noise = buf;
      } catch (e) { this.ctx = null; }
    },
    setMuted(m) { this.muted = m; if (this.out) this.out.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.03); },
    _ok() { return this.ctx && !this.muted && this.ctx.state === 'running'; },
    _tone(type, f0, f1, dur, gain, at) {
      const c = this.ctx, t = c.currentTime + (at || 0), o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      o.connect(g); g.connect(this.out); o.start(t); o.stop(t + dur + 0.02);
    },
    _hiss(kind, freq, q, dur, gain, at, rate, sweep) {
      const c = this.ctx, t = c.currentTime + (at || 0), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noise; s.playbackRate.value = rate || 1;
      f.type = kind; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
      if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
      g.gain.setValueAtTime(0.0008, t); g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.012, dur * 0.2)); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      s.connect(f); f.connect(g); g.connect(this.out);
      s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.03);
    },
    hit(kind, power) {
      if (!this._ok()) return;
      const big = kind === 'serve' || kind === 'smash' || power, soft = kind === 'slice' || kind === 'lob', flat = kind === 'flat';
      this._tone('sine', big ? 260 : soft ? 200 : flat ? 250 : 230, big ? 90 : 110, flat ? 0.07 : 0.1, big ? 0.6 : soft ? 0.28 : flat ? 0.55 : 0.42);
      // the strings brushing up the ball (topspin) or under it (slice) hiss longer than a flat hit, which cracks
      this._hiss('bandpass', big ? 2300 : soft ? 1400 : flat ? 2600 : 1900, 1.1, big ? 0.09 : soft ? 0.12 : flat ? 0.04 : 0.08, big ? 0.8 : soft ? 0.4 : 0.55);
    },
    bounce(v, surf) {
      if (!this._ok()) return;
      const s = Math.min(1, v / 9);
      if (surf === 'clay') { this._tone('sine', 150, 70, 0.07, 0.25 * s + 0.05); this._hiss('lowpass', 1400, 0.7, 0.09, 0.22 * s + 0.04); }
      else if (surf === 'grass') { this._tone('sine', 130, 65, 0.06, 0.2 * s + 0.04); this._hiss('lowpass', 800, 0.7, 0.05, 0.1 * s + 0.02); }
      else { this._tone('sine', 190, 85, 0.07, 0.32 * s + 0.05); this._hiss('lowpass', 1000, 0.7, 0.04, 0.1 * s + 0.02); }
    },
    net(cord) { if (!this._ok()) return; if (cord) this._tone('triangle', 520, 300, 0.08, 0.2); else this._hiss('lowpass', 520, 0.6, 0.2, 0.45); },
    wall() { if (this._ok()) this._tone('sine', 110, 60, 0.12, 0.3); },
    swoosh() { if (this._ok()) this._hiss('bandpass', 700, 1.4, 0.16, 0.12, 0, 1, 2000); },
    toss() { if (this._ok()) this._hiss('bandpass', 900, 2, 0.1, 0.05, 0, 1, 1500); },
    ui() { if (this._ok()) this._tone('triangle', 660, 880, 0.05, 0.12); },
    // The line call: a short two-note signal, low for a miss.
    call(reason) {
      if (!this._ok()) return;
      if (reason === 'out' || reason === 'net' || reason === 'fault' || reason === 'df') { this._tone('square', 620, 600, 0.09, 0.07); this._tone('square', 470, 450, 0.14, 0.07, 0.11); }
      else if (reason === 'let') this._tone('square', 700, 700, 0.12, 0.06);
    },
    applause(level) { // a crowd is many single claps
      if (!this._ok()) return;
      const n = Math.round(26 + 70 * level), dur = 1.1 + 1.3 * level;
      for (let i = 0; i < n; i++) {
        const at = Math.pow(Math.random(), 1.6) * dur;
        this._hiss('bandpass', 900 + Math.random() * 1900, 0.9, 0.035 + Math.random() * 0.03, (0.05 + 0.1 * level) * (1 - at / (dur * 1.2)), at, 0.8 + Math.random() * 0.7);
      }
    },
    jingle(kind) {
      if (!this._ok()) return;
      const seq = kind === 'win' ? [523, 659, 784, 1047, 1319] : kind === 'lose' ? [440, 370, 311] : kind === 'set' ? [523, 659, 784] : [587, 784];
      seq.forEach((f, i) => this._tone('triangle', f, f, kind === 'win' && i === seq.length - 1 ? 0.5 : 0.18, 0.14, i * 0.13));
    },
    // Room tone of a full stadium, on while a match is in progress.
    ambient(on) {
      if (!this.ctx) return;
      if (on && !this.amb) {
        const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
        s.buffer = this.noise; s.loop = true; f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0.045;
        s.connect(f); f.connect(g); g.connect(this.out); s.start();
        this.amb = { s, g };
      } else if (!on && this.amb) { try { this.amb.s.stop(); } catch (e) { /* already stopped */ } this.amb = null; }
    },
  };
})(window);
