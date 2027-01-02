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
    // A swell of noise with a slow rise: a crowd's voice, unlike a clap or a bounce, does not start at once.
    _swell(freq, q, rise, dur, gain, at) {
      const c = this.ctx, t = c.currentTime + (at || 0), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noise; s.loop = true; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      g.gain.setValueAtTime(0.0008, t); g.gain.exponentialRampToValueAtTime(gain, t + rise); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      s.connect(f); f.connect(g); g.connect(this.out); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
    },
    // The ball on the strings. Every stroke has its own voice, and a faster ball is louder and brighter: topspin is a thump with a
    // brushing hiss, a flat drive cracks, a slice is a soft long "tchh", a volley is short, a smash and a serve boom.
    hit(kind, power, speed, shank) {
      if (!this._ok()) return;
      if (shank) { this.frame(); return; }
      const s = Math.max(0, Math.min(1, ((speed || 26) - 14) / 34)), k = power ? 1.15 : 1;
      switch (kind) {
        case 'serve': case 'smash':
          this._tone('sine', 270 + 50 * s, 80, 0.11, (0.5 + 0.25 * s) * k); this._tone('sine', 95, 50, 0.14, 0.28 + 0.1 * s);
          this._hiss('highpass', 2300 + 700 * s, 0.7, 0.055, (0.6 + 0.35 * s) * k); this._tone('triangle', 1350, 1000, 0.03, 0.06 + 0.05 * s); break;
        case 'flat':
          this._tone('sine', 250 + 70 * s, 100, 0.065, (0.36 + 0.3 * s) * k); this._hiss('highpass', 2600 + 800 * s, 0.7, 0.035, (0.45 + 0.35 * s) * k); this._tone('triangle', 1400, 1050, 0.028, 0.05 + 0.05 * s); break;
        case 'slice':
          this._tone('sine', 190, 120, 0.08, 0.2 + 0.1 * s); this._hiss('bandpass', 1300, 1.2, 0.13, 0.26 + 0.12 * s, 0, 1, 1900); break;
        case 'lob':
          this._tone('sine', 180, 110, 0.09, 0.2); this._hiss('bandpass', 1200, 1.1, 0.1, 0.24); break;
        case 'volley':
          this._tone('sine', 240 + 40 * s, 130, 0.05, 0.28 + 0.14 * s); this._hiss('bandpass', 2000, 1.1, 0.04, 0.36 + 0.15 * s); break;
        default: // topspin
          this._tone('sine', 210 + 60 * s, 95, 0.09, (0.3 + 0.28 * s) * k); this._hiss('bandpass', 1800 + 600 * s, 1.1, 0.085, (0.34 + 0.3 * s) * k); this._tone('triangle', 1150, 900, 0.03, 0.04 + 0.05 * s);
      }
    },
    // Off the frame: a wooden clack and very little ball.
    frame() {
      if (!this._ok()) return;
      this._tone('triangle', 920, 700, 0.04, 0.24); this._tone('square', 1500, 1300, 0.02, 0.06); this._tone('sine', 160, 110, 0.06, 0.16);
    },
    bounce(v, surf) {
      if (!this._ok()) return;
      const s = Math.min(1, v / 9);
      if (surf === 'clay') { this._tone('sine', 145, 68, 0.075, 0.24 * s + 0.05); this._hiss('lowpass', 1600, 0.7, 0.11, 0.26 * s + 0.05); }       // a thud and a little grit
      else if (surf === 'grass') { this._tone('sine', 125, 62, 0.06, 0.2 * s + 0.04); this._hiss('lowpass', 700, 0.7, 0.05, 0.08 * s + 0.02); }      // dull: the turf swallows it
      else { this._tone('sine', 200, 88, 0.065, 0.32 * s + 0.05); this._hiss('highpass', 3000, 0.7, 0.014, 0.16 * s + 0.02); this._hiss('lowpass', 1000, 0.7, 0.04, 0.08 * s + 0.02); } // a hard court answers with a "pock"
    },
    // Shoes: a squeak on a hard court when a player stops hard, a long scrape on clay, nothing much on grass.
    squeak(level, surf) {
      if (!this._ok()) return;
      if (surf === 'clay') { this._hiss('lowpass', 1100, 0.8, 0.26, 0.1 + 0.1 * level, 0, 0.9, 500); return; }
      if (surf === 'grass') return;
      const f = 2700 + Math.random() * 700;
      this._hiss('bandpass', f, 14, 0.07, 0.1 + 0.12 * level, 0, 1, f * 1.18);
      if (level > 0.5) this._hiss('bandpass', f * 1.07, 14, 0.06, 0.08 + 0.08 * level, 0.09, 1, f * 1.25);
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
    // How loud the stands are: 0 the hush before a serve, about 0.35 between points, 1 a long rally at its height.
    crowd(level) {
      if (!this.amb || !this.ctx) return;
      const t = this.ctx.currentTime, x = Math.max(0, Math.min(1, level));
      this.amb.g.gain.setTargetAtTime(0.014 + 0.085 * x, t, x < 0.1 ? 0.25 : 0.5); this.amb.f.frequency.setTargetAtTime(380 + 380 * x, t, 0.5);
    },
    // "Ooh": a ball that clips the tape or lands on the line.
    gasp(level) { if (!this._ok()) return; this._swell(430, 2.2, 0.1, 0.65, 0.22 * level); this._swell(900, 2.5, 0.12, 0.5, 0.08 * level); },
    // A cheer on top of the clapping, for the points worth one.
    roar(level) { if (!this._ok()) return; this._swell(700, 0.9, 0.18, 1.2 + 1.2 * level, 0.1 + 0.16 * level); this._swell(1300, 1.1, 0.22, 1 + level, 0.05 + 0.08 * level); },
    // The umpire, in the device's own voice where it has a Korean one. Off with the sound, or on its own in the settings.
    voiceOn: true,
    say(text) {
      const ss = root.speechSynthesis;
      if (this.muted || !this.voiceOn || !ss || !root.SpeechSynthesisUtterance || !text) return;
      try {
        const voices = ss.getVoices() || [], v = voices.find(x => /^ko/i.test(x.lang));
        if (voices.length && !v) return; // this device would read Korean with the wrong voice: better silent
        ss.cancel();
        const u = new root.SpeechSynthesisUtterance(text); u.lang = 'ko-KR'; u.rate = 1.05; u.pitch = 0.85; u.volume = 0.85; if (v) u.voice = v;
        ss.speak(u);
      } catch (e) { /* no speech on this device */ }
    },
    hush() { try { if (root.speechSynthesis) root.speechSynthesis.cancel(); } catch (e) { /* nothing to stop */ } },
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
        this.amb = { s, g, f };
      } else if (!on && this.amb) { try { this.amb.s.stop(); } catch (e) { /* already stopped */ } this.amb = null; }
    },
  };
})(window);
