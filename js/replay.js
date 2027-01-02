/* Grand Rally — replays.
 * The last few seconds of play are kept as they happen, sixty times a second. A point worth seeing again is cut out of that and
 * played back slowly, slowest of all around the stroke that won it. What plays back looks like a Match to the renderer. */
(function (root) {
  'use strict';
  const TG = root.TG || (root.TG = {});
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t;
  const RATE = 1 / 60, KEEP = 14;      // one frame every RATE seconds of play; KEEP seconds are held
  const SLOW = 0.66, SUPER = 0.22;     // playback speed, and the speed around the deciding stroke

  const snapP = p => { const o = Object.assign({}, p); o.anim = Object.assign({}, p.anim); o.ready = p.ready ? Object.assign({}, p.ready) : null; o.ai = null; o.in = { x: 0, y: 0 }; o.aim = null; o.sw = null; return o; };
  const snapB = b => { const o = Object.assign({}, b); o.path = []; o.land = null; return o; };
  const SHOWN = { hit: 1, bounce: 1, net: 1 }; // what is seen again in a replay: the spark at contact, the dust of a bounce, the net moving

  class Recorder {
    constructor() { this.frames = []; this.events = []; this.t = 0; this.acc = RATE; }
    // Call after every step of the match.
    tick(m, dt) {
      this.t += dt; this.acc += dt;
      if (this.acc < RATE) return;
      this.acc -= RATE; if (this.acc > RATE) this.acc = 0;
      const F = this.frames;
      F.push({ t: this.t, state: m.state, st: m.st, hits: m.rallyHits, p: [snapP(m.players[0]), snapP(m.players[1])], b: snapB(m.ball) });
      if (F.length > KEEP / RATE + 120) { F.splice(0, 120); const t0 = F[0].t; let n = 0; while (n < this.events.length && this.events[n].t < t0) n++; if (n) this.events.splice(0, n); }
    }
    note(e) { if (SHOWN[e.type]) this.events.push({ t: this.t, e }); }
    // When the last stroke of the point was struck, and the one before it (0 if there was none in what is kept).
    strokes() {
      let last = 0, prev = 0, kind = '';
      for (let i = this.events.length - 1; i >= 0; i--) {
        const x = this.events[i];
        if (x.e.type !== 'hit') continue;
        if (!last) { last = x.t; kind = x.e.kind; } else { prev = x.t; break; }
      }
      return { last, prev, kind };
    }
    // Cut the play between two moments out of what is kept. key: the moment to slow right down for.
    cut(t0, t1, key, info) {
      const frames = this.frames.filter(f => f.t >= t0 && f.t <= t1);
      if (frames.length < 20) return null;
      return Object.assign({ frames, events: this.events.filter(x => x.t >= frames[0].t && x.t <= t1), t0: frames[0].t, t1: frames[frames.length - 1].t, key }, info);
    }
  }

  const NUM = ['x', 'y', 'vx', 'vy', 'run', 'charge', 'split', 'slide', 'en'];
  class Replay {
    constructor(clip, m) {
      const f = clip.frames[0];
      this.replay = true; this.demo = false; this.practice = null; this.remote = false; this.versus = false; this.assist = 'easy';
      this.surf = m.surf; this.level = m.level; this.format = m.format; this.score = { server: clip.server, tb: false };
      this.serveNum = clip.serveNum || 1; this.tossIdeal = m.tossIdeal;
      this.clip = clip; this.t = clip.t0; this.i = 0; this.ei = 0; this.done = false; this.time = 0; this.shown = 0;
      this.players = [snapP(f.p[0]), snapP(f.p[1])]; this.ball = snapB(f.b);
      this.state = f.state; this.st = f.st; this.rallyHits = f.hits; this.events = [];
      this.update(0);
    }
    _canHit() { return false; }
    // How fast it is playing just now: slowest around the deciding stroke.
    rate() { const d = Math.abs(this.t - this.clip.key); return d < 0.1 ? SUPER : d < 0.32 ? lerp(SUPER, SLOW, (d - 0.1) / 0.22) : SLOW; }
    // dt: seconds on the screen.
    update(dt) {
      const c = this.clip, F = c.frames, step = dt * this.rate();
      this.shown += dt; this.t += step; this.time += step;
      if (this.t >= c.t1) { this.t = c.t1; this.done = true; }
      while (this.i < F.length - 2 && F[this.i + 1].t <= this.t) this.i++;
      const a = F[this.i], b = F[Math.min(F.length - 1, this.i + 1)], u = b.t > a.t ? clamp((this.t - a.t) / (b.t - a.t), 0, 1) : 0;
      this.state = a.state; this.st = lerp(a.st, b.state === a.state && b.st >= a.st ? b.st : a.st, u); this.rallyHits = a.hits;
      for (let k = 0; k < 2; k++) {
        const p = this.players[k], pa = a.p[k], pb = b.p[k], an = p.anim;
        Object.assign(p, pa); p.anim = Object.assign(an, pa.anim);
        const jump = Math.hypot(pb.x - pa.x, pb.y - pa.y) > 1.5; // not across a cut to another place
        if (!jump) for (const key of NUM) if (typeof pa[key] === 'number' && typeof pb[key] === 'number') p[key] = lerp(pa[key], pb[key], u);
        const A = pa.anim, B = pb.anim;
        if (A.kind === B.kind && A.sub === B.sub && B.t >= A.t) an.t = lerp(A.t, B.t, u);
        if (typeof A.eta === 'number' && typeof B.eta === 'number' && A.kind === B.kind) an.eta = lerp(A.eta, B.eta, u);
        if (typeof A.load === 'number' && typeof B.load === 'number') an.load = lerp(A.load, B.load, u);
      }
      const ba = a.b, bb = b.b, ball = this.ball;
      Object.assign(ball, ba);
      if (ba.mode === bb.mode && ba.lastHitter === bb.lastHitter && Math.hypot(bb.x - ba.x, bb.y - ba.y, bb.z - ba.z) < 2.5) { ball.x = lerp(ba.x, bb.x, u); ball.y = lerp(ba.y, bb.y, u); ball.z = Math.max(0, lerp(ba.z, bb.z, u)); }
      while (this.ei < c.events.length && c.events[this.ei].t <= this.t) this.events.push(c.events[this.ei++].e);
    }
  }

  // How much a point is worth seeing again, and what to call it. Errors are left out unless the rally was a long one.
  // e: the point event; x: { stake, tw, jump, kmh, cord } gathered while it was played.
  TG.rateReplay = function (e, x) {
    const r = e.res || {}, clean = e.reason === 'winner' || e.reason === 'ace';
    let s = 0, cap = '';
    if (e.reason === 'ace') { s += 2.5; cap = '에이스' + (x.kmh ? ' · ' + x.kmh + ' km/h' : ''); }
    else if (e.reason === 'winner') { s += e.rally <= 2 ? 1.5 : 2.5; cap = e.rally <= 2 ? '리턴 위너' : '위너'; }
    if (e.rally >= 10) { s += 2.5; cap = e.rally + '타 랠리'; } else if (e.rally >= 7) s += 1;
    if (clean && x.tw) { s += 3; cap = '트위너'; }
    if (clean && x.jump) { s += 2; cap = '점프 스매시'; }
    if (clean && x.cord) s += 0.5;
    if (clean || e.rally >= 10) s += r.match ? 3 : r.set ? 2 : x.stake === 1 && r.game ? 1.5 : r.game ? 0.5 : 0;
    if (!clean && e.rally < 10) s = 0;
    return { score: s, caption: cap };
  };

  TG.Recorder = Recorder; TG.Replay = Replay;
})(typeof window !== 'undefined' ? window : globalThis);
