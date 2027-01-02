/* Grand Rally — renderer
   One fixed broadcast camera behind the near baseline. The stadium, court and lines are drawn
   once into a static layer (per size and venue); players, ball, net and effects are drawn live. */
(function (root) {
  'use strict';
  const TG = root.TG, COURT = TG.COURT, AREA = TG.AREA, netH = TG.netH, clamp = TG.clamp;
  const TAU = Math.PI * 2, DEG = Math.PI / 180;
  const CAM_R = 40, CAM_Y = -0.2;
  const FONT = '"Barlow Condensed","IBM Plex Sans KR","Apple SD Gothic Neo","Malgun Gothic","Arial Narrow",sans-serif';
  const CHALK = '#f4f1e6', BALL = '#dcf43a';
  const SKIN = ['#e7b48c', '#c98d63', '#f0c8a4', '#a9714a', '#d9a27a'];
  const DAY_CROWD = ['#f2efe6', '#d9d4c8', '#9fc3de', '#e8d37a', '#e39b86', '#7fa58c', '#c8cdd6', '#ffffff', '#b7c9a8'];

  const VENUES = {
    hard: { night: true, sky: ['#02050a', '#0a1826'], stand: ['#0c1724', '#101e2e'], crowdA: 0.55,
      crowd: ['#8d99a8', '#c9c2b4', '#6f7f93', '#b98f7a', '#d9d4c8', '#566579', '#a4b3c2', '#c96b55', '#d9c06a'],
      wall: '#0d2536', cap: '#1b415a', apron: ['#1f6e5b', '#1f6e5b'], court: ['#2c63a8', '#2c63a8'], line: CHALK,
      letter: 'rgba(244,241,230,0.15)', vig: 0.55, shadow: 0.2 },
    clay: { night: false, sky: ['#5f9fce', '#d5e6ee'], stand: ['#2f4038', '#37493f'], crowdA: 0.92, crowd: DAY_CROWD,
      wall: '#1d4636', cap: '#2c6049', apron: ['#c2603a', '#c2603a'], court: ['#cb693f', '#cb693f'], line: '#f6efe4',
      letter: 'rgba(80,30,12,0.18)', vig: 0.2, shadow: 0.3 },
    grass: { night: false, sky: ['#7db6e2', '#e2f0f8'], stand: ['#22382d', '#2a4336'], crowdA: 0.92, crowd: DAY_CROWD,
      wall: '#16372a', cap: '#24523b', apron: ['#3c8a37', '#439140'], court: ['#48993e', '#52a347'], line: '#ffffff',
      letter: 'rgba(255,255,255,0.13)', vig: 0.18, shadow: 0.3 },
  };
  // What the person may wear and carry: one palette for the shirt, the shorts and the racket.
  const KIT = { white: '#f4f1e6', black: '#16181d', navy: '#14273b', sky: '#3fb6f2', red: '#d0263f', orange: '#f0902e', lime: BALL, green: '#2e9e6b', pink: '#f08aa8', purple: '#7a5cd6' };
  const LOOKS = {
    me: { shirt: '#f4f1e6', shorts: '#14273b', skin: '#e7b48c', hair: '#2a1d16', band: BALL, racket: BALL, shoe: '#ffffff' },
    rookie: { shirt: '#62c7b5', shorts: '#f4f1e6', skin: '#d9a27a', hair: '#3a2a1f', band: '#f4f1e6', racket: '#f4f1e6', shoe: '#ffffff' },
    pro: { shirt: '#f0a92e', shorts: '#1d2530', skin: '#c98d63', hair: '#16110e', band: '#1d2530', racket: '#f4f1e6', shoe: '#ffffff' },
    champ: { shirt: '#d0263f', shorts: '#111318', skin: '#e2ad86', hair: '#111111', band: '#111318', racket: '#f4f1e6', shoe: '#ffffff' },
    rival: { shirt: '#3fb6f2', shorts: '#f4f1e6', skin: '#d9a27a', hair: '#231a14', band: '#f4f1e6', racket: '#f4f1e6', shoe: '#ffffff' }, // the other person in an online match
  };
  // Stroke keyframes for a right-hander seen from behind: [time, hand x, hand y, racket angle, shoulder turn, off-hand x, off-hand y].
  // x is out towards the racket side and y up, both in metres from the middle of the shoulders. The angle is 0 with the racket
  // pointing out to the racket side and 90° straight up. The turn runs from 1 (coiled towards the racket side) to -1. An
  // off-hand x of null puts that hand on the handle. Every stroke meets the ball at time 0.24. The far player is the mirror image.
  /* ---------- how the strokes are played ----------
     Shaped after how the strokes are described in coaching and in the biomechanics literature:
     - forehand: a unit turn with the racket up and the other arm across; the racket drops below the ball and lags behind the hand;
       contact is out in front at the side with the chest square to the net; then up and across to finish by the other shoulder.
       Hips first, then shoulders, then the arm; the back foot comes round.
     - two-handed backhand: more trunk than arm, both hands on the handle, finishing over the hitting shoulder.
     - slice: from beside the head down under the ball and long through it, the shoulders staying turned, the other arm going back.
     - volley: racket head up in front, nothing taken back past the shoulders, a short punch met between the strides of a step.
     - serve and smash: the trophy position with the shoulders tilted, the racket dropping down behind the back, the legs driving,
       contact at full reach with the hitting shoulder high, the landing on the front foot with the back leg kicking up.
     A pose is [hand x, hand y, racket angle, shoulder turn, off-hand x, off-hand y, shoulder tilt, hip shift, light foot, its step,
     lean, how much of the racket's length shows, in front of the body or behind it, stance width]; x is toward the hitting side. */
  const CH = 16;
  function K(t, hx, hy, deg, tw, off, x) {
    x = x || {};
    const o = off === null ? [null, 0.1] : typeof off === 'number' ? [null, off] : off === undefined ? [undefined, 0] : off; // on the handle, at that point up the racket, hanging, or a place
    return [t, hx, hy, deg * DEG, tw, o[0], o[1], x.tilt || 0, x.hip || 0, x.lift || 0, x.step || 0, x.lean || 0, x.rl === undefined ? 1 : x.rl, x.dz || 0, x.st === undefined ? 1 : x.st, x.bend || 0, x.fd || 0]; // bend: folded forward at the waist; fd: side-on, the front foot ahead of the back one
  }
  const POSE = {
    fh: [K(0, 0.46, -0.40, -62, 0.62, [0.10, -0.10], { tilt: -0.08, hip: 0.07, lean: 0.02, rl: 0.5, st: 1.1 }),       // the drop: racket below the ball, trailing
      K(0.13, 0.50, -0.40, -30, 0.32, [-0.04, -0.14], { tilt: -0.07, hip: 0.06, rl: 0.56, st: 1.1 }),                  // the hand leads, the racket lags
      K(0.24, 0.44, -0.30, 8, 0, [-0.16, -0.18], { hip: 0.02, lift: 0.25, rl: 0.72, st: 1.1 }),                         // contact, out in front at the side
      K(0.36, 0.38, 0.06, 78, -0.38, [-0.20, -0.16], { tilt: 0.07, hip: -0.02, lift: 0.75, step: -0.06, rl: 0.85, dz: 1 }), // up and across
      K(0.56, -0.08, 0.20, 152, -0.78, [-0.16, 0.02], { tilt: 0.05, hip: -0.06, lift: 0.55, step: -0.12, rl: 0.62, dz: 1 }), // finished by the other shoulder
      K(1, -0.10, 0.08, 150, -0.5, [-0.14, -0.04], { hip: -0.03, rl: 0.7, dz: 1 })],
    bh: [K(0, -0.34, -0.42, 222, -0.78, null, { tilt: -0.06, hip: -0.07, rl: 0.5, st: 0.8 }),
      K(0.13, -0.40, -0.42, 202, -0.42, null, { tilt: -0.05, hip: -0.05, rl: 0.55, st: 0.85 }),
      K(0.24, -0.36, -0.30, 178, -0.05, null, { hip: -0.01, lift: -0.25, rl: 0.62 }),                                   // off the front hip, racket level
      K(0.37, -0.16, 0.06, 112, 0.42, null, { tilt: 0.05, hip: 0.03, lift: -0.7, step: 0.06, rl: 0.85, dz: 1 }),
      K(0.56, 0.20, 0.24, 38, 0.8, null, { tilt: 0.04, hip: 0.06, lift: -0.5, step: 0.12, rl: 0.62, dz: 1 }),           // over the hitting shoulder
      K(1, 0.20, 0.14, 35, 0.55, null, { hip: 0.03, rl: 0.7, dz: 1 })],
    slb: [K(0, -0.18, 0.20, 112, -0.85, 0.26, { hip: -0.05, rl: 0.8, st: 0.8 }),
      K(0.12, -0.32, 0.02, 148, -0.7, [0.02, -0.16], { hip: -0.03, rl: 0.8, st: 0.85 }),
      K(0.24, -0.42, -0.28, 186, -0.5, [0.14, -0.26], { lift: 0.3, step: -0.06, rl: 0.64 }),                            // arm straight, face a touch open, the other arm going back
      K(0.42, -0.40, -0.36, 200, -0.42, [0.22, -0.24], { hip: 0.02, lift: 0.2, step: -0.08, rl: 0.6 }),                 // long and low through the ball
      K(0.7, -0.20, -0.16, 150, -0.3, [0.24, -0.22], { hip: 0.03, rl: 0.55, dz: 1 }),
      K(1, -0.06, -0.04, 105, -0.2, [0.22, -0.24], { rl: 0.5, dz: 1 })],
    slf: [K(0, 0.32, 0.18, 70, 0.75, [-0.02, -0.06], { hip: 0.05, rl: 0.8 }),
      K(0.12, 0.42, 0.02, 30, 0.55, [-0.10, -0.14], { hip: 0.03, rl: 0.8 }),
      K(0.24, 0.44, -0.28, -6, 0.3, [-0.18, -0.20], { lift: -0.3, step: 0.06, rl: 0.68 }),
      K(0.42, 0.42, -0.36, -22, 0.15, [-0.22, -0.20], { lift: -0.2, step: 0.08, rl: 0.6 }),
      K(0.7, 0.24, -0.16, 32, -0.05, [-0.20, -0.20], { rl: 0.55, dz: 1 }),
      K(1, 0.12, -0.04, 75, -0.1, [-0.18, -0.20], { rl: 0.5, dz: 1 })],
    vf: [K(0, 0.32, -0.08, 76, 0.38, [-0.02, -0.10], { hip: 0.03, rl: 0.85, st: 1.05 }),                                // set beside the shoulder, head above the hand
      K(0.24, 0.40, -0.14, 60, 0.12, [-0.16, -0.16], { hip: 0.02, lift: -0.8, step: 0.14, rl: 0.8 }),                   // the punch, met with the step still in the air
      K(0.4, 0.40, -0.20, 52, 0.05, [-0.20, -0.18], { lift: -0.3, step: 0.2, rl: 0.75 }),                               // the foot lands; hardly any follow-through
      K(1, 0.12, -0.20, 112, 0, 0.24, { rl: 0.85, dz: 1 })],
    vb: [K(0, -0.20, -0.06, 112, -0.42, 0.24, { hip: -0.03, rl: 0.85, st: 1.05 }),
      K(0.24, -0.34, -0.14, 128, -0.2, [0.16, -0.22], { hip: -0.02, lift: 0.8, step: -0.14, rl: 0.8 }),
      K(0.4, -0.36, -0.20, 136, -0.12, [0.20, -0.24], { lift: 0.3, step: -0.2, rl: 0.75 }),
      K(1, 0.12, -0.20, 112, 0, 0.24, { rl: 0.85, dz: 1 })],
    // Between the legs, back to the net: bent double over the ball, the racket flicked down and through under the body.
    tw: [K(0, 0.2, -0.2, 60, 0, [-0.2, -0.25], { st: 1.3, bend: 0.6 }),
      K(0.14, 0.08, -0.55, -60, 0, [-0.24, -0.3], { st: 1.6, bend: 1.6, rl: 0.8 }),
      K(0.24, 0, -0.82, -92, 0, [-0.26, -0.32], { st: 1.7, bend: 2.2, rl: 0.6, dz: 1 }),
      K(0.4, -0.02, -0.7, -104, 0, [-0.26, -0.3], { st: 1.6, bend: 2, rl: 0.45, dz: 1 }),
      K(1, 0.2, -0.4, 40, 0, [-0.2, -0.25], { st: 1.1, bend: 0.3 })],
    // The serve: side-on and coiled with the knees bent and the tossing arm up; the legs drive, the racket drops behind the back; shoulder
    // goes over shoulder up to the ball; contact at full reach off the ground with the trunk tilted away; landing on the front foot inside
    // the line, the back leg kicked up and the trunk folded over it.
    oh: [K(0, 0.30, 0.12, 100, 0.95, [0.04, 0.66], { tilt: -0.32, hip: -0.05, lean: 0.04, rl: 0.9, st: 0.5, fd: 1 }),
      K(0.09, 0.16, 0.14, -86, 0.72, [0.02, 0.34], { tilt: -0.2, hip: -0.03, lean: 0.02, rl: 0.95, dz: -1, st: 0.5, fd: 0.9 }),
      K(0.17, 0.20, 0.50, 38, 0.34, [-0.10, 0.04], { tilt: 0.22, lean: -0.06, rl: 0.75, dz: -1, st: 0.5, fd: 0.6 }),
      K(0.24, 0.16, 0.70, 88, 0.04, [-0.12, -0.22], { tilt: 0.46, lean: -0.11, st: 0.5, fd: 0.3 }),
      K(0.36, 0.06, 0.32, 168, -0.34, [-0.12, -0.24], { tilt: 0.22, lean: -0.07, lift: 1.2, rl: 0.75, dz: 1, st: 0.7, bend: 0.3 }),
      K(0.56, -0.22, -0.28, 232, -0.6, [-0.14, -0.26], { hip: -0.06, lift: 2.4, step: 0.06, rl: 0.85, dz: 1, st: 0.8, bend: 0.75 }),
      K(1, -0.24, -0.38, 236, -0.4, [-0.16, -0.28], { hip: -0.03, lift: 0.3, rl: 0.9, dz: 1, bend: 0.25 })],
  };
  const PZ = (...a) => K(0, ...a).slice(1);
  // Prepared and waiting for the ball: the unit turn, by stroke.
  const READY = {
    fh: PZ(0.36, 0.02, 100, 0.8, [0.26, -0.02], { tilt: 0.04, hip: 0.05, rl: 0.9, st: 1.1 }),  // racket up, the other arm across
    bh: PZ(-0.30, -0.12, 118, -0.85, null, { tilt: -0.03, hip: -0.05, rl: 0.85, st: 0.8 }),
    slf: PZ(0.30, 0.18, 72, 0.75, [-0.02, -0.06], { hip: 0.04, rl: 0.85 }),
    slb: PZ(-0.14, 0.20, 108, -0.85, 0.26, { hip: -0.04, rl: 0.85, st: 0.8 }),                         // racket up beside the head, the other hand under its throat
  };
  const STAND = {
    wait: PZ(0.05, -0.33, 160, 0, 0.3, { rl: 0.72, dz: 1 }),         // between shots: both hands on the racket at the waist, its head out to the backhand side
    net: PZ(0.05, -0.22, 148, 0, 0.3, { rl: 0.78, dz: 1 }),          // and higher at the net
    recv: PZ(0.03, -0.2, 138, 0, 0.3, { rl: 0.8, dz: 1, st: 1.2, bend: 0.55 }), // waiting for a serve: low and wide, leaning in, the racket up in front in both hands
    toss: PZ(0.20, -0.42, 16, 0.7, [0.13, -0.37], { tilt: -0.04, rl: 0.6, st: 0.5, fd: 1 }), // about to serve: side-on to the net, racket and ball together in front
    trophy: POSE.oh[0].slice(1),
    cheer: PZ(0.30, -0.30, 82, 0.12, [-0.30, 0.30], {}),
    rue: PZ(0.20, -0.44, -72, 0, undefined, {}),
  };
  const num = v => typeof v === 'number';
  // Through the keys without stopping at them: the racket is at its fastest at contact, not at rest.
  function kf(keys, t) {
    const n = keys.length; let i = 0;
    while (i < n - 2 && t > keys[i + 1][0]) i++;
    const A = keys[i], B = keys[i + 1], h = B[0] - A[0], u = clamp((t - A[0]) / h, 0, 1), u2 = u * u, u3 = u2 * u, out = new Array(CH);
    const P = i > 0 ? keys[i - 1] : null, N = i < n - 2 ? keys[i + 2] : null;
    for (let k = 1; k <= CH; k++) {
      const a = A[k], b = B[k];
      if (k === 13 || !num(a) || !num(b) || ((k === 5 || k === 6) && (!num(A[5]) || !num(B[5])))) { out[k - 1] = k === 6 && A[5] === null && B[5] === null ? a + (b - a) * u : u < 0.5 || k === 5 || k === 6 ? a : b; continue; }
      const d = (b - a) / h, m0 = P && num(P[k]) ? (d + (a - P[k]) / (A[0] - P[0])) / 2 : d, m1 = N && num(N[k]) ? (d + (N[k] - b) / (N[0] - B[0])) / 2 : 0;
      out[k - 1] = (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * b + (u3 - u2) * h * m1;
    }
    return out;
  }
  function blend(A, B, u) {
    if (u <= 0) return A; if (u >= 1) return B;
    const out = new Array(CH), offs = num(A[4]) && num(B[4]);
    for (let k = 0; k < CH; k++) out[k] = k === 12 || ((k === 4 || k === 5) && !offs) || !num(A[k]) || !num(B[k]) ? (u < 0.5 ? A[k] : B[k]) : A[k] + (B[k] - A[k]) * u;
    if (!offs && A[4] === null && B[4] === null) out[5] = A[5] + (B[5] - A[5]) * u;
    return out;
  }
  const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];

  /* ---------- short-lived effects, in world space ---------- */
  class FX {
    constructor() { this.rings = []; this.parts = []; this.texts = []; this.shake = 0; this.t = 0; this.net = { t: 9, x: 0, a: 0 }; this.calm = false; }
    clear() { this.rings.length = this.parts.length = this.texts.length = 0; this.shake = 0; this.net.t = 9; }
    update(dt) {
      this.t += dt;
      for (const list of [this.rings, this.parts, this.texts]) {
        for (let i = list.length - 1; i >= 0; i--) { const o = list[i]; if ((o.age += dt) >= o.life) list.splice(i, 1); }
      }
      for (const p of this.parts) {
        p.vz -= 9.8 * p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.z < 0) { p.z = 0; p.vz *= -0.3; p.vx *= 0.5; p.vy *= 0.5; }
      }
      this.shake = Math.max(0, this.shake - dt * 24); this.net.t += dt;
    }
    ring(x, y, z, r0, r1, life, col, lw, flat) { this.rings.push({ x, y, z, r0, r1, life, col, lw, flat, age: 0 }); }
    burst(x, y, z, n, col, sp, up, size, life, g) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU, v = sp * (0.4 + Math.random() * 0.6);
        this.parts.push({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: up * (0.4 + Math.random() * 0.8), col, size: size * (0.6 + Math.random() * 0.8), life: life * (0.6 + Math.random() * 0.6), g, age: 0 });
      }
    }
    text(x, y, z, str, col, size, life) { this.texts.push({ x, y, z, str, col, size, life, age: 0 }); }
    bounce(x, y, v, surf, line) {
      const s = clamp(v / 9, 0.3, 1.2);
      this.ring(x, y, 0, 0.1, 0.3 + 0.5 * s, 0.32, surf === 'clay' ? '255,220,190' : surf === 'grass' ? '235,255,205' : '244,241,230', 2, true);
      if (line) this.burst(x, y, 0.02, 12, '255,255,255', 2.2, 1.8, 0.07, 0.5, 0.5); // chalk flies up off the line
      else if (surf === 'clay') this.burst(x, y, 0.02, 9, '238,168,126', 1.6, 1.4, 0.08, 0.55, 0.4);
      else if (surf === 'grass') this.burst(x, y, 0.02, 5, '196,224,146', 1.5, 1.6, 0.05, 0.4, 0.8);
    }
    spark(x, y, z, hot) {
      this.ring(x, y, z, 0.08, hot ? 0.85 : 0.5, 0.2, hot ? '255,196,96' : '255,255,255', 2.5, false);
      if (hot) this.burst(x, y, z, 10, '255,206,120', 4, 2, 0.06, 0.35, 0.6);
    }
    netHit(x, a) { this.net.t = 0; this.net.x = x; this.net.a = a; }
    kick(a) { if (!this.calm) this.shake = Math.max(this.shake, a); }
  }

  class Renderer {
    constructor(cv) {
      this.cv = cv; this.c = cv.getContext('2d', { alpha: false });
      this.bg = document.createElement('canvas'); this.b = this.bg.getContext('2d', { alpha: false });
      this.w = 1; this.h = 1; this.dpr = 1; this.rect = { x: 0, y: 0, w: 1, h: 1 };
      this.venue = 'hard'; this.f = 1; this.ox = 0; this.oy = 0; this.sp = 0; this.cp = 1; this.cy = 0; this.cz = 0; this.sq = 0.5;
      this.fx = new FX(); this.marks = []; this.trail = [];
      this.cam = 'game'; // game: steep enough to fill the screen; tv: low behind the baseline, as a match is televised
      this.view = null;  // { x, y, z }: zoom in z times on that point of the picture (a replay follows the ball this way)
    }
    setCam(k) { k = k === 'tv' ? 'tv' : 'game'; if (k !== this.cam) { this.cam = k; this.fit(); this.build(); } }
    setVenue(k) { if (VENUES[k] && k !== this.venue) { this.venue = k; this.marks.length = 0; this.build(); } }
    resize(w, h, dpr, rect) {
      this.w = w; this.h = h; this.dpr = dpr; this.rect = rect;
      for (const cv of [this.cv, this.bg]) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      this.fit(); this.build();
    }
    _cam(phi) { this.sp = Math.sin(phi); this.cp = Math.cos(phi); this.cy = CAM_Y - CAM_R * this.cp; this.cz = CAM_R * this.sp; }
    // World point to screen: [x, y, pixels per metre at that depth].
    P(x, y, z) {
      const dy = y - this.cy, dz = z - this.cz;
      let zc = dy * this.cp - dz * this.sp; if (zc < 1) zc = 1;
      const k = this.f / zc;
      return [this.ox + x * k, this.oy - (dy * this.sp + dz * this.cp) * k, k];
    }
    // Choose the camera pitch that shows the whole playing area as large as the given rectangle allows:
    // steep on a tall phone, flatter on a wide screen.
    fit() {
      const r = this.rect, B = AREA.back, key = [[-5.9, -B - 0.3, 0], [5.9, -B - 0.3, 0], [-5.9, B - 0.1, 0], [5.9, B - 0.1, 0], [0, B - 0.1, 2.4]];
      let best = null;
      this.f = 1; this.ox = 0; this.oy = 0;
      const at = deg => {
        this._cam(deg * DEG);
        let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
        for (const q of key) { const p = this.P(q[0], q[1], q[2]); u0 = Math.min(u0, p[0]); u1 = Math.max(u1, p[0]); v0 = Math.min(v0, p[1]); v1 = Math.max(v1, p[1]); }
        return { deg, s: Math.min(r.w / (u1 - u0), r.h / (v1 - v0)), v1 };
      };
      for (let deg = 30; deg <= 58; deg++) { const t = at(deg); if (!best || t.s > best.s * 1.0005) best = t; }
      // The television view sits ten degrees lower than that, down to the 20 degrees of a real broadcast: the players are larger on
      // a wide screen, and the far court is flatter.
      if (this.cam === 'tv') best = at(Math.max(20, best.deg - 10));
      this._cam(best.deg * DEG);
      this.f = best.s; this.ox = r.x + r.w / 2; this.oy = r.y + r.h - best.s * best.v1;
      const a = this.P(0, -0.5, 0), b = this.P(0, 0.5, 0), m = this.P(0, 0, 0);
      this.sq = (a[1] - b[1]) / m[2];
    }

    /* ---------- static layer ---------- */
    _poly(c, pts, fill) {
      c.beginPath();
      for (let i = 0; i < pts.length; i++) { const p = this.P(pts[i][0], pts[i][1], pts[i][2] || 0); if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }
      c.closePath(); c.fillStyle = fill; c.fill();
    }
    _oval(c, x, y, rx, ry, fill) { // an ellipse lying on the court
      c.beginPath();
      for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU, p = this.P(x + Math.cos(a) * rx, y + Math.sin(a) * ry, 0); if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }
      c.closePath(); c.fillStyle = fill; c.fill();
    }
    _stand(c, a0, a1, b0, b1, V, rnd) {
      const ROWS = 18;
      this._poly(c, [a0, a1, b1, b0], V.stand[0]);
      for (let r = ROWS - 1; r >= 0; r--) {
        if (r % 2) this._poly(c, [mix(a0, b0, r / ROWS), mix(a1, b1, r / ROWS), mix(a1, b1, (r + 1) / ROWS), mix(a0, b0, (r + 1) / ROWS)], V.stand[1]);
        const A = mix(a0, b0, (r + 0.35) / ROWS), B = mix(a1, b1, (r + 0.35) / ROWS);
        const n = Math.max(1, Math.floor(Math.hypot(B[0] - A[0], B[1] - A[1]) / 0.68)), farFirst = A[1] > B[1];
        c.globalAlpha = V.crowdA;
        for (let j = 0; j < n; j++) {
          const i = farFirst ? j : n - 1 - j, pick = rnd(), tone = rnd(), face = rnd();
          if (i % 11 === 5 || pick < 0.05) continue; // aisles and the odd empty seat
          const q = mix(A, B, (i + 0.5) / n), s = this.P(q[0], q[1], q[2]), k = s[2];
          if (s[0] < -20 || s[0] > this.w + 20 || s[1] < -20 || s[1] > this.h + 30) continue;
          const w = 0.46 * k, h = 0.5 * k;
          c.fillStyle = V.crowd[(tone * V.crowd.length) | 0]; c.fillRect(s[0] - w / 2, s[1] - h, w, h);
          if (k > 5) { c.beginPath(); c.arc(s[0], s[1] - h - 0.12 * k, 0.13 * k, 0, TAU); c.fillStyle = SKIN[(face * SKIN.length) | 0]; c.fill(); }
        }
        c.globalAlpha = 1;
      }
    }
    _line(c, x0, y0, x1, y1, w, col) { // a painted line with real width
      const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * w / 2, ny = (dx / l) * w / 2;
      this._poly(c, [[x0 + nx, y0 + ny, 0], [x1 + nx, y1 + ny, 0], [x1 - nx, y1 - ny, 0], [x0 - nx, y0 - ny, 0]], col);
    }
    _letter(c, text, x, y, size, col) { // lettering painted on the ground
      const p = this.P(x, y, 0), px = this.P(x + 1, y, 0), py = this.P(x, y - 1, 0);
      c.save();
      c.transform((px[0] - p[0]) / 100, 0, 0, (py[1] - p[1]) / 100, p[0], p[1]);
      c.font = 'italic 800 ' + size * 100 + 'px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = col; c.fillText(text, 0, 0);
      c.restore();
    }
    build() {
      const c = this.b, W = this.w, H = this.h, V = VENUES[this.venue], d = this.dpr, rnd = mulberry(20261225);
      const HW = COURT.halfW, HL = COURT.halfL, SV = COURT.service, WX = AREA.wallX, WY = AREA.wallY, WH = AREA.wallH;
      c.setTransform(d, 0, 0, d, 0, 0);
      let g = c.createLinearGradient(0, 0, 0, H * 0.45);
      g.addColorStop(0, V.sky[0]); g.addColorStop(1, V.sky[1]);
      c.fillStyle = g; c.fillRect(0, 0, W, H);

      // the bowl: three banks of seats rising away from the court
      const s0 = WX + 0.6, s1 = WX + 24.6, y0 = WY + 0.6, y1 = WY + 24.6, top = WH + 12.4, near = -22;
      this._stand(c, [-s0, y0, WH], [s0, y0, WH], [-s1, y1, top], [s1, y1, top], V, rnd);
      this._stand(c, [-s0, near, WH], [-s0, y0, WH], [-s1, near, top], [-s1, y1, top], V, rnd);
      this._stand(c, [s0, y0, WH], [s0, near, WH], [s1, y1, top], [s1, near, top], V, rnd);
      this._poly(c, [[-s1, y1, top], [s1, y1, top], [s1, y1, top + 1.6], [-s1, y1, top + 1.6]], V.wall);
      if (V.night) { // floodlight banks along the roof line
        for (let i = 0; i < 6; i++) {
          const x = -25 + i * 10, p = this.P(x, y1, top + 2.6), r = Math.max(30, p[2] * 9);
          this._poly(c, [[x - 2.4, y1, top + 2], [x + 2.4, y1, top + 2], [x + 2.4, y1, top + 3.2], [x - 2.4, y1, top + 3.2]], '#fff6d8');
          g = c.createRadialGradient(p[0], p[1], 0, p[0], p[1], r);
          g.addColorStop(0, 'rgba(255,246,216,0.5)'); g.addColorStop(1, 'rgba(255,246,216,0)');
          c.fillStyle = g; c.fillRect(p[0] - r, p[1] - r, r * 2, r * 2);
        }
      }

      // boards around the court
      const words = ['ACE', 'DEUCE', 'LOVE ALL', 'GRAND RALLY', 'ADVANTAGE', 'MATCH POINT', 'RALLY'], bw = (WX * 2) / 7;
      for (let i = 0; i < 7; i++) {
        const x0 = -WX + i * bw, x1 = x0 + bw, mid = i === 3;
        this._poly(c, [[x0, WY, 0], [x1, WY, 0], [x1, WY, WH], [x0, WY, WH]], mid ? CHALK : i % 2 ? V.wall : V.cap);
        const p = this.P((x0 + x1) / 2, WY, WH * 0.5), px = Math.max(6, WH * 0.52 * p[2]);
        c.font = 'italic 800 ' + px + 'px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = mid ? '#0a1826' : 'rgba(244,241,230,0.85)';
        c.fillText(words[i], p[0], p[1] + px * 0.06, bw * p[2] * 0.84);
      }
      this._poly(c, [[-WX, WY, WH], [WX, WY, WH], [s0, y0, WH], [-s0, y0, WH]], V.cap);
      for (const sgn of [-1, 1]) {
        this._poly(c, [[sgn * WX, near, 0], [sgn * WX, WY, 0], [sgn * WX, WY, WH], [sgn * WX, near, WH]], V.wall);
        this._poly(c, [[sgn * WX, near, WH], [sgn * WX, WY, WH], [sgn * s0, y0, WH], [sgn * s0, near, WH]], V.cap);
        c.strokeStyle = 'rgba(244,241,230,0.16)'; c.lineWidth = 1; c.beginPath();
        for (let y = -20; y < WY; y += 3.4) { const a = this.P(sgn * WX, y, 0), e = this.P(sgn * WX, y, WH); c.moveTo(a[0], a[1]); c.lineTo(e[0], e[1]); }
        c.stroke();
      }

      // ground
      this._poly(c, [[-WX, near], [WX, near], [WX, WY], [-WX, WY]], V.apron[0]);
      if (this.venue === 'grass') { // mowing stripes run the length of the lawn
        const sw = (WX * 2) / 16;
        for (let i = 0; i < 16; i += 2) this._poly(c, [[-WX + i * sw, near], [-WX + (i + 1) * sw, near], [-WX + (i + 1) * sw, WY], [-WX + i * sw, WY]], V.apron[1]);
        const cw = (HW * 2) / 8;
        for (let i = 0; i < 8; i++) this._poly(c, [[-HW + i * cw, -HL], [-HW + (i + 1) * cw, -HL], [-HW + (i + 1) * cw, HL], [-HW + i * cw, HL]], V.court[i % 2]);
        for (const sgn of [-1, 1]) { // the baselines wear through by the second week
          this._oval(c, 0, sgn * (HL + 0.2), 2.7, 0.95, 'rgba(158,132,70,0.4)');
          this._oval(c, sgn * 0.3, sgn * (HL + 0.1), 1.3, 0.5, 'rgba(170,140,80,0.35)');
          this._oval(c, 0, sgn * SV, 1.2, 0.55, 'rgba(158,132,70,0.16)');
        }
      } else {
        this._poly(c, [[-HW, -HL], [HW, -HL], [HW, HL], [-HW, HL]], V.court[0]);
        if (this.venue === 'clay') { // brushed, uneven clay
          for (let i = 0; i < 70; i++) this._oval(c, (rnd() * 2 - 1) * WX, near + rnd() * (WY - near), 0.8 + rnd() * 2.2, 0.3 + rnd() * 0.9, rnd() < 0.5 ? 'rgba(255,225,190,0.035)' : 'rgba(90,30,10,0.04)');
        }
      }
      // the far end sits a little deeper in shade, the near end under the lights
      const gy0 = this.P(0, WY, 0)[1], gy1 = this.P(0, -HL, 0)[1];
      g = c.createLinearGradient(0, gy0, 0, gy1);
      g.addColorStop(0, 'rgba(0,0,0,' + (V.night ? 0.22 : 0.1) + ')'); g.addColorStop(0.55, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(255,255,255,' + (V.night ? 0.05 : 0.03) + ')');
      this._poly(c, [[-WX, near], [WX, near], [WX, WY], [-WX, WY]], g);
      this._letter(c, 'GRAND RALLY', 0, HL + 2.6, 1.15, V.letter);
      this._letter(c, 'GRAND RALLY', 0, -HL - 2.3, 1.15, V.letter);

      // lines
      const L = V.line;
      this._line(c, -HW, -HL, -HW, HL, 0.07, L); this._line(c, HW, -HL, HW, HL, 0.07, L);
      this._line(c, -HW - 0.035, -HL + 0.05, HW + 0.035, -HL + 0.05, 0.1, L); this._line(c, -HW - 0.035, HL - 0.05, HW + 0.035, HL - 0.05, 0.1, L);
      this._line(c, -HW, -SV, HW, -SV, 0.06, L); this._line(c, -HW, SV, HW, SV, 0.06, L);
      this._line(c, 0, -SV, 0, SV, 0.06, L);
      this._line(c, 0, -HL, 0, -HL + 0.3, 0.06, L); this._line(c, 0, HL, 0, HL - 0.3, 0.06, L);
      this._poly(c, [[-COURT.postX, 0], [COURT.postX, 0], [COURT.postX, 0.5], [-COURT.postX, 0.5]], 'rgba(0,0,0,0.13)');
      this._chair(c);

      // depth haze and a vignette pull the eye to the court
      const mid = this.P(0, 0, 0), R = Math.max(W, H);
      g = c.createRadialGradient(mid[0], mid[1], R * 0.28, mid[0], mid[1], R * 0.9);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,' + V.vig + ')');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      for (const m of this.marks) this._stamp(m[0], m[1]);
    }
    _chair(c) { // the umpire, high above the net post
      const x = -COURT.postX - 1.7, P = (dx, z) => this.P(x + dx, 0, z), k = P(0, 0)[2];
      const seg = (a, b, w, col) => { c.strokeStyle = col; c.lineWidth = Math.max(1, w * k); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); };
      c.lineCap = 'round';
      this._oval(c, x + 0.2, 0.1, 0.8, 0.45, 'rgba(0,0,0,0.2)');
      seg(P(-0.5, 0), P(-0.32, 1.85), 0.07, '#c9d1d8'); seg(P(0.5, 0), P(0.32, 1.85), 0.07, '#c9d1d8');
      seg(P(-0.44, 0.65), P(0.44, 0.65), 0.05, '#c9d1d8'); seg(P(-0.38, 1.25), P(0.38, 1.25), 0.05, '#c9d1d8');
      seg(P(-0.36, 1.9), P(0.36, 1.9), 0.14, '#1b2a39');
      seg(P(0, 2.05), P(0, 2.5), 0.42, '#22364a');
      const h = P(0, 2.78); c.beginPath(); c.arc(h[0], h[1], 0.13 * k, 0, TAU); c.fillStyle = SKIN[0]; c.fill();
      c.beginPath(); c.arc(h[0], h[1] - 0.03 * k, 0.135 * k, Math.PI, TAU); c.fillStyle = CHALK; c.fill();
    }
    _stamp(x, y) { // a ball mark left in the clay
      const c = this.b; c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this._oval(c, x, y, 0.13, 0.17, 'rgba(110,40,16,0.3)');
    }
    addMark(x, y) { this.marks.push([x, y]); if (this.marks.length > 90) this.marks.shift(); this._stamp(x, y); }

    /* ---------- live layer ---------- */
    // Where the incoming ball will be, and how high, as it reaches the depth this player is standing at: worked out by flying a copy
    // of the ball on ahead. n is how many times it will have bounced by then (0: it can be volleyed or smashed).
    _arrive(m, p) {
      const b = m.ball, s = this._sim || (this._sim = TG.mkBall()), ev = this._simEv || (this._simEv = []), f = -p.side, yc = p.y + 0.42 * f;
      if (typeof b.wx !== 'number' || (b.y - yc) * f <= 0) return null;
      for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'wx', 'wy', 'wz', 'acc', 'bounces', 'rolling', 'gone', 'netCord', 'netHit']) s[k] = b[k];
      s.mode = 'play';
      for (let t = 0; t < 2.6; t += 1 / 120) {
        ev.length = 0; TG.stepBall(s, 1 / 120, m.surf, ev);
        if (s.gone || s.rolling || s.bounces >= 2) return null;
        if ((s.y - yc) * f <= 0) return { x: s.x, y: yc, z: s.z, t, n: s.bounces };
      }
      return null;
    }
    _ground(c, x, y, r) { const p = this.P(x, y, 0); c.beginPath(); c.ellipse(p[0], p[1], r * p[2], Math.max(0.5, r * p[2] * this.sq), 0, 0, TAU); return p; }
    _shadow(c, x, y, r, a, night) {
      if (night) { // floodlight masts on both sides throw a faint shadow each way
        c.fillStyle = 'rgba(0,0,0,' + a * 0.45 + ')';
        for (const sg of [-1, 1]) { this._ground(c, x + sg * r * 0.8, y + r * 0.2, r * 0.9); c.fill(); }
        c.fillStyle = 'rgba(0,0,0,' + a + ')'; this._ground(c, x, y, r * 0.75); c.fill();
      } else { c.fillStyle = 'rgba(0,0,0,' + a + ')'; this._ground(c, x + r * 0.7, y + r * 0.35, r * 1.15); c.fill(); }
    }
    _net(c) {
      const px = COURT.postX, N = 20, n = this.fx.net, top = [];
      const wob = x => (n.t < 0.7 ? n.a * 0.07 * Math.exp(-7 * n.t) * Math.sin(n.t * 46) * Math.exp(-((x - n.x) * (x - n.x)) / 3) : 0);
      for (let i = 0; i <= N; i++) { const x = -px + (2 * px * i) / N; top.push(this.P(x, 0, netH(x) + wob(x))); }
      const b0 = this.P(-px, 0, 0), b1 = this.P(px, 0, 0), k = top[N / 2][2];
      c.beginPath(); c.moveTo(b0[0], b0[1]); for (const t of top) c.lineTo(t[0], t[1]); c.lineTo(b1[0], b1[1]); c.closePath();
      c.fillStyle = 'rgba(8,12,18,0.3)'; c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.14)'; c.lineWidth = 1; c.beginPath();
      for (let i = 1; i < 40; i++) { const x = -px + (2 * px * i) / 40, a = this.P(x, 0, 0), t = this.P(x, 0, netH(x)); c.moveTo(a[0], a[1]); c.lineTo(t[0], t[1]); }
      for (let j = 1; j <= 4; j++) { const z = j * 0.19, a = this.P(-px, 0, z * 1.1), m = this.P(0, 0, z * 0.95), e = this.P(px, 0, z * 1.1); c.moveTo(a[0], a[1]); c.lineTo(m[0], m[1]); c.lineTo(e[0], e[1]); }
      c.stroke();
      c.lineCap = 'butt'; c.strokeStyle = '#3a4650'; c.lineWidth = Math.max(2, 0.09 * k);
      for (const sg of [-1, 1]) { const a = this.P(sg * px, 0, 0), t = this.P(sg * px, 0, COURT.netPost + 0.04); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(t[0], t[1]); c.stroke(); }
      c.strokeStyle = CHALK; c.lineWidth = Math.max(2, 0.085 * k); c.lineJoin = 'round';
      c.beginPath(); c.moveTo(top[0][0], top[0][1]); for (const t of top) c.lineTo(t[0], t[1]); c.stroke();
      const s0 = this.P(0, 0, 0), s1 = top[N / 2];
      c.lineWidth = Math.max(1.5, 0.05 * k); c.beginPath(); c.moveTo(s0[0], s0[1]); c.lineTo(s1[0], s1[1]); c.stroke();
    }
    _human(c, p, look, time) {
      const q = this.P(p.x, p.y, 0), K = q[2], sx = q[0], sy = q[1], T = this.turned || (this.turned = [false, false]); // drawn at true size
      // Turned and sprinting after a lob with a button already pressed: they are still running, not yet set for a stroke.
      const an = p.turn && p.anim.kind === 'ready' ? Object.assign({}, p.anim, { kind: 'idle' }) : p.anim;
      // Turned round: sprinting away from the net after a ball that has gone over, and for the shot between the legs, the player
      // is seen from the other side (the near player's face, the far player's back).
      if (an.kind === 'swing') T[p.id] = an.sub === 'tw';
      else T[p.id] = !!p.turn && an.kind !== 'ready';
      const hs = T[p.id] ? -p.hand : p.hand, back = (p.side === -1) !== T[p.id];
      const X = v => sx + v * K, Y = v => sy - v * K;
      const sp = Math.hypot(p.vx, p.vy), mv = Math.min(1, sp / 5), moving = sp > 0.25;
      const dx = moving ? p.vx / sp : 0, dy = moving ? p.vy / sp : 0, ph = p.run;
      // The split step: a small hop as the opponent strikes, landing with the feet wide and the knees bent, ready to push off either way
      const hop = p.split > 0.16 ? Math.sin((0.34 - p.split) / 0.18 * Math.PI) * 0.13 : 0, landed = p.split > 0 && p.split <= 0.16 ? p.split / 0.16 : 0;
      if (landed && p.id === 0) { // under the player's own feet a ring says the split step was made: the first push is quicker for a moment
        c.save(); c.globalAlpha = 0.55 * landed; c.strokeStyle = '#fff'; c.lineWidth = 2; this._ground(c, p.x, p.y, 0.42 + 0.3 * (1 - landed)); c.stroke(); c.restore();
      }
      // Waiting to return a serve: low and wide on the balls of the feet, rocking from foot to foot, then still as the ball goes up
      const recv = this.recv === p.id && an.kind === 'idle', sway = recv && !moving ? Math.sin(time * 3.8 + p.id * 2) * (this.tossing ? 0.25 : 1) : 0;
      const bob = moving ? Math.abs(Math.sin(ph)) * 0.04 * mv : recv ? Math.abs(sway) * 0.02 : Math.sin(time * 5.2 + p.id * 1.7) * 0.012;
      // The legs: they bend as the racket goes back (more, the harder the shot is going to be), drive up through the ball,
      // and on a big forehand or a serve the feet leave the ground. Eased, so the body sinks and springs instead of snapping.
      const pw = an.pw || 0, atNet = Math.abs(p.y) < 6.5, live = this.live && an.kind === 'idle';
      // A jump for a ball above standing reach (2.55 m and up, to 3.5 m): the knees load, the feet leave the ground about 0.3 s
      // before the ball is met and come down as long after it.
      const oh = an.kind === 'swing' && an.sub === 'oh', jz = an.cz != null && an.cz <= 3.55 && (oh || an.kind === 'ready') ? clamp((an.cz - 2.55) / 0.95, 0, 1) : 0; // only for a ball that can be reached
      const tau = oh ? an.t * an.dur - 0.12 : an.kind === 'ready' ? -(an.eta === undefined ? 1 : an.eta) : 9, air = jz * 0.55 * Math.max(0, 1 - (tau / 0.3) * (tau / 0.3));
      const want = landed ? 0.2 : an.kind === 'ready' ? (atNet ? 0.1 : 0.1 + 0.15 * (p.charge || 0)) + (jz && tau > -0.6 && !air ? 0.16 * jz : 0) : an.kind === 'trophy' ? 0.06 + 0.2 * (an.load || 0)
        : an.kind === 'swing' ? (0.1 + 0.15 * pw + (an.cz != null && an.sub !== 'oh' ? clamp((0.8 - an.cz) * 0.45, 0, 0.2) : 0)) * Math.max(0, 1 - an.t / (an.cz != null && an.cz < 0.8 ? 0.5 : 0.26)) : moving ? 0.03 : live ? 0.09 : recv ? (this.tossing ? 0.21 : 0.16) : 0.05; // down to a low ball
      const legs = this.legs || (this.legs = [{ v: 0.05, t: time }, { v: 0.05, t: time }]), lg = legs[p.id] || legs[0];
      lg.v += (want - lg.v) * clamp((time - lg.t) * (want < lg.v ? 30 : 13), 0, 1); lg.t = time;
      const crouch = lg.v;
      const drive = (an.kind === 'swing' ? (oh ? 0.2 * (1 - jz) : 0.11 * pw * pw) * Math.sin(Math.PI * clamp((an.t - (oh ? 0.1 : 0.14)) / (oh ? 0.34 : 0.36), 0, 1)) : 0) + air; // on a serve the feet are off the ground at contact

      // the stride as the arms see it: the racket arm goes forward as the foot on the other side does
      const sA = -hs * Math.sin(ph), along = dx * hs, pump = moving ? ease((sp - 1.6) / 1.6) : 0;
      let pose;
      if (an.kind === 'swing') pose = kf(POSE[an.sub] || POSE.fh, an.t);
      else if (an.kind === 'ready') { // turned and waiting; the racket starts down as the ball arrives, into the first frame of the swing
        const key = an.rt === 'slice' ? (an.side > 0 ? 'slf' : 'slb') : atNet ? (an.side > 0 ? 'vf' : 'vb') : an.side > 0 ? 'fh' : 'bh', first = POSE[key][0].slice(1);
        pose = blend(READY[key] && !atNet ? READY[key] : first, first, ease(1 - ((an.eta === undefined ? 1 : an.eta) - 0.12) / 0.2));
      } else if (an.kind === 'trophy') pose = blend(STAND.toss, STAND.trophy, ease((an.load || 0) * 1.7));
      else if (an.kind === 'cheer') { pose = STAND.cheer.slice(); pose[5] += Math.sin(time * 16) * 0.05; }
      else if (an.kind === 'rue') pose = STAND.rue;
      else {
        // On the run the arms are split and swing like a runner's, each with the opposite leg, the racket carried upright in the one
        // hand and tipped the way they are going. Over a step or two both hands stay on it, as when waiting; between points it hangs
        // by the side and swings a little with the walk.
        const runP = PZ(0.26 + along * sA * 0.14, -0.42 + sA * 0.1, 64 - Math.max(0, along) * 24 - Math.max(0, -along) * 10 + sA * 12, along * 0.22 + sA * 0.08, undefined, { rl: 0.6 + 0.2 * Math.abs(dx), dz: 1 }); // the head of the racket stays below the shoulder and clear of the face
        const hang = PZ(0.25 + (moving ? along * sA * 0.05 : 0), -0.6 + (moving ? Math.abs(sA) * 0.02 : 0), -64 + (moving ? sA * 9 : 0), 0, undefined, { rl: 0.8 });
        const carry = blend(hang, runP, pump);
        pose = live ? blend(atNet ? STAND.net : STAND.wait, runP, pump) : recv ? blend(STAND.recv, carry, mv / 0.6) : carry;
      }
      const busy = an.kind === 'swing' || an.kind === 'ready';
      // A ball almost out of reach: a long last step towards it with the body thrown that way and low, and it takes a moment afterwards
      // to get the feet back under the body.
      let rch = 0, rd = 0;
      if (an.kind === 'swing' && an.sub !== 'oh' && num(an.cx)) {
        const g = an.side > 0 ? 0.78 : 0.62, far = clamp((Math.abs(an.cx) - g - 0.18) / (an.side > 0 ? 0.54 : 0.5), 0, 1);
        if (far > 0) { rd = an.cx > 0 ? 1 : -1; rch = far * (an.t < 0.22 ? ease(an.t / 0.22) : 1 - 0.9 * ease(clamp((an.t - 0.48) / 0.52, 0, 1))); }
      }
      // The trunk turns, and it has to be seen to: the hips first, the shoulders after them and further. From behind or in front a turned
      // body is narrower, shows its side, carries its spine (or the front of its shirt) off-centre, and has one shoulder nearer to us.
      const tw = pose[3], twH = (an.kind === 'swing' ? kf(POSE[an.sub] || POSE.fh, Math.min(1, an.t + 0.07))[3] : tw) * 0.66;
      const vs = (back ? -1 : 1) * hs, thS = vs * tw * 1.5, thH = vs * twH * 1.5; // a full turn is 86 degrees
      const cS = Math.abs(Math.cos(thS)), sS = Math.sin(thS), cH = Math.abs(Math.cos(thH)), sH = Math.sin(thH);
      const half = Math.hypot(0.21 * cS, 0.115 * sS), halfH = Math.hypot(0.14 * cH, 0.105 * sH), jS = 0.21 * cS; // the outline at the shoulders and at the waist; where the shoulder joints sit
      const tlt = pose[6] - rd * hs * rch * 0.3, tl = Math.sin(tlt) * Math.max(jS, 0.1), tlE = Math.sin(tlt) * half * hs; // reaching, the shoulder on the ball's side dips
      const lean0 = dx * mv * 0.12 + (busy ? hs * (an.side || 1) * 0.03 : 0), droop = an.kind === 'rue' ? 0.07 : 0;
      const hipY = 0.9 - crouch + bob + hop + drive - rch * 0.12, hipX = lean0 * 0.3 + (moving ? 0 : hs * pose[7]) + rd * rch * 0.2 + sway * 0.05;
      const shX = lean0 + hs * tw * 0.04 + hs * pose[10] + rd * rch * 0.44 + sway * 0.035, shY = hipY + 0.55 - droop * 0.3 - Math.abs(pose[10]) * 0.08 - pose[14] * 0.13 - rch * 0.07;
      const sRx = shX + hs * jS, sRy = shY - 0.04 + tl, sLx = shX - hs * jS, sLy = shY - 0.04 - tl;   // the hitting shoulder and the other one
      const hdX = shX + (shX - hipX) * 0.22 + hs * tw * 0.02, hdY = shY + 0.2 - droop - pose[14] * 0.05;
      const ang = hs > 0 ? pose[2] : Math.PI - pose[2], rl = clamp(pose[11], 0.3, 1.05);
      let hx = shX + hs * pose[0], hy = shY + pose[1];
      if (an.kind === 'swing' && an.cz != null) { // the ball is never quite where the textbook stroke meets it: the hand goes to where it really is
        const kc = kf(POSE[an.sub] || POSE.fh, 0.24), a0 = hs > 0 ? kc[2] : Math.PI - kc[2], r0 = clamp(kc[11], 0.3, 1.05);
        const w = an.t < 0.24 ? 0.45 + 0.55 * an.t / 0.24 : Math.max(0, 1 - (an.t - 0.24) / 0.3);
        hx += clamp(an.cx - (shX + hs * kc[0] + Math.cos(a0) * 0.52 * r0), -0.4, 0.45) * w;
        hy += clamp(an.cz - (shY + kc[1] + Math.sin(a0) * 0.52 * r0), -0.6, 0.6) * w;
      }
      c.lineCap = 'round'; c.lineJoin = 'round';
      const seg = (x0, y0, x1, y1, w, col) => { c.strokeStyle = col; c.lineWidth = Math.max(1, w * K); c.beginPath(); c.moveTo(X(x0), Y(y0)); c.lineTo(X(x1), Y(y1)); c.stroke(); };
      const arm = (ax, ay, bx, by, out) => { // shoulder to hand through an elbow that bends as the hand comes in close
        const U = 0.3, F = 0.28, ex0 = bx - ax, ey0 = by - ay, d = Math.hypot(ex0, ey0) || 1e-6;
        let ex, ey;
        if (d >= U + F - 0.02) { ex = ax + ex0 * U / (U + F); ey = ay + ey0 * U / (U + F); }
        else {
          const a0 = (U * U - F * F + d * d) / (2 * d), h = Math.sqrt(Math.max(0, U * U - a0 * a0)) * 0.72, nx = -ey0 / d, ny = ex0 / d;
          const sg = nx * out * 0.7 - ny >= 0 ? 1 : -1; // the elbow points down and away from the body
          ex = ax + ex0 / d * a0 + nx * h * sg; ey = ay + ey0 / d * a0 + ny * h * sg;
        }
        seg(ax, ay, ex, ey, 0.085, look.skin); seg(ex, ey, bx, by, 0.075, look.skin);
        seg(ax, ay, ax + (ex - ax) * 0.5, ay + (ey - ay) * 0.5, 0.12, look.shirt);
      };
      const racket = (px, py, a, len, ghost) => { // 68.5 cm from butt to tip, like a real one; shorter to the eye when it points along the court
        const ux = Math.cos(a), uy = -Math.sin(a), bx = X(px), by = Y(py);
        if (!ghost) { c.strokeStyle = '#20262c'; c.lineWidth = Math.max(1.5, 0.045 * K); c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + ux * 0.36 * len * K, by + uy * 0.36 * len * K); c.stroke(); }
        c.save(); c.translate(bx + ux * 0.52 * len * K, by + uy * 0.52 * len * K); c.rotate(Math.atan2(uy, ux));
        c.beginPath(); c.ellipse(0, 0, 0.165 * Math.max(0.5, len) * K, 0.125 * K, 0, 0, TAU);
        c.fillStyle = ghost ? 'rgba(255,255,255,' + ghost + ')' : 'rgba(255,255,255,0.24)'; c.fill();
        if (!ghost) { c.lineWidth = Math.max(1.5, 0.035 * K); c.strokeStyle = look.racket; c.stroke(); }
        c.restore();
      };
      const hitArm = () => {
        arm(sRx, sRy, hx, hy, hs);
        if (an.kind === 'swing' && an.t < 0.8) for (let g = 2; g >= 1; g--) { // a smear of earlier racket positions sells the speed
          const e = kf(POSE[an.sub] || POSE.fh, Math.max(0, an.t - g * 0.05));
          racket(shX + hs * e[0] + (hx - shX - hs * pose[0]), shY + e[1] + (hy - shY - pose[1]), hs > 0 ? e[2] : Math.PI - e[2], clamp(e[11], 0.3, 1.05), 0.07 * (3 - g));
        }
        racket(hx, hy, ang, rl, 0);
      };
      // the other arm: on the racket (the handle for a two-handed stroke, the throat while waiting), where the stroke puts it, or swinging as the player runs
      const offArm = () => {
        if (pose[4] === null) arm(sLx, sLy, hx + Math.cos(ang) * pose[5] * rl, hy + Math.sin(ang) * pose[5] * rl, -hs);
        else if (pose[4] === undefined) arm(sLx, sLy, sLx - hs * 0.1 + dx * -sA * (0.05 + 0.11 * pump), shY - 0.44 + (0.1 - sA * 0.11) * pump + (moving ? Math.abs(sA) * 0.02 * (1 - pump) : 0), -hs); // free: it swings against the racket arm
        else arm(sLx, sLy, shX + hs * pose[4], shY + pose[5], -hs);
      };
      // What is on the far side of the body from the camera is drawn first. The near player is seen from behind, the far one from the front.
      const dz = pose[12], zHit = dz * 0.6 - tw * 0.5, zOff = (pose[4] === null ? dz * 0.6 : pose[4] === undefined ? 0 : 0.4) + tw * 0.5; // how far to the net side of the trunk each arm is
      const hitFirst = back ? zHit > 0.15 : zHit < -0.15, offFirst = pose[4] === undefined && Math.abs(tw) < 0.3 ? true : back ? zOff > 0.15 : zOff < -0.15;
      if (offFirst) offArm();
      if (hitFirst) hitArm();

      const stW = (0.2 + crouch * 0.62 + (p.split > 0 ? 0.1 : 0)) * pose[13];
      const sl = an.kind === 'swing' ? 0 : ease(p.slide || 0); // on clay a hard stop is a slide: the front foot out ahead, flat, the other dragged behind
      for (let i = -1; i <= 1; i += 2) {
        const a = ph + (i > 0 ? 0 : Math.PI), sw = Math.sin(a) * (1 - sl) + (i * dx > 0 ? 1.5 : -0.7) * sl, lift = Math.max(0, Math.cos(a)) * (1 - sl);
        const lt = !moving && (i * hs > 0 ? pose[8] > 0 : pose[8] < 0) ? Math.abs(pose[8]) : 0; // the foot with no weight on it: it lifts, and steps
        const hX = hipX + i * 0.09 * (0.45 + 0.55 * cH);
        const out = i === rd ? rch : 0; // the foot on the ball's side goes out under the reach; the other is dragged after it
        const fx = moving && !rch ? hipX + i * 0.1 + dx * sw * 0.34 * mv : i * stW + hs * pose[9] * Math.min(1, lt * 1.6) + rd * rch * (out ? 0.5 : 0.12);
        const fy = (moving && !rch ? lift * 0.2 * mv + Math.max(0, sw) * 0.1 * mv * Math.abs(dy) : lt * 0.11 + (back ? -1 : 1) * i * hs * pose[15] * 0.11 + (rch && !out ? rch * 0.05 : 0)) + hop + drive + air * (i * hs > 0 ? 0.1 : 0.42); // in the air the back leg kicks up
        const kx = (hX + fx) / 2 + dx * 0.1 * mv * (0.4 + lift) + i * (0.04 + crouch * 0.4), ky = (hipY + fy) / 2 + 0.03 + lift * 0.06 * mv + lt * 0.03; // bent knees splay out
        seg(hX, hipY, kx, ky, 0.14, look.skin); seg(kx, ky, fx, fy + 0.07, 0.1, look.skin);
        seg(hX, hipY, hX + (kx - hX) * 0.55, hipY + (ky - hipY) * 0.55, 0.18, look.shorts);
        const toe = (back ? -1 : 1) * sH; // a turned body stands on feet that point the way it faces
        c.fillStyle = look.shoe; c.beginPath(); c.ellipse(X(fx + dx * 0.04 + (moving ? 0 : toe * 0.05)), Y(fy + 0.045), (0.1 + (moving ? 0 : 0.05 * Math.abs(sH))) * K, 0.055 * K, 0, 0, TAU); c.fill();
      }
      seg(hipX - halfH + 0.03, hipY + 0.03, hipX + halfH - 0.03, hipY + 0.03, 0.17, look.shorts);

      c.beginPath(); c.moveTo(X(hipX - halfH), Y(hipY + 0.08)); c.lineTo(X(hipX + halfH), Y(hipY + 0.08)); c.lineTo(X(shX + half), Y(shY + tlE)); c.lineTo(X(shX - half), Y(shY - tlE)); c.closePath();
      c.fillStyle = look.shirt; c.strokeStyle = look.shirt; c.lineWidth = 0.07 * K; c.fill(); c.stroke();
      if (Math.abs(sS) > 0.1) { // the side of the body that the turn has brought round to us
        const g = -Math.sign(sS), k = 0.21 * cS / half;
        c.beginPath(); c.moveTo(X(hipX + g * (halfH + 0.03)), Y(hipY + 0.06)); c.lineTo(X(hipX + g * 0.14 * cH), Y(hipY + 0.06)); c.lineTo(X(shX + g * 0.21 * cS), Y(shY + g * tlE * k + 0.02)); c.lineTo(X(shX + g * (half + 0.03)), Y(shY + g * tlE + 0.02)); c.closePath();
        c.fillStyle = 'rgba(0,0,0,0.17)'; c.fill();
      } else { c.beginPath(); c.moveTo(X(hipX + halfH * 0.45), Y(hipY + 0.08)); c.lineTo(X(hipX + halfH + 0.02), Y(hipY + 0.08)); c.lineTo(X(shX + half + 0.02), Y(shY + tlE)); c.lineTo(X(shX + half * 0.5), Y(shY + tlE * 0.5)); c.closePath(); c.fillStyle = 'rgba(0,0,0,0.08)'; c.fill(); }
      c.strokeStyle = 'rgba(0,0,0,0.14)'; c.lineWidth = Math.max(1, 0.02 * K); c.beginPath(); c.moveTo(X(hipX + 0.105 * sH), Y(hipY + 0.1)); c.lineTo(X(shX + 0.115 * sS), Y(shY - 0.03)); c.stroke(); // the spine, or the front of the shirt

      seg(shX, shY, hdX, hdY - 0.08, 0.08, look.skin);
      const r = 0.125 * K, cx = X(hdX), cy = Y(hdY);
      c.fillStyle = look.skin; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fill();
      c.fillStyle = look.hair; c.beginPath();
      if (back) c.arc(cx, cy - r * 0.12, r * 1.03, 0, TAU); else c.arc(cx, cy - r * 0.05, r * 1.04, Math.PI * 1.02, TAU * 0.99);
      c.fill();
      c.strokeStyle = look.band; c.lineWidth = Math.max(1, 0.04 * K); c.beginPath(); c.moveTo(cx - r, cy - r * 0.3); c.lineTo(cx + r, cy - r * 0.3); c.stroke();

      if (!offFirst) offArm();
      if (!hitFirst) hitArm();
    }
    _ball(c, m, time, night) {
      const b = m.ball;
      if (b.gone) return;
      const q = this.P(b.x, b.y, b.z), r = Math.max(3, 0.0335 * q[2]), tr = this.trail, hot = b.power > 0 && b.mode === 'play';
      const slice = b.kind === 'slice' || b.kind === 'volley' || b.sk === 'slice', flat = b.kind === 'flat' || b.kind === 'smash' || b.sk === 'flat';
      if (b.mode === 'play' && tr.length > 1) {
        c.lineCap = 'round';
        for (let i = 1; i < tr.length; i++) {
          const u = i / tr.length;
          // the trail tells the spin: yellow-green for topspin, white for a flat ball, pale blue for a slice
          c.strokeStyle = (hot ? 'rgba(255,186,84,' : slice ? 'rgba(150,215,255,' : flat ? 'rgba(255,255,255,' : 'rgba(226,246,90,') + (u * (hot ? 0.6 : flat ? 0.5 : 0.42)) + ')';
          c.lineWidth = r * (flat ? 1.3 : 1.8) * u;
          c.beginPath(); c.moveTo(tr[i - 1][0], tr[i - 1][1]); c.lineTo(tr[i][0], tr[i][1]); c.stroke();
        }
      }
      if (b.mode === 'play' && b.z > 0.25 && !b.rolling) { // a thin stem down to the spot right under the ball: how high it is, at a glance
        const g = this.P(b.x, b.y, 0);
        c.strokeStyle = 'rgba(244,241,230,0.34)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(q[0], q[1]); c.lineTo(g[0], g[1]); c.stroke();
        c.fillStyle = 'rgba(244,241,230,0.5)'; c.beginPath(); c.arc(g[0], g[1], 2, 0, TAU); c.fill();
      }
      if (b.mode !== 'held') { c.fillStyle = hot ? 'rgba(255,186,84,0.34)' : night ? 'rgba(233,255,122,0.24)' : 'rgba(255,255,255,0.3)'; c.beginPath(); c.arc(q[0], q[1], r * (hot ? 3 : 2.5), 0, TAU); c.fill(); } // a real ball is small: the halo keeps it in sight
      const g = c.createRadialGradient(q[0] - r * 0.35, q[1] - r * 0.4, r * 0.1, q[0], q[1], r);
      g.addColorStop(0, '#fbffd4'); g.addColorStop(0.55, BALL); g.addColorStop(1, '#a3ba1c');
      c.fillStyle = g; c.beginPath(); c.arc(q[0], q[1], r, 0, TAU); c.fill();
      c.lineWidth = 1; c.strokeStyle = 'rgba(24,34,0,0.5)'; c.stroke();
      if (m.state === 'toss' && m.score.server === 0 && m.players[0].human) { // the ring closes on the ball at the ideal moment
        const off = m.tossIdeal - m.st, on = Math.abs(off) < 0.06;
        c.strokeStyle = on ? BALL : 'rgba(244,241,230,' + (off > 0 ? 0.85 : 0.35) + ')'; c.lineWidth = on ? 3 : 2;
        c.beginPath(); c.arc(q[0], q[1], r + 4 + Math.abs(off) * 70, 0, TAU); c.stroke();
      }
    }
    // The chosen colours: mine, and in an online match the other player's own.
    setKit(me, opp) {
      const look = (base, k) => (k && KIT[k.shirt] && KIT[k.shorts] && KIT[k.racket] ? Object.assign({}, base, { shirt: KIT[k.shirt], shorts: KIT[k.shorts], racket: KIT[k.racket], band: KIT[k.racket] }) : null);
      this.kit = [look(LOOKS.me, me), look(LOOKS.rival, opp)];
    }
    colors() { const V = VENUES[this.venue]; return { court: V.court[0], apron: V.apron[0], line: V.line }; }
    draw(m, time, o) {
      const c = this.c, d = this.dpr, fx = this.fx, V = VENUES[this.venue], night = V.night;
      const b = m.ball, P0 = m.players[0], P1 = m.players[1];
      this.live = m.state === 'rally';
      this.recv = (m.state === 'preServe' || m.state === 'toss') && !m.practice ? 1 - m.score.server : -1; this.tossing = m.state === 'toss';
      const kx = fx.shake ? Math.sin(fx.t * 90) * fx.shake : 0, ky = fx.shake ? Math.cos(fx.t * 70) * fx.shake * 0.6 : 0;
      c.setTransform(d, 0, 0, d, 0, 0);
      if (this.view) { // zoomed in on part of the picture, never past its edge
        const v = this.view, z = Math.max(1, v.z), hx = this.w / (2 * z), hy = this.h / (2 * z);
        c.translate(this.w / 2, this.h / 2); c.scale(z, z); c.translate(-clamp(v.x, hx, this.w - hx), -clamp(v.y, hy, this.h - hy));
      }
      c.drawImage(this.bg, kx, ky, this.w, this.h);
      c.translate(kx, ky);
      if (this.speed && time - this.speed.t < 3.4) { // the speed gun: the middle board at the far end shows the last serve
        const WX = AREA.wallX, WY = AREA.wallY, WH = AREA.wallH, bw = (WX * 2) / 7, x0 = -WX + 3 * bw, x1 = x0 + bw;
        this._poly(c, [[x0, WY, 0], [x1, WY, 0], [x1, WY, WH], [x0, WY, WH]], '#0a1826');
        const p = this.P((x0 + x1) / 2, WY, WH * 0.5), px = Math.max(6, WH * 0.56 * p[2]);
        c.font = 'italic 800 ' + px + 'px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = BALL;
        c.fillText(this.speed.text, p[0], p[1] + px * 0.06, bw * p[2] * 0.9);
      }

      // marks on the court: where the ball will land, where a serve is aimed, the swing circle
      if (o.assist) {
        const me = P0, srv = m.score.server === 0;
        if (b.mode === 'play' && b.live && b.lastHitter === 1 && b.bounces === 0 && b.land && b.land.t > 0) {
          const left = clamp((b.land.at + b.land.t - m.time) / b.land.t, 0, 1);
          c.strokeStyle = BALL; c.lineWidth = 2; this._ground(c, b.land.x, b.land.y, 0.42 + left * 0.9); c.stroke();
          c.fillStyle = 'rgba(220,244,58,0.3)'; this._ground(c, b.land.x, b.land.y, 0.42); c.fill();
        }
        if (srv && (m.state === 'preServe' || m.state === 'toss')) {
          const sgn = me.x > 0 ? -1 : 1, half = COURT.halfW / 2 - 0.5, tx = sgn * COURT.halfW / 2 + clamp((me.aim || me.in).x, -1, 1) * half, ty = m.serveNum === 1 ? 5.5 : 4.9;
          c.strokeStyle = BALL; c.lineWidth = 2; const p = this._ground(c, tx, ty, 0.5); c.stroke();
          c.beginPath(); c.moveTo(p[0] - 5, p[1]); c.lineTo(p[0] + 5, p[1]); c.moveTo(p[0], p[1] - 3); c.lineTo(p[0], p[1] + 3); c.stroke();
        }
        if (m.state === 'rally') {
          const can = m._canHit(me), held = me.ready || me.queued, B = TG.BODY, lead = B.swing;
          // the two places a stroke meets the ball: forehand out on the racket side, backhand on the other
          for (const w of [1, -1]) {
            const g = w > 0 ? B.fh : me.ready && me.ready.type === 'slice' ? B.sl : B.bh, on = can && me.set && (me.wing === 'bh' ? -1 : 1) === w;
            c.lineWidth = on ? 3 : 1.5; c.strokeStyle = on ? BALL : 'rgba(244,241,230,' + (held ? 0.5 : 0.22) + ')';
            const z = this._ground(c, me.x + me.hand * w * g.side * 0.9, me.y - me.side * g.front, 0.32); c.stroke();
            if (on && me.ready && me.charge > 0.02) { // power building
              c.strokeStyle = me.charge >= 0.98 ? '#ffba54' : BALL; c.lineWidth = 4; c.lineCap = 'round';
              c.beginPath(); c.ellipse(z[0], z[1], 0.46 * z[2], 0.46 * z[2] * this.sq, 0, -Math.PI / 2, -Math.PI / 2 + TAU * me.charge); c.stroke();
            }
          }
          const e = can && me.ready && m._eta ? m._eta(me, me.ready.type) : null;
          if (e && e.t < 0.9 && e.z < B.high && (e.n >= 1 || Math.abs(me.y) < 7)) { // where and when: the ring closes on the spot as the swing has to start
            const pt = this.P(e.x, e.y, e.z), gap = e.t - lead, now = Math.abs(gap) < 0.035;
            c.strokeStyle = now ? BALL : 'rgba(244,241,230,' + (gap > 0 ? 0.8 : 0.3) + ')'; c.lineWidth = now ? 3 : 2;
            c.beginPath(); c.arc(pt[0], pt[1], 5 + clamp(gap, 0, 0.6) * 52, 0, TAU); c.stroke();
          }
          if (me.ready && can) { // where the swing is aimed
            const ai = me.aim || me.in, a = TG.aimPoint(me.ready.type, ai.x, ai.y);
            c.strokeStyle = 'rgba(220,244,58,0.9)'; c.lineWidth = 2;
            const t = this._ground(c, a.x, a.depth, 0.55); c.stroke();
            c.beginPath(); c.moveTo(t[0] - 5, t[1]); c.lineTo(t[0] + 5, t[1]); c.moveTo(t[0], t[1] - 3); c.lineTo(t[0], t[1] + 3); c.stroke();
          }
        }
      }
      // how the last swing was timed, under the feet for a moment: early to the left, late to the right
      if (o.assist && this.meter && time - this.meter.t < 1.1) {
        const k = clamp((1.1 - (time - this.meter.t)) / 0.3, 0, 1), q = this.P(P0.x, P0.y - P0.side * -0.75, 0), w = 34, v = clamp(this.meter.v, -1, 1), off = Math.abs(v) > 0.4;
        c.globalAlpha = k; c.lineCap = 'round';
        c.strokeStyle = 'rgba(7,18,28,0.6)'; c.lineWidth = 9; c.beginPath(); c.moveTo(q[0] - w, q[1]); c.lineTo(q[0] + w, q[1]); c.stroke();
        c.strokeStyle = 'rgba(244,241,230,0.5)'; c.lineWidth = 3; c.beginPath(); c.moveTo(q[0] - w, q[1]); c.lineTo(q[0] + w, q[1]); c.stroke();
        c.strokeStyle = BALL; c.lineWidth = 5; c.beginPath(); c.moveTo(q[0] - w * 0.22, q[1]); c.lineTo(q[0] + w * 0.22, q[1]); c.stroke();
        c.fillStyle = off ? '#ffba54' : '#fff'; c.strokeStyle = 'rgba(7,18,28,0.9)'; c.lineWidth = 2; c.beginPath(); c.arc(q[0] + v * w, q[1], 5.5, 0, TAU); c.fill(); c.stroke();
        c.globalAlpha = 1; c.lineCap = 'butt';
      }
      for (const r of fx.rings) if (r.flat) this._ring(c, r);
      this._shadow(c, P1.x, P1.y, 0.42, V.shadow, night); this._shadow(c, P0.x, P0.y, 0.42, V.shadow, night);
      if (!b.gone) { c.fillStyle = 'rgba(0,0,0,' + 0.42 / (1 + b.z * 0.22) + ')'; this._ground(c, b.x, b.y, 0.1 + b.z * 0.012); c.fill(); }

      // trail samples in screen space (the camera never moves)
      if (b.mode === 'play' && !b.gone) { const q = this.P(b.x, b.y, b.z); this.trail.push([q[0], q[1]]); if (this.trail.length > 14) this.trail.shift(); } else this.trail.length = 0;

      const kit = this.kit, looks = [(kit && kit[0]) || LOOKS.me, (!m.demo && kit && kit[1]) || LOOKS[m.demo ? 'pro' : m.level.key] || LOOKS.pro];
      const far = b.y > 0;
      if (far && b.y > P1.y) { this._ball(c, m, time, night); this._human(c, P1, looks[1], time); }
      else { this._human(c, P1, looks[1], time); if (far) this._ball(c, m, time, night); }
      this._net(c);
      if (!far && b.y > P0.y) { this._ball(c, m, time, night); this._human(c, P0, looks[0], time); }
      else { this._human(c, P0, looks[0], time); if (!far) this._ball(c, m, time, night); }
      // The arrival mark: a post where the ball will pass the player, with a ring at the height it will have there. Its colour and a
      // word say what that height means: a volley, a smash, too high to reach, or low.
      const ar = o.assist && P0.human && b.mode === 'play' && b.live && b.lastHitter === 1 && !b.gone ? this._arrive(m, P0) : null;
      if (ar && ar.t > 0.1) {
        // the engine's own limits: reach ends at 2.95 m standing and 3.5 m with a jump, above 2 m it is an overhead, and a ball is taken out of the air only within 7 m of the net
        const deep = ar.n === 0 && Math.abs(P0.y) >= 7, over = ar.z > 3.5, jump = !over && !deep && ar.z > 2.95, low = ar.z < 0.5;
        const g0 = this.P(ar.x, ar.y, 0), g1 = this.P(ar.x, ar.y, ar.z), col = over ? '#ff7a59' : low || deep || jump ? '#f0a92e' : BALL;
        const word = over ? '머리 위' : deep ? '뒤에 떨어짐' : jump ? '점프' : ar.z > 2 ? (Math.abs(P0.y) < 10 ? '스매시' : '높은 공') : low ? '낮은 공' : ar.n === 0 ? '발리' : '';
        c.globalAlpha = 0.9; c.strokeStyle = col; c.lineWidth = 2;
        this._ground(c, ar.x, ar.y, 0.2); c.stroke();
        c.setLineDash([5, 4]); c.beginPath(); c.moveTo(g0[0], g0[1]); c.lineTo(g1[0], g1[1]); c.stroke(); c.setLineDash([]);
        c.lineWidth = 2.5; c.beginPath(); c.arc(g1[0], g1[1], Math.max(5, 0.1 * g1[2]), 0, TAU); c.stroke();
        if (word) { c.font = '700 12px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'bottom'; c.lineWidth = 3; c.strokeStyle = 'rgba(8,18,28,0.75)'; const ty = g1[1] - Math.max(5, 0.1 * g1[2]) - 4; c.strokeText(word, g1[0], ty); c.fillStyle = col; c.fillText(word, g1[0], ty); }
        c.globalAlpha = 1;
      }

      for (const r of fx.rings) if (!r.flat) this._ring(c, r);
      for (const p of fx.parts) {
        const q = this.P(p.x, p.y, p.z);
        c.fillStyle = 'rgba(' + p.col + ',' + (1 - p.age / p.life) * 0.9 + ')';
        c.beginPath(); c.arc(q[0], q[1], Math.max(1, p.size * q[2]), 0, TAU); c.fill();
      }
      for (const t of fx.texts) {
        const q = this.P(t.x, t.y, t.z), u = t.age / t.life;
        c.globalAlpha = u < 0.15 ? u / 0.15 : u > 0.7 ? (1 - u) / 0.3 : 1;
        c.font = 'italic 800 ' + t.size + 'px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.lineWidth = 4; c.strokeStyle = 'rgba(7,18,28,0.85)'; c.strokeText(t.str, q[0], q[1] - u * 26);
        c.fillStyle = t.col; c.fillText(t.str, q[0], q[1] - u * 26);
        c.globalAlpha = 1;
      }
    }
    _ring(c, r) {
      const u = r.age / r.life, rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - u) * (1 - u));
      c.strokeStyle = 'rgba(' + r.col + ',' + (1 - u) * 0.85 + ')'; c.lineWidth = r.lw;
      if (r.flat) this._ground(c, r.x, r.y, rad);
      else { const q = this.P(r.x, r.y, r.z); c.beginPath(); c.arc(q[0], q[1], rad * q[2], 0, TAU); }
      c.stroke();
    }
  }

  TG.Renderer = Renderer; TG.VENUES = VENUES; TG.KIT = KIT;
})(window);
