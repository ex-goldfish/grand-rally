/* Grand Rally — core
   Court geometry, ball flight, tennis scoring and both controllers (human input and CPU).
   Nothing here touches the DOM, so a whole match can run headless.
   World units are metres: x across the court, y along it (net at y = 0, the near player
   on the negative side), z up. Player 0 is the near side, player 1 the far side. */
(function (root) {
  'use strict';
  const TG = root.TG = root.TG || {};
  TG.random = Math.random;
  const rnd = () => TG.random();
  function gauss() { let u = 0; while (u === 0) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307179586 * rnd()); }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const approach = (v, t, d) => (v < t ? Math.min(t, v + d) : Math.max(t, v - d));

  const G = 9.81;
  const COURT = { halfW: 4.115, halfL: 11.885, service: 6.4, netMid: 0.914, netPost: 1.07, postX: 4.75 };
  const AREA = { x: 5.5, back: 16.5, net: 0.7, wallX: 8.6, wallY: 18.2, wallH: 1.25 }; // back: 4.6 m behind the baseline, room to let a deep ball come up before hitting it
  const LINE = 0.05; // a ball touching the line is in
  const netH = x => COURT.netMid + (COURT.netPost - COURT.netMid) * Math.min(1, (x / COURT.postX) * (x / COURT.postX));

  // e: how much of its downward speed the ball comes back up with, mu: sliding friction between ball and court (measured values)
  const SURFACES = {
    hard: { key: 'hard', name: '하드', e: 0.75, mu: 0.65, pace: 1 },
    clay: { key: 'clay', name: '클레이', e: 0.85, mu: 0.85, pace: 1, grip: 0.7 },   // grip: how well a shoe stops (1 on a hard court)
    grass: { key: 'grass', name: '잔디', e: 0.68, mu: 0.55, pace: 1, grip: 0.9 },
  };
  // speed/acc/brk in m/s and m/s², tim: spread of its swing timing in seconds, react: delay before reading a shot, hold: pause after its own shot,
  // rec: share of top speed used to recover, lean: how far it guesses to one side while waiting,
  // err: scatter multiplier, aim: how close to the lines it goes, chg: range of swing set-up (power),
  // touch: how far off the sweet spot a stroke is typically met (0: always clean), flat: how often it flattens a drive out,
  // srv: its serving pace as a share of a person's
  // No level is given more than the person has: a human stroke has err 1 and pace 1, runs at HUMAN.speed and never mishits at random.
  const LEVELS = {
    rookie: { key: 'rookie', name: '루키', speed: 3.7, acc: 7, brk: 9, tim: 0.045, react: 0.42, hold: 0.45, rec: 0.55, err: 1.9, pace: 0.74, aim: 0.45, flub: 0.06, lean: 1.3, chg: [0, 0.45], serveQ: [0.3, 0.72], serveAim: 0.45, serr: 1.3, kill: 0.45, read: 0, soft: 1.2, drop: 0.04, touch: 0.38, flat: 0.05, srv: 0.72, nerve: 0.35 },
    pro: { key: 'pro', name: '프로', speed: 4.8, acc: 9, brk: 11.5, tim: 0.028, react: 0.29, hold: 0.32, rec: 0.75, err: 1.4, pace: 0.9, aim: 0.54, flub: 0.022, lean: 0.9, chg: [0.3, 0.85], serveQ: [0.55, 0.92], serveAim: 0.78, serr: 1.22, kill: 0.8, read: 0.6, soft: 1, drop: 0.08, touch: 0.38, flat: 0.18, srv: 0.9, nerve: 0.2 },
    champ: { key: 'champ', name: '챔피언', speed: 5.4, acc: 10, brk: 13, tim: 0.018, react: 0.22, hold: 0.22, rec: 0.9, err: 1.2, pace: 0.92, aim: 0.64, flub: 0.01, lean: 0.6, chg: [0.45, 1], serveQ: [0.72, 1.0], serveAim: 0.92, serr: 1.15, kill: 0.9, read: 1, soft: 0.7, drop: 0.12, touch: 0.38, flat: 0.28, srv: 0.98, nerve: 0.08 },
  };
  // pat: how it likes to build a point (bh: work on one wing; xdl: cross-court, then change down the line; swing: side to side;
  // net: get in; wall: deep and safe, waiting), plus: how surely it attacks the first ball after its own serve, dir: where it likes
  // to serve (to the returner's backhand, body or forehand), weak: where its errors grow, plays/soft: what the player is told.
  // How an opponent likes to play. These are leanings, not abilities: attack (how readily it goes for the opening), net (how
  // often it follows a short ball in), sv (serve and volley), slice and flat (how much it uses them), bh (how often it rallies
  // to the backhand), with small trades in pace, steadiness, serve and foot speed. Nothing here lifts a level above a person.
  const STYLES = {
    all: { key: 'all', name: '올라운더', attack: 0.5, net: 0.25, sv: 0.08, slice: 1, flat: 1, pace: 1, steady: 1, bh: 0.35,
      plus: 0.5, pat: { bh: 0.25, xdl: 0.3, swing: 0.25, net: 0.1, wall: 0.1 }, dir: { bh: 1, body: 1, fh: 1 }, weak: {},
      plays: '한 가지에 치우치지 않고 포인트마다 다르게 칩니다. 백핸드를 파기도, 좌우로 흔들기도, 네트로 들어오기도 합니다.',
      soft: '뚜렷한 약점이 없습니다. 대신 특별히 센 무기도 없으니 내가 잘하는 것을 밀어붙이세요.' },
    base: { key: 'base', name: '베이스라이너', attack: 0.75, net: 0.06, sv: 0, slice: 0.6, flat: 1.5, pace: 1.04, steady: 1.0, bh: 0.45,
      plus: 0.65, pat: { xdl: 0.45, swing: 0.35, bh: 0.2 }, dir: { bh: 1.4, body: 0.6, fh: 1 }, weak: { low: 1.0, fwd: 0.4 },
      plays: '베이스라인에서 세게 치며 좌우로 크게 흔듭니다. 편한 공이 오면 방향을 바꿔 끝내려 합니다.',
      soft: '낮게 깔리는 슬라이스를 싫어합니다. 세게 치려다 네트에 걸리거나 길게 나갑니다. 네트 앞으로 끌려 나와도 어색해합니다.' },
    wall: { key: 'wall', name: '수비형', attack: 0.2, net: 0.03, sv: 0, slice: 1.6, flat: 0.3, pace: 0.93, steady: 0.7, bh: 0.3, speed: 1.06,
      plus: 0.15, pat: { wall: 0.6, bh: 0.3, xdl: 0.1 }, dir: { bh: 1.2, body: 1.4, fh: 0.8 }, weak: { pass: 0.9, fwd: 0.5 },
      plays: '깊고 높게 넘기며 내 실수를 기다립니다. 발이 빠르고 좀처럼 먼저 공격하지 않습니다.',
      soft: '먼저 끝낼 무기가 없습니다. 무리하게 세게 칠 필요 없이 빈 곳으로 꾸준히 보내세요. 네트로 나온 상대를 뚫는 공도 약해서, 깊게 보내고 들어가 발리로 끝내도 좋습니다.' },
    net: { key: 'net', name: '서브 앤 발리', attack: 0.6, net: 0.75, sv: 0.6, slice: 1.4, flat: 0.8, pace: 0.98, steady: 0.9, bh: 0.5,
      plus: 0.5, pat: { net: 0.7, bh: 0.2, xdl: 0.1 }, dir: { bh: 1.3, body: 1.2, fh: 0.8 }, weak: { feet: 0.9, bh: 0.6 },
      plays: '서브를 넣고 바로 네트로 뛰어듭니다. 랠리에서도 짧은 공만 오면 들어와 발리로 끝냅니다.',
      soft: '뒤에 묶어 두면 백핸드에서 실수가 나옵니다. 백핸드 쪽으로 깊게 보내세요. 네트에 붙었을 때는 발밑으로 낮게 떨어지는 공과 머리 위 로브가 통합니다.' },
    serve: { key: 'serve', name: '빅서버', attack: 0.6, net: 0.2, sv: 0.15, slice: 0.8, flat: 1.3, pace: 1.02, steady: 1.0, bh: 0.35, srv: 1.07, sq: 0.12, speed: 0.95,
      plus: 0.9, pat: { xdl: 0.4, bh: 0.3, swing: 0.2, net: 0.1 }, dir: { bh: 1, body: 0.5, fh: 1.3 }, weak: { run: 1.0, long: 0.3 },
      plays: '빠른 첫 서브를 넣고 다음 공을 빈 곳으로 때려 짧게 끝내려 합니다.',
      soft: '발이 느려서 뛰면서 치면 크게 빗나갑니다. 리턴만 넣으면 그다음부터는 빈 곳으로 보내 계속 뛰게 하세요.' },
  };
  const STYLE_KEYS = Object.keys(STYLES);
  const FORMATS = {
    quick: { key: 'quick', name: '3게임', games: 3, sets: 1 },
    set1: { key: 'set1', name: '1세트', games: 6, sets: 1 },
    set3: { key: 'set3', name: '3세트', games: 6, sets: 2 },
  };
  // What a person's body can do. No CPU level is given more than this.
  // Practice: no score, a coach feeding balls (or the person serving), and a count of what went in.
  const DRILLS = { mix: '섞어서', fh: '포핸드', bh: '백핸드', run: '좌우 뛰기', net: '발리', serve: '서브' };
  const HUMAN = { speed: 6.0, acc: 11, brk: 14, reach: 1.5 };
  // The characters a person can play. Six abilities, each from 1 to 5 with 3 the plain standard (the all-rounder is exactly the
  // player there was before); every character's abilities add up to 18, so a strength is always paid for somewhere else.
  // After the four playing styles coaches sort players into: all-court, serve-and-volley, aggressive baseliner, counterpuncher.
  const CHARS = {
    all: { name: '올라운더', note: '약점 없이 고른 선수입니다.', st: { serve: 3, power: 3, speed: 3, steady: 3, net: 3, stamina: 3 } },
    server: { name: '강서버', note: '서브로 밀고 네트에서 끝냅니다. 발이 느리고 긴 랠리에 약합니다.', st: { serve: 5, power: 3, speed: 2, steady: 2, net: 4, stamina: 2 } },
    hitter: { name: '스트로커', note: '베이스라인에서 강타로 몰아붙입니다. 실수가 잦고 발리가 서툽니다.', st: { serve: 4, power: 5, speed: 3, steady: 2, net: 1, stamina: 3 } },
    runner: { name: '수비수', note: '빠른 발로 다 받아내며 실수가 적습니다. 서브와 한 방이 약합니다.', st: { serve: 1, power: 2, speed: 5, steady: 5, net: 1, stamina: 4 } },
  };
  const STAT_NAMES = { serve: '서브', power: '파워', speed: '스피드', steady: '안정감', net: '네트', stamina: '체력' };
  function charMul(key) { // what the abilities do: multipliers on serve speed, stroke pace, running, scatter, volleys and tiring
    const s = (CHARS[key] || CHARS.all).st, at = (n, a) => a[Math.max(1, Math.min(5, n | 0)) - 1];
    return { key: CHARS[key] ? key : 'all', serve: at(s.serve, [0.93, 0.965, 1, 1.035, 1.07]), pace: at(s.power, [0.93, 0.965, 1, 1.03, 1.06]), speed: at(s.speed, [0.92, 0.96, 1, 1.04, 1.08]),
      err: at(s.steady, [1.3, 1.15, 1, 0.88, 0.78]), vpace: at(s.net, [0.94, 0.97, 1, 1.03, 1.06]), verr: at(s.net, [1.35, 1.15, 1, 0.88, 0.78]), tire: at(s.stamina, [1.4, 1.2, 1, 0.85, 0.72]), nerve: at(s.steady, [1.5, 1.25, 1, 0.8, 0.6]) }; // nerve: how much a big point costs
  }
  // Where a stroke meets the ball, in metres from the body: side (out towards that wing) and front (towards the net) of the ideal
  // contact, and max, the furthest the racket can be stretched. Closer than jam and the swing is cramped.
  const BODY = {
    fh: { side: 0.78, front: 0.42, max: 1.5 },  // forehand, one arm
    bh: { side: 0.62, front: 0.48, max: 1.3 },  // backhand, two hands
    sl: { side: 0.72, front: 0.3, max: 1.5 },   // the one-handed slice on the backhand side reaches further
    jam: 0.34, high: 2.95, jump: 3.5,          // overhead reach with the feet on the ground, and with a jump
    swing: 0.12,                                // seconds from the start of the forward swing to contact
    clean: 0.025, off: 0.11, miss: 0.15,        // timing in seconds: no fault inside clean, the full fault at off, no contact beyond miss
  };
  // One step of running. Nobody changes direction for free: speeding up is limited by acc, slowing down or turning back by brk,
  // a split step timed to the opponent's hit (p.split > 0) loads the legs for a quicker first push, and tired legs are slower.
  function stepMove(p, ix, iy, mul, dt) {
    const top = p.speed * mul * (0.82 + 0.18 * p.en), wx = ix * top, wy = iy * top;
    const dvx = wx - p.vx, dvy = wy - p.vy, dv = Math.hypot(dvx, dvy);
    if (dv < 1e-6) return;
    const v = Math.hypot(p.vx, p.vy), along = v > 0.01 ? (p.vx * wx + p.vy * wy) / v : Math.hypot(wx, wy);
    const a = along < v - 0.01 ? p.brk : p.acc * (p.split > 0 ? 1.7 : 1) * (0.8 + 0.2 * p.en);
    const k = Math.min(1, a * dt / dv);
    p.vx += dvx * k; p.vy += dvy * k;
  }
  const TOSS = { z0: 1.5, v: 5.55, hitZ: 2.85 };
  TOSS.ideal = TOSS.v / G + Math.sqrt(2 * (TOSS.z0 + TOSS.v * TOSS.v / (2 * G) - TOSS.hitZ) / G);

  /* ---------- ball ---------- */
  // A tennis ball in the air, after Cross and Lindsey's measurements: drag of size ½ρ·Cd·A·v² against the motion, and a Magnus
  // force of size ½ρ·Cl·A·v² across it, with Cl = 1 / (2 + v / Rω) for a ball spinning at ω. KA is ρA / 2m, per metre.
  // The flight is worked out in fixed steps of H seconds, so that a forecast of it and the real thing agree exactly.
  const BALL = { R: 0.033, CD: 0.53, KA: 1.21 * Math.PI * 0.033 * 0.033 / (2 * 0.057), H: 1 / 240 };
  const RPM = Math.PI / 30; // revolutions a minute to radians a second
  function mkBall() {
    return { x: 0, y: 0, z: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, acc: 0, bounces: 0, rolling: false, gone: false,
      mode: 'held', holder: 0, live: false, lastHitter: -1, isServe: false, netCord: false, netHit: false, kind: '', power: 0, land: null, path: [], pathAt: 0 };
  }
  const SIM_KEYS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'wx', 'wy', 'wz', 'acc', 'bounces', 'rolling', 'gone', 'netCord', 'netHit'];
  function cloneSim(b) { const c = {}; for (const k of SIM_KEYS) c[k] = b[k]; return c; }
  // Topspin of a ball in flight, in rpm: positive when the top of the ball turns the way it is going, negative for backspin.
  function topspin(b) { const v = Math.hypot(b.vx, b.vy); return v > 0.01 ? (b.wy * b.vx - b.wx * b.vy) / v / RPM : 0; }

  // One step of flight (midpoint rule): gravity, drag and the Magnus force along ω × v.
  function airStep(b, h) {
    let vx = b.vx, vy = b.vy, vz = b.vz, ax = 0, ay = 0, az = 0;
    const w = Math.hypot(b.wx, b.wy, b.wz);
    for (let pass = 0; pass < 2; pass++) {
      const v = Math.hypot(vx, vy, vz), kd = BALL.KA * BALL.CD * v;
      ax = -kd * vx; ay = -kd * vy; az = -G - kd * vz;
      if (w > 1 && v > 0.01) {
        const km = BALL.KA * v / (w * (2 + v / (BALL.R * w)));
        ax += km * (b.wy * vz - b.wz * vy); ay += km * (b.wz * vx - b.wx * vz); az += km * (b.wx * vy - b.wy * vx);
      }
      if (pass === 0) { vx = b.vx + ax * h / 2; vy = b.vy + ay * h / 2; vz = b.vz + az * h / 2; }
    }
    b.x += vx * h; b.y += vy * h; b.z += vz * h;
    b.vx += ax * h; b.vy += ay * h; b.vz += az * h;
  }
  // The bounce. The ball comes up with e of the speed it came down with. Friction acts against the motion of the point of the
  // ball that is on the court, c = v − R(ω × z), for as long as that point slides: a low, flat or backspun ball slides all the way
  // through and skids, a steep or topspun one grips and kicks up. The same push sets the ball spinning forwards.
  function bounce(b, surf) {
    const vin = -b.vz, R = BALL.R, cx = b.vx - R * b.wy, cy = b.vy + R * b.wx, c = Math.hypot(cx, cy);
    if (c > 1e-6) {
      const j = Math.min(surf.mu * (1 + surf.e) * vin, c / 2.5), ux = cx / c, uy = cy / c; // a hollow ball grips once it has lost 2/5 of the slide
      b.vx -= j * ux; b.vy -= j * uy;
      b.wx -= 1.5 * j / R * uy; b.wy += 1.5 * j / R * ux;
    }
    b.vz = surf.e * vin; b.wz *= 0.6;
    return vin;
  }
  function wall(b, out) {
    if (Math.abs(b.x) > AREA.wallX || Math.abs(b.y) > AREA.wallY) {
      if (b.z > 2.6) b.gone = true; // into the crowd
      else {
        if (Math.abs(b.x) > AREA.wallX) { b.x = Math.sign(b.x) * AREA.wallX; b.vx *= -0.35; b.vy *= 0.7; }
        if (Math.abs(b.y) > AREA.wallY) { b.y = Math.sign(b.y) * AREA.wallY; b.vy *= -0.35; b.vx *= 0.7; }
        b.wx = b.wy = b.wz = 0;
      }
      out.push({ type: 'wall', x: b.x, y: b.y, z: b.z });
    }
  }
  // Advance the ball by dt. Collisions are reported in out.
  function stepBall(b, dt, surf, out) {
    if (b.rolling) {
      const py = b.y, f = Math.max(0, 1 - 2.2 * dt);
      b.vx *= f; b.vy *= f; b.x += b.vx * dt; b.y += b.vy * dt; b.z = 0;
      if ((py < 0) !== (b.y < 0) && Math.abs(b.x) < COURT.postX) { b.y = py < 0 ? -0.05 : 0.05; b.vy *= -0.2; }
      wall(b, out);
      return;
    }
    b.acc += dt;
    while (b.acc >= BALL.H - 1e-9 && !b.rolling && !b.gone) {
      b.acc -= BALL.H;
      const h = BALL.H, px = b.x, py = b.y, pz = b.z;
      airStep(b, h);
      if ((py < 0) !== (b.y < 0)) {
        const f = py / (py - b.y), xc = px + (b.x - px) * f, zc = pz + (b.z - pz) * f, top = netH(xc);
        if (Math.abs(xc) < COURT.postX + 0.1 && zc < top) {
          if (zc > top - 0.055 && Math.abs(b.vy) > 4) { // clips the tape and drops over
            b.x = xc; b.y = py < 0 ? 0.04 : -0.04; b.z = top + 0.03;
            b.vy *= 0.3; b.vx *= 0.5; b.vz = 0.9 + Math.abs(b.vz) * 0.15; b.wx *= 0.3; b.wy *= 0.3; b.wz = 0; b.netCord = true;
            out.push({ type: 'net', x: xc, z: zc, cord: true });
          } else {
            b.x = xc; b.y = py < 0 ? -0.05 : 0.05; b.z = zc;
            b.vy *= -0.1; b.vx *= 0.25; b.vz = Math.min(b.vz, 0) * 0.3; b.wx = b.wy = b.wz = 0; b.netHit = true;
            out.push({ type: 'net', x: xc, z: zc, cord: false });
          }
        }
      }
      if (b.z <= 0 && b.vz < 0) {
        const f = pz > 0 ? pz / (pz - b.z) : 0, cx = px + (b.x - px) * f, cy = py + (b.y - py) * f, rest = (1 - f) * h; // where it met the court
        const vin = bounce(b, surf);
        b.x = cx + b.vx * rest; b.y = cy + b.vy * rest;
        b.bounces++;
        out.push({ type: 'bounce', x: cx, y: cy, v: vin, n: b.bounces });
        if (b.vz < 1) { // too little energy left to come up again: it is rolling, which counts as down twice
          b.vz = 0; b.z = 0; b.rolling = true;
          if (b.bounces < 2) { b.bounces = 2; out.push({ type: 'bounce', x: cx, y: cy, v: 0, n: 2, silent: true }); }
        } else b.z = Math.max(0, b.vz * rest);
      }
      wall(b, out);
    }
  }

  // Fly a ball off from where b is with that velocity and spin until it comes down: where it lands, and where it crossed the net.
  function fly(b, vx, vy, vz, wx, wy, wz) {
    const c = { x: b.x, y: b.y, z: b.z, vx, vy, vz, wx, wy, wz };
    let netZ = null, netX = 0;
    for (let i = 0; i < 2600; i++) {
      const px = c.x, py = c.y, pz = c.z;
      airStep(c, BALL.H);
      if (netZ === null && (py < 0) !== (c.y < 0)) { const f = py / (py - c.y); netZ = pz + (c.z - pz) * f; netX = px + (c.x - px) * f; }
      if (c.z <= 0 && c.vz < 0) { const f = pz / (pz - c.z); return { x: px + (c.x - px) * f, y: py + (c.y - py) * f, netZ, netX }; }
    }
    return { x: c.x, y: c.y, netZ, netX };
  }
  // Send the ball from where it is to land on (tx, ty), leaving at v m/s with that much topspin (negative: backspin) and
  // sidespin, both in rad/s. The angle it leaves at is found by trying flights. If it would not clear the net by `clear` at
  // that pace, pace comes off until it does: a hard flat ball cannot be dropped short. A lob takes the high way there.
  function launch(b, tx, ty, v, spin, side, clear, netFail, lob) {
    const D = Math.hypot(tx - b.x, ty - b.y) || 1e-3, RAD = Math.PI / 180, ux = (tx - b.x) / D, uy = (ty - b.y) / D; // u: straight at the target
    let psi = Math.atan2(ux, uy), th = 0, hx = ux, hy = uy, wx = -uy * spin, wy = ux * spin, res = null;
    // one trial flight: how far towards the target it lands
    const shot = () => { const ch = Math.cos(th) * v; res = fly(b, hx * ch, hy * ch, Math.sin(th) * v, wx, wy, side); return (res.x - b.x) * ux + (res.y - b.y) * uy; };
    if (lob) { // up at a fixed angle; the pace is what is found
      th = 48 * RAD;
      let lo = 5, hi = 36;
      for (let i = 0; i < 18; i++) { v = (lo + hi) / 2; if (shot() < D) lo = v; else hi = v; }
    } else {
      for (let tries = 0; tries < 16; tries++) {
        let reach = true;
        for (let turn = 0; turn < 4; turn++) {
          hx = Math.sin(psi); hy = Math.cos(psi); wx = -hy * spin; wy = hx * spin; // topspin turns about the axis across the flight
          let lo = -24 * RAD, hi = 40 * RAD;
          th = hi; reach = shot() >= D; // the furthest this pace can carry
          if (!reach) break;
          for (let i = 0; i < 17; i++) { th = (lo + hi) / 2; if (shot() < D) lo = th; else hi = th; }
          const across = (res.x - b.x) * uy - (res.y - b.y) * ux; // sidespin bends the flight: start it off to the other side
          if (Math.abs(across) < 0.03) break;
          psi -= Math.atan2(across, D);
        }
        if (!reach) { v *= 1.06; continue; }
        if (netFail || res.netZ === null || res.netZ >= netH(res.netX) + clear) break;
        v *= 0.955;
      }
    }
    if (netFail && res && res.netZ !== null) { // a mishit: it goes into the net instead
      const want = netH(res.netX) - (rnd() < 0.25 ? 0.02 : 0.15 + rnd() * 0.3);
      for (let i = 0; i < 80 && res.netZ !== null && res.netZ > want; i++) { th -= 0.35 * RAD; shot(); }
    }
    const ch = Math.cos(th) * v;
    b.vx = hx * ch; b.vy = hy * ch; b.vz = Math.sin(th) * v; b.wx = wx; b.wy = wy; b.wz = side; b.acc = 0;
    return v;
  }

  /* ---------- scoring ---------- */
  const PT = ['0', '15', '30', '40'];
  class Score {
    constructor(fmt) {
      this.N = fmt.games; this.need = fmt.sets;
      this.sets = [[0, 0]]; this.pts = [0, 0]; this.setsWon = [0, 0];
      this.tb = false; this.tbStart = 0; this.server = 0; this.over = false; this.winner = -1;
    }
    clone() {
      const s = Object.create(Score.prototype); Object.assign(s, this);
      s.sets = this.sets.map(a => a.slice()); s.pts = this.pts.slice(); s.setsWon = this.setsWon.slice();
      return s;
    }
    get games() { return this.sets[this.sets.length - 1]; }
    deuceSide() { return (this.pts[0] + this.pts[1]) % 2 === 0; }
    ptText(i) {
      const p = this.pts[i], o = this.pts[1 - i];
      if (this.tb) return String(p);
      if (p >= 3 && o >= 3) return p > o ? 'AD' : '40';
      return PT[p];
    }
    // The score as an umpire calls it: server first.
    callText(names) {
      const s = this.server, r = 1 - s, p = this.pts;
      if (this.tb) return { main: p[s] + ' – ' + p[r], sub: '타이브레이크' };
      if (p[0] >= 3 && p[1] >= 3) {
        if (p[0] === p[1]) return { main: '듀스', sub: '' };
        return { main: '어드밴티지', sub: names[p[0] > p[1] ? 0 : 1] };
      }
      return { main: PT[p[s]] + ' – ' + PT[p[r]], sub: '' };
    }
    // What the next point can decide: 3 match, 2 set, 1 break of serve.
    stakes() {
      let level = 0, who = -1;
      for (let i = 0; i < 2; i++) {
        const r = this.clone().point(i);
        const v = r.match ? 3 : r.set ? 2 : (r.game && i !== this.server && !this.tb) ? 1 : 0;
        if (v > level) { level = v; who = i; }
      }
      return { level, who };
    }
    point(w) {
      const l = 1 - w, res = { winner: w, game: false, set: false, match: false, tb: false }, cur = this.games;
      this.pts[w]++;
      if (this.tb) {
        if (this.pts[w] >= 7 && this.pts[w] - this.pts[l] >= 2) {
          cur[w]++; res.game = res.set = true; this.tb = false; this.pts = [0, 0];
          this.server = 1 - this.tbStart; this._set(w, res);
        } else if ((this.pts[0] + this.pts[1]) % 2 === 1) this.server = 1 - this.server;
      } else if (this.pts[w] >= 4 && this.pts[w] - this.pts[l] >= 2) {
        cur[w]++; res.game = true; this.pts = [0, 0]; this.server = 1 - this.server;
        if (cur[w] >= this.N && cur[w] - cur[l] >= 2) { res.set = true; this._set(w, res); }
        else if (cur[0] === this.N && cur[1] === this.N) { this.tb = true; this.tbStart = this.server; res.tb = true; }
      }
      return res;
    }
    _set(w, res) {
      this.setsWon[w]++;
      if (this.setsWon[w] >= this.need) { this.over = true; this.winner = w; res.match = true; }
      else this.sets.push([0, 0]);
    }
    toJSON() { return { sets: this.sets, pts: this.pts, setsWon: this.setsWon, tb: this.tb, tbStart: this.tbStart, server: this.server }; }
    load(j) {
      if (!j || !Array.isArray(j.sets) || !j.sets.length) return;
      this.sets = j.sets.map(a => [a[0] | 0, a[1] | 0]); this.pts = [j.pts[0] | 0, j.pts[1] | 0];
      this.setsWon = [j.setsWon[0] | 0, j.setsWon[1] | 0]; this.tb = !!j.tb; this.tbStart = j.tbStart ? 1 : 0; this.server = j.server ? 1 : 0;
    }
  }

  // Where a stroke is aimed before any error: ax across the court, ay from short (-1) to deep (1).
  function aimPoint(type, ax, ay) {
    ax = clamp(ax, -1, 1); ay = clamp(ay, -1, 1);
    if (type === 'slice') return { x: ax * 3.3, depth: 8.6 + (ay > 0 ? 1.6 * ay : 5.8 * ay) };
    if (type === 'lob') return { x: ax * 2.8, depth: 10.0 + 0.9 * ay };
    return { x: ax * 3.3, depth: 9.3 + (ay > 0 ? 1.4 * ay : 3.1 * ay) };
  }
  // How points end. Real matches are mostly short: about 7 in 10 points are over within four balls, because the serve is hard to put
  // back and a player made to run or reach misses. These set how much each of those costs; tennis-test/rally3.js measures the result.
  const TUNE = { retFrom: 135, retSpan: 60, retSig: 1.2, retNet: 0.25, retPow: 0.3, runSig: 0.9, runNet: 0.15, runPow: 0.15, rushSig: 0.2, kill: 1, agg: 0.5, heat: 8, nerve: 0.15, shank: 0.6 }; // shank: how often a badly met ball that is going out anyway comes off the frame // nerve: a person's extra scatter on a match point (a third of it on a break point)
  const mkStats = () => ({ points: 0, winners: 0, aces: 0, df: 0, errors: 0, unforced: 0, first: 0, firstIn: 0, maxServe: 0, bp: 0, bpWon: 0 });
  const SERVE_CLOCK = 25; // seconds the server has to put the ball in play
  // How close a call was: the gap in metres between the ball's mark and the line that decided it (positive: in by that much).
  // Court sizes are measured to the outside of the lines; the centre service line is 5 cm wide and straddles the middle.
  function lineCall(x, y, serve, boxSign) {
    const c = [[COURT.halfW + LINE - Math.abs(x), 'side']];
    if (serve) { c.push([COURT.service + LINE - Math.abs(y), 'service']); c.push([x * boxSign + LINE + 0.025, 'centre']); }
    else c.push([COURT.halfL + LINE - Math.abs(y), 'base']);
    let m = c[0]; for (const k of c) if (k[0] < m[0]) m = k;
    return { m: m[0], line: m[1] };
  }
  // Which side of the centre mark the server stands on (the sign of x).
  const serveX = (side, deuce) => (side === -1 ? 1 : -1) * (deuce ? 1 : -1);
  function nearLine(x, y) {
    const ax = Math.abs(x), ay = Math.abs(y), t = LINE;
    if (ax > COURT.halfW + t || ay > COURT.halfL + t) return false;
    return Math.abs(ax - COURT.halfW) < t || Math.abs(ay - COURT.halfL) < t || Math.abs(ay - COURT.service) < t || (ax < t && ay < COURT.service);
  }

  /* ---------- match ---------- */
  class Match {
    constructor(o) {
      o = o || {};
      this.surf = SURFACES[o.surface] || SURFACES.hard;
      this.level = LEVELS[o.level] || LEVELS.pro;
      this.format = FORMATS[o.format] || FORMATS.quick;
      this.demo = !!o.demo;     // both sides CPU, used behind the menu
      this.versus = !!o.versus;
      this.assist = o.assist === 'real' ? 'real' : 'easy'; // real: the person times the swing by letting go of the button // both sides people: the far player's input arrives over the network
      this.style = STYLES[o.style] || null; // the opponent's way of playing; null: drawn at random
      this.left = !!o.left;                 // the person is left-handed
      this.char = o.char; this.char1 = o.char1; // the characters the two people play (the second only in a match between two people)
      this.practice = DRILLS[o.practice] ? o.practice : null; // a drill instead of a match
      this.drill = { n: 0, ok: 0, streak: 0, best: 0, fed: 0 };
      this.score = new Score(this.format);
      this.score.server = o.server && !this.practice ? 1 : 0;
      if (this.practice === 'serve') this.score.deuceSide = () => this.drill.n % 2 === 0; // serve after serve, alternating sides
      this.players = [this._mkPlayer(0), this._mkPlayer(1)];
      this.ball = mkBall();
      this.stats = [mkStats(), mkStats()];
      this.events = []; this.timers = []; this._ev = [];
      this.time = 0; this.st = 0; this.state = 'idle';
      this.serveNum = 1; this.rallyHits = 0; this.longest = 0; this.walk = false; this.boxSign = 1; this.lastServe = 0; this.sinceHit = 0;
      this.warned = [false, false]; this.bpFor = -1; this.stake = 0; this.lastLand = null;
      this.tossIdeal = TOSS.ideal - BODY.swing; // when to start the swing: the ball is met that much later, at full reach
      if (this.practice && this.practice !== 'serve') {
        this.pos = [{ x: 0, y: -12.3 }, { x: 0, y: 12.3 }];
        if (this.practice === 'net') this.players[0].y = this.players[0].side * 4.2; // up at the net to start with
        this._enterFeed();
      } else { this._setupPoint(); this._enterPreServe(); if (!this.demo) this.players[this.score.server].ai.wait += 4.1 + (this.versus ? 0 : 4); } // the opening banners, and a few seconds to read what kind of player this is
    }
    _mkPlayer(id) {
      const human = !this.demo && (id === 0 || this.versus), L = human ? null : (this.demo ? LEVELS.pro : this.level);
      const S = human ? null : (!this.demo && this.style) || STYLES[STYLE_KEYS[(rnd() * STYLE_KEYS.length) | 0]];
      const lefty = human ? id === 0 && this.left : rnd() < 0.12;
      const C = human ? charMul(id === 0 ? this.char : this.char1) : null; // a person plays a character; the CPU has its level and style
      // hand: which way the racket side lies along x (a right-hander at the near end has it at +x)
      return { id, side: id === 0 ? -1 : 1, hand: (id === 0 ? 1 : -1) * (lefty ? -1 : 1), lefty, human, L, S,
        speed: human ? HUMAN.speed * C.speed : L.speed * (S.speed || 1), acc: human ? HUMAN.acc * C.speed : L.acc, brk: (human ? HUMAN.brk * C.speed : L.brk) * (this.surf.grip || 1), reach: BODY.fh.max, C, slide: 0,
        auto: !human || this.versus || this.assist !== 'real', // the swing goes off by itself at the right moment
        en: 1, enMax: 1,   // energy: sprinting spends it, and tired legs and arms are slower and wilder
        split: 0,          // seconds left of the quick first push after a split step
        sw: null,          // a forward swing on its way to contact
        set: false, adj: 0, wing: 'fh', down: null, // set up for the ball: metres still to shuffle, and on which wing
        x: 0, y: id === 0 ? -12.3 : 12.3, vx: 0, vy: 0, run: 0, ready: null, queued: null, rooted: false, step: null, charge: 0, cool: 0, prevD: 1e9,
        seenT: -9, seenD: 1e9, // when the ball was last within reach, and how close it came
        stag: 0, dash: 0, turn: false, lead: 0,               // seconds a remote player's own screen runs ahead of the position held here
        anim: { kind: 'idle', sub: 'fh', side: 1, t: 0, dur: 0.46 }, in: { x: 0, y: 0 },
        ai: { react: 0, hold: 0, lean: 0, plan: null, wait: 1, ix: 0, iy: 0, sq: 0.7, sax: 0, jit: 0,
          pat: '', patPt: -1, patN: 0, patK: 3, sdir: '', seen: { fh: [0, 0], bh: [0, 0] }, srv: { bh: [0, 0], body: [0, 0], fh: [0, 0] } } }; // the last three: what it has seen of the other player this match
    }
    emit(e) { this.events.push(e); }
    after(t, fn) { this.timers.push({ t, fn }); }
    // Stick input in the player's own frame: x to their right, y towards the net.
    setInput(pid, x, y) { const i = this.players[pid].in; i.x = x; i.y = y; }
    // A separate aim: a thumb slid off the shot button, or a second stick. Where there is one it aims the shot and the movement
    // stick only moves; it lasts until that shot has been played.
    setAim(pid, x, y) { const p = this.players[pid]; p.aim = x == null ? null : { x: clamp(x, -1, 1), y: clamp(y, -1, 1) }; }
    snapshot() { return { score: this.score.toJSON(), stats: this.stats, longest: this.longest }; }
    restore(s) {
      if (!s || !s.score) return;
      this.score.load(s.score);
      if (Array.isArray(s.stats) && s.stats.length === 2) this.stats = [Object.assign(mkStats(), s.stats[0]), Object.assign(mkStats(), s.stats[1])];
      this.longest = s.longest | 0; this.serveNum = 1; this.timers.length = 0; this.events.length = 0;
      this._setupPoint(); this._enterPreServe();
    }

    /* --- point flow --- */
    // Where a receiver waits: on the line that splits the server's two widest serves, the one out wide and the one down the
    // middle. A server who stands out by the sideline to open up the angle finds the receiver has moved across too.
    _recvSpot() {
      const sp = this.players[this.score.server], s = sp.side, sign = -serveX(s, this.score.deuceSide());
      const yT = -s * 5.6, yr = -s * 12.4, k = (yr - yT) / (yT - sp.y), wide = sign * (COURT.halfW - 0.5), tee = sign * 0.5;
      return { x: clamp((wide + (wide - sp.x) * k + tee + (tee - sp.x) * k) / 2, -AREA.x, AREA.x), y: yr };
    }
    _setupPoint() {
      const sc = this.score, srv = sc.server, deuce = sc.deuceSide(), s = this.players[srv].side, sx = serveX(s, deuce);
      this.pos = [null, null];
      this.pos[srv] = { x: sx * 1.1, y: s * 12.35 };
      this.pos[1 - srv] = { x: -sx * 3.0, y: -s * 12.5 };
    }
    _enterPreServe() {
      const srv = this.score.server;
      this.state = 'preServe'; this.st = 0; this.rallyHits = 0;
      for (const p of this.players) {
        const t = this.pos[p.id];
        if (Math.hypot(p.x - t.x, p.y - t.y) > 0.6) { p.x = t.x; p.y = t.y; }
        p.vx = p.vy = 0; p.ready = null; p.queued = null; p.rooted = false; p.charge = 0; p.anim.kind = 'idle'; p.ai.plan = null; p.ai.hold = 0;
        p.sw = null; p.set = false; p.split = 0; p.down = null; p.ai.rush = false;
        if (this.serveNum === 1) { p.enMax = Math.max(0.72, p.enMax - 0.0012); p.en = Math.min(p.enMax, p.en + 0.45); } // a breather between points, less of one as the match wears on
      }
      Object.assign(this.ball, mkBall()); this.ball.holder = srv;
      this.players[srv].ai.wait = 0.9 + rnd() * 0.7;
      const stakes = this.score.stakes(); this.stake = Math.max(stakes.level, this.score.tb ? 1 : 0); // a tie-break is tight all through
      if (this.bpFor === -1 && !this.practice) { // a break point is counted once, however many serves it takes
        const rcv = 1 - srv; this.bpFor = !this.score.tb && this.score.clone().point(rcv).game ? rcv : -2;
        if (this.bpFor >= 0) this.stats[rcv].bp++;
      }
      this.emit({ type: 'serveReady', server: srv, second: this.serveNum === 2, stakes, tb: this.score.tb });
    }
    _between(dur, fn, walk) {
      this.state = 'between'; this.st = 0; this.walk = walk;
      for (const p of this.players) { p.ready = null; p.queued = null; p.rooted = false; p.charge = 0; p.sw = null; p.set = false; if (p.anim.kind !== 'swing') p.anim.kind = 'idle'; }
      this.after(dur, fn);
    }
    _startToss(p) {
      const b = this.ball;
      this.state = 'toss'; this.st = 0;
      b.mode = 'toss'; b.x = p.x + p.hand * 0.1; b.y = p.y - p.side * 0.32; b.z = TOSS.z0; b.vx = b.vy = 0; b.vz = TOSS.v; // up, a little to the hitting side
      p.anim.kind = 'trophy'; p.sv = null;
      if (p.L) {
        const L = p.L, a = p.ai, second = this.serveNum === 2;
        a.sq = Math.min(1, lerp(L.serveQ[0], L.serveQ[1], rnd()) + (p.S.sq || 0)); if (second) a.sq = Math.min(1, a.sq + 0.15);
        a.jit = (1 - a.sq) * 0.12 * (rnd() < 0.5 ? -1 : 1);
        // where to serve: what the style likes, leaning towards whatever has not been coming back this match
        const opp = this.players[1 - p.id], bhX = opp.hand * opp.side, D = p.S.dir, keys = ['bh', 'body', 'fh'];
        const rate = keys.map(k => (a.srv[k][1] + 1) / (a.srv[k][0] + 4)), mean = (rate[0] + rate[1] + rate[2]) / 3;
        const w = keys.map((k, i) => Math.max(0.15, D[k] * (1 + L.read * 2.5 * (rate[i] - mean))));
        let r = rnd() * (w[0] + w[1] + w[2]); a.sdir = r < w[0] ? 'bh' : r < w[0] + w[1] ? 'body' : 'fh';
        a.sax = (a.sdir === 'bh' ? bhX : a.sdir === 'fh' ? -bhX : 0) * L.serveAim * (second ? 0.5 : 1);
        a.sk = second ? 'kick' : rnd() < 0.3 ? 'slice' : 'flat';
      }
      this.emit({ type: 'toss', pid: p.id });
    }
    _retoss(p) {
      this.state = 'preServe'; this.st = 0.3;
      this.ball.mode = 'held'; p.anim.kind = 'idle'; p.ai.wait = 0.8; p.sv = null;
      this.emit({ type: 'retoss', pid: p.id });
    }
    // A serve. type picks the delivery: flat (the fastest, with the least margin), slice (curls away to the server's left), and
    // anything else a kick serve (heavy topspin: slower, safe, and it jumps up off the court).
    // The racket drops behind the back and comes up at the ball: contact is BODY.swing after the swing starts.
    _serveSwing(p, ax, q, type) {
      if (p.sv) return;
      p.sv = { at: this.time + BODY.swing, ax, q, type };
      const an = p.anim, b = this.ball, T = BODY.swing; an.kind = 'swing'; an.sub = 'oh'; an.wing = 'oh'; an.t = 0; an.dur = 0.5; an.pw = 0;
      an.cz = b.z + b.vz * T - G * T * T / 2; an.cx = b.x - p.x;
    }
    _serveHit(p, ax, q, type) {
      const b = this.ball, s = p.side, first = this.serveNum === 1, sk = type === 'flat' ? 'flat' : type === 'slice' ? 'slice' : 'kick';
      // How often a serve goes in is set after the men's tour: a first serve lands about six times in ten (the best servers
      // 61-70 %), a second serve well over nine in ten, and of the faults most go into the net or long, few go wide. So even
      // a perfectly timed flat serve misses about a third of the time, more when aimed at a line; spin buys safety with speed.
      // sx, sd: how far the ball strays sideways and in depth (m, one standard deviation); nf: the chance it finds the net.
      const w = 1 - q, S = sk === 'flat' ? { v: 47 + 8 * q, top: 1000, side: 0, sx: 0.45 + w * 1.0, sd: 0.82 + w * 0.8, nf: 0.17 + w * 0.25, clear: 0.12, depth: 5.5 }
        : sk === 'slice' ? { v: 41 + 6 * q, top: 700, side: 2600, sx: 0.38 + w * 0.8, sd: 0.58 + w * 0.65, nf: 0.075 + w * 0.18, clear: 0.2, depth: 5.2 }
          : { v: 36 + 5 * q, top: 3400, side: -900, sx: 0.32 + w * 0.55, sd: 0.6 + w * 0.5, nf: 0.05 + w * 0.1, clear: 0.35, depth: 5.1 };
      this.boxSign = -serveX(s, this.score.deuceSide());
      const half = COURT.halfW / 2 - 0.5, tight = this.stake / 3, err = p.L ? p.L.serr * (1 + p.L.nerve * tight) : 1 + TUNE.nerve * (p.C ? p.C.nerve : 1) * tight; // the CPU's serve strays more than a person's best; everybody's strays more on a big point
      const tx = this.boxSign * COURT.halfW / 2 + clamp(ax, -1, 1) * half + gauss() * S.sx * err, depth = S.depth + gauss() * S.sd * err;
      const netFail = rnd() < S.nf * err;
      p.cool = 0.35;
      this.state = 'rally'; this.st = 0; this.rallyHits = 0;
      if (first) this.stats[p.id].first++;
      if (p.S && rnd() < p.S.sv * (first ? 1 : 0.25)) p.ai.rush = true; // serve and volley, mostly behind a first serve
      this._hit(p.id, 'serve', tx, -s * Math.max(1.5, depth), S.v * (p.L ? Math.min(0.99, p.L.srv * (p.S.srv || 1)) : p.C ? p.C.serve : 1), S.top, S.side * p.hand * -s, { clear: S.clear, netFail, power: sk === 'flat' && q >= 0.95 ? 1 : 0, sk });
      this.lastServe = Math.round(Math.hypot(b.vx, b.vy, b.vz) * 3.6); // the speed the ball really leaves at
      this.emit({ type: 'serve', pid: p.id, q, kmh: this.lastServe, second: !first, sk });
    }
    // v in m/s, top and side in rpm (top < 0 is backspin).
    _hit(pid, kind, tx, ty, v, top, side, o) {
      const b = this.ball;
      b.rolling = false; b.gone = false; b.bounces = 0; b.netCord = false; b.netHit = false; this.lastLand = null;
      launch(b, tx, ty, v, top * RPM, side * RPM, o.clear, o.netFail, kind === 'lob');
      b.kind = kind; b.sk = o.sk || ''; b.power = o.power || 0;
      b.lastHitter = pid; b.isServe = kind === 'serve'; b.live = true; b.mode = 'play';
      this.rallyHits++; this.sinceHit = 0;
      this._trace();
      const opp = this.players[1 - pid], me = this.players[pid];
      opp.ai.plan = null; opp.ai.still = 0; if (opp.L) opp.ai.react = opp.L.react * (0.8 + 0.4 * rnd());
      // Balanced as the ball is struck, the receiver split-steps and gets a quick first push. Caught still running, they do not.
      opp.split = Math.hypot(opp.vx, opp.vy) < 2.4 ? 0.34 : 0;
      if (opp.split) this.emit({ type: 'split', pid: opp.id });
      const qd = opp.auto ? opp.queued : opp.down; // the racket goes straight back if the button was pressed (or is still held) in advance
      if (opp.human && qd) { opp.ready = { type: qd, t: 0 }; opp.charge = 0; }
      opp.queued = me.queued = null; opp.seenD = me.seenD = 1e9; opp.seenT = me.seenT = -9;
      me.ai.plan = null; if (me.L) { me.ai.hold = me.L.hold; me.ai.lean = (rnd() * 2 - 1) * me.L.lean; }
      this.emit({ type: 'hit', pid, kind, power: b.power, x: b.x, y: b.y, z: b.z, speed: Math.hypot(b.vx, b.vy, b.vz), rpm: Math.round(top), wing: o.wing || '', tim: o.tim || 0, jam: o.jam || 0, stretch: o.stretch || 0, run: o.run || 0, ret: o.ret || 0, shank: o.shank ? 1 : 0 });
    }
    _isIn(x, y) {
      const b = this.ball, s = this.players[b.lastHitter].side;
      if (y * -s <= 0) return false;
      if (b.isServe) return Math.abs(y) <= COURT.service + LINE && x * this.boxSign >= -LINE - 0.025 && Math.abs(x) <= COURT.halfW + LINE;
      return Math.abs(x) <= COURT.halfW + LINE && Math.abs(y) <= COURT.halfL + LINE;
    }
    // Fly the ball ahead once per shot: a sample every 1/60 s until it is dead, and the first bounce.
    _trace() {
      const b = this.ball, c = cloneSim(b), ev = [], path = [];
      let land = null;
      for (let t = 1 / 60; t < 7; t += 1 / 60) {
        ev.length = 0;
        stepBall(c, 1 / 60, this.surf, ev);
        let wall = false;
        for (const e of ev) {
          if (e.type === 'bounce' && !land) land = { x: e.x, y: e.y, t, in: this._isIn(e.x, e.y) };
          else if (e.type === 'wall') wall = true;
        }
        if (wall || c.gone) break; // past the wall the point is already over
        path.push({ t, x: c.x, y: c.y, z: c.z, n: c.bounces });
        if (c.bounces >= 2) break;
      }
      b.path = path; b.pathAt = this.time;
      b.land = land || { x: c.x, y: c.y, t: 0, in: false };
      b.land.at = this.time;
    }
    // The closest the ball will still come to this player while it can be hit.
    _near(p) {
      const b = this.ball, now = this.time - b.pathAt, volley = !b.isServe && Math.abs(p.y) < 7;
      const px = p.x + p.vx * p.lead, py = p.y + p.vy * p.lead;
      let best = null, bd = 1e9;
      for (const c of b.path) {
        if (c.t <= now || c.n >= 2 || c.y * p.side < 0.3 || c.z > 2.5 || (c.n === 0 && !volley)) continue;
        const d = Math.hypot(c.x - px, c.y - py);
        if (d < bd) { bd = d; best = c; }
      }
      return best ? { x: best.x, y: best.y, d: bd } : null;
    }
    _ballEvent(e) {
      const b = this.ball;
      if (e.type === 'bounce') {
        this.emit({ type: 'bounce', x: e.x, y: e.y, v: e.v, line: nearLine(e.x, e.y), silent: !!e.silent });
        if (b.live) this._onBounce(e);
      } else if (e.type === 'net') {
        this.emit(e);
        for (const p of this.players) p.ai.plan = null;
        if (b.live) this._trace();
      } else if (e.type === 'wall') {
        this.emit(e);
        if (!b.live) return;
        if (b.bounces === 0) { if (b.isServe) this._fault('out'); else this._endPoint(1 - b.lastHitter, 'out'); }
        else this._endPoint(b.lastHitter, b.isServe ? 'ace' : 'winner');
      }
    }
    _onBounce(e) {
      const b = this.ball, hitter = b.lastHitter;
      if (e.n === 1) {
        this.lastLand = { x: e.x, y: e.y, serve: b.isServe, box: this.boxSign, side: this.players[hitter].side };
        if (!this._isIn(e.x, e.y)) {
          const why = b.netHit ? 'net' : 'out';
          if (b.isServe) this._fault(why); else this._endPoint(1 - hitter, why);
        } else if (b.isServe) {
          if (b.netCord) this._let();
          else {
            const st = this.stats[hitter];
            if (this.serveNum === 1) st.firstIn++;
            if (this.lastServe > st.maxServe) st.maxServe = this.lastServe;
            if (this.practice) this._rep(true, 'in');
          }
        } else if (this.practice && hitter === 0) this._rep(true, 'in'); // in practice a ball that lands in is the whole job
      } else this._endPoint(hitter, b.isServe ? 'ace' : 'winner');
    }
    _fault(why) {
      const b = this.ball, srv = this.score.server;
      if (this.practice) { this._rep(false, why); return; }
      b.live = false;
      if (this.serveNum === 1) {
        this.serveNum = 2;
        this.emit({ type: 'call', what: 'fault', why, server: srv, eye: this._eye() });
        this._between(1.5, () => this._enterPreServe(), true);
      } else {
        this.stats[srv].df++;
        this._award(1 - srv, 'df');
      }
    }
    _let() {
      const srv = this.score.server;
      this.ball.live = false;
      if (this.practice) { this.emit({ type: 'call', what: 'let', server: srv }); this._between(1.2, () => this._next(), false); return; }
      if (this.serveNum === 1) this.stats[srv].first = Math.max(0, this.stats[srv].first - 1);
      this.emit({ type: 'call', what: 'let', server: srv });
      this._between(1.5, () => this._enterPreServe(), true);
    }
    _endPoint(winner, reason) {
      const b = this.ball;
      if (!b.live) return;
      b.live = false;
      if (this.practice) { // the coach's ball left alone is a miss; a feed that went astray does not count
        if (b.lastHitter === 1) this._rep(false, reason === 'winner' ? 'miss' : 'feed', reason === 'winner'); else this._rep(winner === 0, reason);
        return;
      }
      const st = this.stats, lost = this.players[1 - winner], srv = this.score.server, sp = this.players[srv];
      if ((reason === 'out' || reason === 'net') && lost.lastWing && b.lastHitter === lost.id) this.players[winner].ai.seen[lost.lastWing][1]++; // an error off that wing
      if (sp.L && sp.ai.sdir && reason !== 'df') { const r = sp.ai.srv[sp.ai.sdir]; r[0]++; if (winner === srv && this.rallyHits <= 2) r[1]++; } // a serve there that did not come back
      if (reason === 'ace') { st[winner].aces++; st[winner].winners++; }
      else if (reason === 'winner') st[winner].winners++;
      else { st[1 - winner].errors++; if (!((this.players[1 - winner].press || 0) > 0.55)) st[1 - winner].unforced++; } // an error made under no pressure is the player's own
      this._award(winner, reason);
    }
    _award(winner, reason) {
      this.stats[winner].points++;
      if (this.rallyHits > this.longest) this.longest = this.rallyHits;
      if (this.bpFor === winner) this.stats[winner].bpWon++;
      this.bpFor = -1;
      const res = this.score.point(winner), g = this.score.games;
      this.serveNum = 1;
      // a sit-down after every odd game and at the end of a set: the legs come back a little
      const change = res.game && !res.match && (res.set || (g[0] + g[1]) % 2 === 1);
      if (change) for (const p of this.players) { p.enMax = Math.min(1, p.enMax + 0.05); p.en = p.enMax; }
      this.emit({ type: 'point', winner, reason, rally: this.rallyHits, res, change, eye: reason === 'net' || reason === 'time' ? null : this._eye() });
      if (res.match) this._between(2.8, () => { this.state = 'over'; this.emit({ type: 'over', winner }); }, false);
      else { this._setupPoint(); this._between(change ? 6.2 : res.game ? 3.0 : 2.3, () => this._enterPreServe(), true); }
      this._react(winner, reason, res);
    }

    // A close call, for the replay graphic: only where the ball came down on the right side of the net and within 12 cm of the line that decided it.
    _eye() {
      const L = this.lastLand; if (!L || L.y * -L.side <= 0) return null;
      const k = lineCall(L.x, L.y, L.serve, L.box);
      return Math.abs(k.m) <= 0.12 ? { m: k.m, line: k.line, x: L.x, y: L.y } : null;
    }
    // The server ran out of time: a warning the first time, after that the first serve is lost (or the point, on a second serve).
    _timeViolation() {
      const srv = this.score.server;
      if (!this.warned[srv]) { this.warned[srv] = true; this.st = 0; this.emit({ type: 'call', what: 'time', warning: true, server: srv }); return; }
      this.emit({ type: 'call', what: 'time', warning: false, server: srv, second: this.serveNum === 2 });
      if (this.serveNum === 1) { this.serveNum = 2; this._between(1.6, () => this._enterPreServe(), false); }
      else { this.lastLand = null; this._award(1 - srv, 'time'); }
    }
    // How the two of them take the point: a fist for a big one won, a dropped head for one given away.
    _react(winner, reason, res) {
      const W = this.players[winner], Lo = this.players[1 - winner], earned = reason === 'winner' || reason === 'ace', pick = (this.stats[0].points * 7 + this.stats[1].points * 5 + this.rallyHits * 3) % 5;
      if (res.match || res.set || res.game || (earned && (this.stake > 0 || this.rallyHits >= 8 || pick < 2))) { W.anim.kind = 'cheer'; W.anim.until = this.time + (res.match ? 6 : res.game ? 1.6 : 1.1); }
      if (!earned && (res.game || pick >= 2)) { Lo.anim.kind = 'rue'; Lo.anim.until = this.time + 1.3; }
    }

    /* --- practice --- */
    // One repetition is over: count it, say how it went, and set up the next.
    _rep(ok, reason, counted) {
      const d = this.drill, b = this.ball, serve = this.practice === 'serve';
      b.live = false;
      if (counted !== false) { d.n++; if (ok) { d.ok++; d.streak++; if (d.streak > d.best) d.best = d.streak; } else d.streak = 0; }
      this.emit({ type: 'rep', ok, reason, counted: counted !== false, land: this.lastLand || null, serve, kmh: serve ? this.lastServe : 0, n: d.n, hits: d.ok, streak: d.streak, best: d.best });
      this.serveNum = 1;
      if (serve) this._setupPoint();
      this._between(serve ? 1.7 : ok ? 0.8 : 1.1, () => this._next(), serve);
    }
    _next() { if (this.practice === 'serve') this._enterPreServe(); else this._enterFeed(); }
    _enterFeed() {
      this.state = 'feed'; this.st = 0; this.rallyHits = 0; this.walk = false;
      this.feedAt = this.drill.fed ? 0.9 : 2.6; // time to read the first hint
      for (const p of this.players) {
        p.ready = null; p.rooted = false; p.charge = 0; p.sw = null; p.set = false; p.ai.plan = null; p.ai.rush = false;
        if (p.anim.kind !== 'swing') p.anim.kind = 'idle';
        p.en = Math.min(p.enMax, p.en + 0.3);
      }
      Object.assign(this.ball, mkBall()); this.ball.holder = 1;
      this.emit({ type: 'feedReady', n: this.drill.fed });
    }
    // The coach stands on the far baseline and feeds; where and how depends on the drill.
    _coach(p) {
      this._goto(p, 0, p.side * 12.3, 0.6);
      if (this.state === 'feed' && this.st >= this.feedAt && Math.abs(p.x) < 0.6) this._feed(p);
    }
    _feed(c) {
      const me = this.players[0], b = this.ball, k = this.practice, s = me.side, n = this.drill.fed++, fh = -s * me.hand; // fh: which way the person's forehand lies
      let x, depth = 9.3 + rnd() * 1.9, v = 23 + rnd() * 4, top = 1700 + rnd() * 900, clear = 0.7, kind = 'top';
      if (k === 'fh') x = fh * (1.0 + rnd() * 2.0);
      else if (k === 'bh') x = -fh * (1.0 + rnd() * 2.0);
      else if (k === 'run') { x = (n % 2 ? 1 : -1) * (2.5 + rnd()); v = 22 + rnd() * 3; }
      else if (k === 'net') { // at volley height as it passes someone standing in
        x = (rnd() * 2 - 1) * 2.2; depth = 8.5 + rnd() * 2; v = 19 + rnd() * 4; top = 600 + rnd() * 600; clear = 0.45 + rnd() * 0.5;
        if (rnd() < 0.15) { kind = 'lob'; top = 1200; clear = 2.2; depth = 9; } // and now and then one over the head
      } else { // a bit of everything: pace, height, depth and spin all change
        x = (rnd() * 2 - 1) * 3.3; const r = rnd();
        if (r < 0.2) { kind = 'slice'; v = 19 + rnd() * 3; top = -2300; clear = 0.3; }
        else if (r < 0.4) { v = 20 + rnd() * 2; top = 3000; clear = 1.5; depth = 10.2 + rnd(); }
        else if (r < 0.55) { depth = 6.8 + rnd() * 1.4; v = 19 + rnd() * 2; }
        else if (r < 0.7) v = 28 + rnd() * 3;
      }
      const an = c.anim; an.kind = 'swing'; an.dur = 0.5; an.t = 0.24; an.wing = 'fh'; an.side = 1; an.sub = kind === 'slice' ? 'slf' : 'fh';
      b.mode = 'play'; b.x = c.x + c.hand * 0.75; b.y = c.y - c.side * 0.4; b.z = 0.95; b.vx = b.vy = b.vz = 0;
      this.state = 'rally'; this.st = 0;
      this._hit(1, kind, x, s * depth, v, top, 0, { clear });
    }

    /* --- strokes --- */
    _canHit(p) { const b = this.ball; return b.mode === 'play' && b.live && b.lastHitter === 1 - p.id && b.bounces < 2; }
    // Where a point is from the player's body: [side, front] in metres, side > 0 on the racket side, front > 0 towards the net.
    // For someone playing over a network the body is a little ahead of the position held here, by the delay of their input.
    _rel(p, x, y) { return [(x - p.x - p.vx * p.lead) * p.hand, (y - p.y - p.vy * p.lead) * -p.side]; }
    // Can a ball there, closing at vf m/s, be met, and how cleanly? null when it is out of reach or the swing is too far off in
    // time. Otherwise the wing and its faults, each from 0 (none) to 1: stretch (far from the body), jam (too close), early, late,
    // low and high (below or above the strike zone).
    _contact(type, side, front, z, vf) {
      const B = BODY;
      if (z > B.jump) return null;
      const oh = z > 2.0, wing = oh ? 'oh' : side >= 0 ? 'fh' : 'bh', g = wing === 'fh' ? B.fh : type === 'slice' ? B.sl : B.bh;
      const te = ((oh ? 0.3 : g.front) - front) / Math.max(4, vf), a = Math.abs(te); // seconds after (+) or before (-) the ideal moment
      if (a > B.miss) return null;
      const tim = clamp((a - B.clean) / (B.off - B.clean), 0, 1), early = te < 0 ? tim : 0, late = te > 0 ? tim : 0;
      if (oh) { const d = Math.abs(side - 0.25); return d > 1.25 ? null : { wing, stretch: clamp((d - 0.5) / 0.75, 0, 1), jam: 0, early, late, low: 0, high: 0, jump: clamp((z - 2.55) / (B.jump - 2.55), 0, 1) }; } // above about 2.5 m the feet leave the ground
      const s = Math.abs(side);
      if (s > g.max) return null;
      // between knee and chest is the strike zone: a ball down at the ankles has to be dug out, one up by the shoulder cannot be hit through
      return { wing, stretch: s > g.side ? (s - g.side) / (g.max - g.side) : 0, jam: s < B.jam ? 1 - s / B.jam : 0, early, late,
        low: clamp((0.6 - z) / 0.45, 0, 1), high: clamp((z - 1.3) / 0.7, 0, 1) };
    }
    // When the ball next comes through the player's hitting line if they stay where they are: seconds from now (t), where it will
    // be, how often it will have bounced (n), how far to the side (side) and how fast it is closing (vf). null if it never does.
    _eta(p, type) {
      const b = this.ball, path = b.path;
      if (!this._canHit(p) || !path || !path.length) return null;
      const now = this.time - b.pathAt, s = p.side, px = p.x + p.vx * p.lead, py = p.y + p.vy * p.lead, i0 = Math.max(0, Math.floor(now * 60) - 1);
      let gf = BODY.fh.front, res = null;
      for (let pass = 0; pass < 2; pass++) {
        let pf = (b.y - py) * -s, pt = now, lx = b.x, lz = b.z, ln = b.bounces;
        res = null;
        for (let i = i0; i < path.length; i++) {
          const c = path[i];
          if (c.t <= now) continue;
          const f = (c.y - py) * -s;
          if (pf > gf && f <= gf) {
            const u = (pf - gf) / (pf - f), x = lx + (c.x - lx) * u;
            res = { t: pt + (c.t - pt) * u - now, x, y: py - s * gf, z: lz + (c.z - lz) * u, n: u > 0.5 ? c.n : ln, side: (x - px) * p.hand, vf: (pf - f) / Math.max(1e-3, c.t - pt) };
            break;
          }
          pf = f; pt = c.t; lx = c.x; lz = c.z; ln = c.n;
        }
        if (!res) return null;
        const g = res.z > 2.0 ? 0.3 : res.side >= 0 ? BODY.fh.front : type === 'slice' ? BODY.sl.front : BODY.bh.front;
        if (Math.abs(g - gf) < 0.01) break;
        gf = g;
      }
      return res;
    }
    // type: top | slice | lob. ax, ay in -1..1 pick the target (across the court, short to deep). q says how the ball was met.
    // The last resort against a lob: running back with the ball already past and dropping, a flick between the legs with the back
    // to the net. A person gets it by having a button pressed while chasing; the CPU tries it more or less often by its level.
    // It is a low-percentage shot: slower than a normal stroke and twice as wild.
    // Has the ball gone over this player's head, out of reach, or already gone by? Then the only way to it is to turn and run.
    _lobbed(p) {
      const b = this.ball, s = p.side, path = b.path;
      if (b.mode !== 'play' || !b.live || b.lastHitter === p.id || b.bounces > 1) return false;
      const f = (b.y - p.y) * -s;                       // how far the ball is on the net side of the body
      if (b.bounces === 1) return f < 0.6;
      if (f <= 0) return true;
      if (!path || !b.land || (b.land.y - p.y) * -s > -1) return false;
      const now = this.time - b.pathAt;
      for (let i = Math.max(0, Math.floor(now * 60) - 1); i < path.length; i++) { const c = path[i]; if (c.t > now && (c.y - p.y) * -s <= 0) return c.n === 0 && c.z > BODY.high - 0.2; }
      return false;
    }
    _tweenerChance(p) {
      const b = this.ball, s = p.side;
      if (!this._canHit(p) || b.bounces !== 1 || p.cool > 0) return false;
      const f = (b.y - p.y) * -s; // how far the ball is on the net side of the body; negative: it has gone by
      if (!(f < 0.2 && f > -1.1 && Math.abs(b.x - p.x) < 0.55 && b.z > 0.1 && b.z < 1 && p.vy * s > 1.8 && Math.abs(p.y) > 6)) return false;
      if (p.human) return !!(p.queued || p.down || p.ready);
      if (p.ai.twFor !== this.rallyHits) { p.ai.twFor = this.rallyHits; p.ai.tw = rnd() < (p.L.key === 'champ' ? 0.85 : p.L.key === 'pro' ? 0.5 : 0.15); }
      return p.ai.tw;
    }
    _tweener(p, type) {
      const want = type || (p.human ? p.queued || p.down || (p.ready && p.ready.type) : rnd() < 0.5 ? 'lob' : 'top');
      const ax = p.human ? (p.aim ? -p.side * p.aim.x : 0) : (rnd() - 0.5) * 1.2;
      p.ready = null; p.queued = null; p.set = false; p.charge = 0; p.anim.kind = 'idle'; p.anim.cx = 0; p.anim.cz = this.ball.z;
      this._strike(p, want === 'lob' ? 'lob' : 'top', ax, 0.35, 0, 3, 0.72, false, { stretch: 0, early: 0, late: 0, jam: 0, high: 0, low: 0.5, wing: 'tw' }, 0);
      p.cool = 0.4; p.stag = 0.3; p.dash = 0; p.turn = false; p.aim = null;
    }
    _strike(p, type, ax, ay, charge, err, pace, flub, q, loose) {
      const b = this.ball, s = p.side, an = p.anim;
      if (p.human) err *= 1 + TUNE.nerve * (p.C ? p.C.nerve : 1) * this.stake / 3; // the big points are tight for a person too (the CPU's nerve is in its own err)
      const stretch = q.stretch, timing = Math.max(q.early, q.late);
      if (stretch > 0.3) p.stag = 0.1 + 0.3 * stretch; // thrown off balance by the reach: a moment before the feet are back under the body
      // how hard this ball was to play: reaching, jammed, on the run, or simply coming fast (a serve always counts)
      p.press = Math.max(q.stretch || 0, q.jam || 0, clamp((Math.hypot(p.vx, p.vy) - 1.5) / 3.5, 0, 1), clamp((Math.hypot(b.vx, b.vy, b.vz) - 20) / 14, 0, 1), b.isServe ? 0.6 : 0);
      p.lastWing = q.wing === 'fh' || q.wing === 'bh' ? q.wing : ''; if (p.lastWing) this.players[1 - p.id].ai.seen[p.lastWing][0]++; // the other side is watching
      const run = Math.min(1, Math.hypot(p.vx, p.vy) / p.speed), runX = q.wing === 'tw' ? 0 : run; // the shot between the legs is made on the run: its own odds already allow for that
      // Returning serve: the faster the serve was struck, the less time there is and the harder it is to time. A big first serve is
      // often not put back at all; a kicked second serve is close to an ordinary ball.
      const ret = b.isServe ? clamp(((this.lastServe || 0) - TUNE.retFrom) / TUNE.retSpan, 0, 1) : 0;
      const fromNet = Math.abs(p.y);
      let kind = type;
      if (q.wing === 'oh' && type !== 'lob' && fromNet < 10) kind = 'smash';
      else if (type === 'top' && b.bounces === 0 && fromNet < 6.5) kind = 'volley';
      ax = clamp(ax, -1, 1); ay = clamp(ay, -1, 1);
      const short = Math.max(0, -ay);
      const aim = aimPoint(kind, ax, ay);
      let tx = aim.x, depth = aim.depth, v, top, clear, wild = 1;
      switch (kind) { // pace in m/s as it leaves the strings at full swing, spin in rpm, and the room it is given over the net
        case 'flat': v = 35; top = 900; clear = 0.2; wild = 1.35; break;   // hard and low: the least margin
        case 'slice': v = lerp(24, 15, short); top = -lerp(2600, 3000, short); clear = 0.18; break;
        case 'lob': v = 22; top = 1400; clear = 2.2; break;
        case 'smash': depth = 7.6 + 2.2 * ay; v = 40; top = 500; clear = 0.25; break;
        case 'volley': depth = 8.0 + (ay > 0 ? 2.2 * ay : 4.2 * ay); v = 23; top = -900; clear = 0.2; break;
        default: v = 31; top = 2700; clear = 0.5;                          // topspin: over the net with room to spare, then down
      }
      const low = (q.low || 0) * (type === 'slice' || type === 'lob' ? 0.35 : 1), high = q.high || 0; // a slice is made for the low ball
      const jump = q.jump || 0;        // how far off the ground an overhead is met: the higher, the less there is behind it and the less sure it is
      let power = 1, full = false;
      if (kind !== 'lob') { // a stretched, cramped or late swing has less behind it, and so do a ball out of the strike zone, the two-handed backhand and a tired arm
        power = (0.85 + 0.27 * charge) * (1 - 0.22 * stretch) * (1 - 0.3 * q.jam) * (1 - 0.2 * q.late) * (1 - 0.18 * high - 0.12 * low) * (1 - 0.1 * jump * jump) * (1 - TUNE.retPow * ret) * (1 - TUNE.runPow * runX) * (q.wing === 'bh' ? 0.94 : 1) * (0.94 + 0.06 * p.en);
        if (charge >= 0.98 && !stretch && !q.jam && timing < 0.3 && high + low < 0.3 && (kind === 'top' || kind === 'flat' || kind === 'volley')) { power *= 1.05; full = true; }
      }
      const C = p.C, vol = kind === 'volley' || kind === 'smash', ce = C ? (vol ? C.verr : C.err) : 1; // the character's hand: harder or softer, steadier or wilder
      v *= power * pace * (C ? (vol ? C.vpace : C.pace) : 1);
      if (kind === 'top' || kind === 'flat') top *= 0.8 + 0.3 * charge;
      // scatter grows when the ball is met off the sweet spot (stretched, jammed, early, late, too low or too high), on the run,
      // rushed, tired, or when the ball arrives spinning hard; it shrinks with a set-up swing. loose is the same thing for a CPU
      // player whose feet are always right.
      const rush = clamp((Math.hypot(b.vx, b.vy) - 11) / 9, 0, 1); // a fast incoming ball is harder to control
      const off = Math.max(stretch, 0.85 * q.jam, 0.9 * timing, 0.7 * high, 0.65 * low, 0.75 * jump, loose || 0);
      const sig = Math.max(0.1, (0.2 + 0.85 * off * off + 0.22 * run + TUNE.runSig * runX * runX + (0.3 + TUNE.rushSig) * rush + TUNE.retSig * ret - 0.1 * charge + 0.12 * (1 - p.en) + 0.1 * Math.min(1, Math.abs(topspin(b)) / 4000)) * err * ce);
      tx += gauss() * sig * (kind === 'flat' ? 1.15 : 1); depth += gauss() * sig * 1.25 * wild;
      // met early the ball is pulled across the body, met late it is pushed out the other way
      tx += (q.wing === 'bh' ? 1 : -1) * (q.early - q.late) * 1.7 * p.hand;
      const lift = kind === 'top' || kind === 'flat' ? 0.1 * low * low : 0; // a low ball hit hard finds the net
      let netFail = rnd() < ((0.006 + 0.012 * rush + TUNE.retNet * ret * ret + TUNE.runNet * runX * runX + 0.12 * stretch * stretch * stretch + 0.09 * q.late * q.late + 0.07 * q.jam * q.jam + lift) * (kind === 'flat' ? 1.6 : 1)) * err * ce;
      if (flub) { if (rnd() < 0.5) netFail = true; else depth += 2.4 + rnd() * 2; }
      // Off the frame. A ball that was met badly and is already on its way out or into the net is, as often as not, a mishit:
      // it leaves slowly with no spin and sails. Only the look and the sound change: a ball that was going in still goes in.
      const bad = Math.abs(tx) > COURT.halfW + LINE || depth > COURT.halfL + LINE;
      const shank = !flub && p.human && kind !== 'smash' && q.wing !== 'tw' && off > 0.55 && (bad || netFail) && rnd() < TUNE.shank;
      if (shank) { v *= 0.7; top *= 0.3; if (!netFail) { clear += 0.5; depth += depth > COURT.halfL ? 0.8 : 0; tx *= Math.abs(tx) > COURT.halfW ? 1.12 : 1; } }
      if (jump > 0.5 && rnd() < (jump - 0.5) * 0.6 * err * ce) { v *= 0.62; if (rnd() < 0.4) netFail = true; else depth += 2.2 + rnd() * 3; } // at full stretch in the air it comes off the frame now and then
      if (an.kind !== 'swing') { an.kind = 'swing'; an.sub = q.wing === 'oh' ? 'oh' : q.wing; an.wing = q.wing; an.t = BODY.swing / 0.5; an.dur = 0.5; }
      p.cool = 0.3; p.ready = null; p.charge = 0; p.set = false;
      if (jump > 0.3) p.stag = Math.max(p.stag, 0.12 + 0.2 * jump); // coming down again
      p.en = Math.max(0, p.en - (0.006 + 0.008 * charge + 0.006 * jump) * (C ? C.tire : 1));
      this._hit(p.id, kind, tx, -s * Math.max(1.2, depth), v, top, 0, { clear, netFail, power: full ? 1 : 0, wing: q.wing, tim: q.late - q.early, jam: q.jam, stretch, jump, run, ret, shank: shank || flub });
    }
    // Start the forward swing: contact comes lead seconds from now, wherever the ball is by then. o carries what a CPU player
    // decided as it swung; a person's aim is read off the stick at contact.
    _swing(p, type, lead, o) {
      const an = p.anim, b = this.ball;
      lead = clamp(lead, 0.02, BODY.swing);
      p.sw = Object.assign({ type, at: this.time + lead, charge: p.charge }, o);
      an.pw = type === 'slice' || type === 'lob' ? 0 : clamp(p.sw.charge || 0, 0, 1); // how much of the legs goes into it
      const ec = this._eta(p, type); an.cz = ec ? ec.z : null; an.cx = ec ? ec.side * p.hand : 0; // where the ball will be met, for the racket to go to
      const wing = o && o.oh ? 'oh' : (o && o.wing) || (this._rel(p, b.x, b.y)[0] >= 0 ? 'fh' : 'bh');
      const volley = type === 'top' && b.bounces === 0 && Math.abs(p.y) < 6.5;
      an.kind = 'swing'; an.dur = 0.5; an.t = (BODY.swing - lead) / an.dur; an.wing = wing; an.side = wing === 'bh' ? -1 : 1;
      an.sub = wing === 'oh' ? 'oh' : type === 'slice' ? (wing === 'fh' ? 'slf' : 'slb') : volley ? (wing === 'fh' ? 'vf' : 'vb') : wing;
      // Still turned round and sprinting when a low ball comes within reach: there is no time to get round it, so it is played
      // between the legs.
      if (p.turn && p.vy * p.side > 2.5 && ec && ec.z < 1 && (ec.n >= 1 || ec.z < 0.35) && Math.abs(ec.side) < 0.8 && wing !== 'oh') { p.sw.tw = true; an.sub = 'tw'; an.cx = 0; }
      p.ready = null; p.wing = wing;
    }
    _swingStep(p) {
      const w = p.sw;
      if (!w || this.time < w.at) return;
      p.sw = null;
      const b = this.ball, hu = p.human;
      if (this.state !== 'rally' || !this._canHit(p) || b.y * p.side <= 0.1 || (b.isServe && b.bounces < 1)) { this._miss(p); return; }
      const r = this._rel(p, b.x, b.y);
      if (w.tw) { if (Math.abs(r[0]) < 1 && r[1] > -1.3 && r[1] < 0.6 && b.z < 1.4) { this._tweener(p, w.type); return; } p.anim.sub = p.wing; } // not past the body after all: an ordinary stroke
      const q = this._contact(w.type, r[0], r[1], b.z, b.vy * p.side);
      if (!q) { this._miss(p); return; }
      const aim = p.aim || p.in; p.aim = null;
      this._strike(p, w.type, hu ? -p.side * aim.x : w.ax, hu ? aim.y : w.ay, w.charge, hu ? 1 : w.err, hu ? 1 : w.pace, !hu && !!w.flub, q, hu ? 0 : w.loose);
    }
    _miss(p) { p.cool = 0.35; p.set = false; p.charge = 0; p.aim = null; this.emit({ type: 'whiff', pid: p.id }); } // swung, and met nothing
    _whiff(p) {
      if (p.cool > 0 || p.sw) return;
      const an = p.anim; an.kind = 'swing'; an.sub = 'fh'; an.wing = 'fh'; an.side = 1; an.t = 0; an.dur = 0.45; p.cool = 0.4;
      this.emit({ type: 'whiff', pid: p.id });
    }
    // A shot button goes down. In a rally that takes the racket back. With easy timing the swing then goes off by itself as the
    // ball arrives; with real timing it starts when the button is let go (release). lag (seconds) is how late the press arrives
    // from a player on the other end of a network link.
    press(pid, type, lag) {
      const p = this.players[pid], st = this.state;
      if (!p.human) return;
      lag = lag > 0 ? lag : 0;
      p.down = type;
      if (st !== 'toss') p.aim = null; // a new press is a new aim (the toss keeps the one it was given, for the serve)
      if (st === 'feed' || (this.practice && this.practice !== 'serve' && st === 'between')) { p.queued = type; return; } // racket back before the feed
      const srv = this.score.server === pid;
      if (st === 'preServe') { if (srv) { if (this.st > 0.45) this._startToss(p); } else p.queued = type; return; }
      if (st === 'toss') {
        if (!srv) p.queued = type;
        else if (this.st > 0.18 && !p.sv) {
          const off = Math.abs(this.st - lag - this.tossIdeal);
          const aim = p.aim || p.in; p.aim = null;
          this._serveSwing(p, -p.side * aim.x, 1 - clamp((off - 0.045) / 0.3, 0, 1), type);
        }
        return;
      }
      if (st === 'rally') {
        if (p.sw) return;
        if (!this._canHit(p)) { if (this.ball.live && this.ball.lastHitter === pid) p.queued = type; else this._whiff(p); return; }
        if (p.ready) p.ready.type = type; else { p.ready = { type, t: 0 }; p.charge = 0; }
        return;
      }
      if (st === 'between') this._whiff(p);
    }
    // The button comes up. With real timing this is the swing: contact follows BODY.swing seconds later.
    release(pid) {
      const p = this.players[pid];
      if (!p || !p.human) return;
      p.down = null;
      if (p.auto || this.state !== 'rally') return;
      if (!p.ready) { p.queued = null; return; }
      const e = this._eta(p, p.ready.type);
      if (e && e.t < 0.6) this._swing(p, p.ready.type, BODY.swing, { oh: e.z > 2.0, wing: e.side >= 0 ? 'fh' : 'bh' });
      else { p.ready = null; p.charge = 0; p.set = false; if (p.anim.kind === 'ready') p.anim.kind = 'idle'; } // let go with the ball far away: the racket comes down
    }
    // Racket back and waiting. As the ball comes within a few steps the player sets up: the feet shuffle so that it arrives beside
    // the body, on the forehand if it is coming at them (the stick then only aims), and power builds while they are still.
    _humanReady(p, dt) {
      const r = p.ready, an = p.anim, b = this.ball;
      p.set = false; p.adj = 0;
      if (!r) return;
      if (!this._canHit(p)) { p.ready = null; p.charge = 0; if (an.kind === 'ready') an.kind = 'idle'; return; }
      r.t += dt;
      const e = this._eta(p, r.type);
      if (e) r.at = this.time + e.t;
      if (e && e.t < 0.9 && e.z < BODY.jump && (e.n >= 1 || (!b.isServe && Math.abs(p.y) < 7))) { // off the bounce, or a volley near the net
        const oh = e.z > 2.0, wing = oh || e.side > -0.2 ? 'fh' : 'bh', g = wing === 'fh' ? BODY.fh : r.type === 'slice' ? BODY.sl : BODY.bh;
        const need = e.side - (oh ? 0.25 : (wing === 'fh' ? 1 : -1) * g.side * 0.9);
        if (Math.abs(need) < 1.8) { p.set = true; p.adj = need; p.wing = wing; }
        if (p.auto && e.t <= BODY.swing) { this._swing(p, r.type, e.t, { oh, wing: e.side >= 0 ? 'fh' : 'bh' }); return; }
      }
      // real timing and the button still down as the ball goes by: a late stab at it
      if (!p.auto && r.at && this.time > r.at + 0.07 && (!e || e.t > 0.5)) { this._swing(p, r.type, 0.02, {}); return; }
      if (r.t > 3) { p.ready = null; p.charge = 0; an.kind = 'idle'; return; }
      const run = Math.min(1, Math.hypot(p.vx, p.vy) / p.speed * 1.5);
      p.charge = Math.min(1, p.charge + dt * (1 - run) / 0.7);
      if (an.kind !== 'swing') { // turned to the side the ball will be on (not where it is now), and not changing its mind over a ball at the body
        const sd = e ? e.side : this._rel(p, b.x, b.y)[0];
        if (an.kind !== 'ready' || p.set || Math.abs(sd) > 0.2) an.side = (p.set ? p.wing !== 'bh' : sd >= 0) ? 1 : -1;
        an.kind = 'ready'; an.wing = an.side > 0 ? 'fh' : 'bh'; an.rt = r.type;
      }
      if (an.kind === 'ready') { an.eta = e ? e.t : 1; an.cz = e ? e.z : null; }
    }

    /* --- CPU --- */
    _goto(p, x, y, mul) {
      const dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy);
      if (d < 0.07) return;
      const m = Math.min(1, d / 0.8) * mul;
      p.ai.ix = dx / d * m; p.ai.iy = dy / d * m;
    }
    // Roughly how long it takes to run d metres from a standing start.
    _travel(p, d) {
      const s = p.speed * (0.82 + 0.18 * p.en), a = p.acc * 1.15, d1 = s * s / (2 * a);
      return d <= d1 ? Math.sqrt(2 * d / a) : s / a + (d - d1) / s;
    }
    // Where to wait for the reply: on the line that halves what the opponent can reach from where the ball is going (their
    // sharpest cross-court angle on one side, down the line on the other), not on the centre mark.
    _cover(p) {
      const b = this.ball, s = p.side, land = b.land, ry = s * 12.5;
      if (!land || !b.live) return [0, ry];
      const ox = clamp(land.x + b.vx / Math.max(4, Math.abs(b.vy)) * 2, -6, 6), oy = land.y - s * 2, w = Math.abs(ox) < 0.5 ? 0 : Math.sign(ox);
      const ax = w ? -w * COURT.halfW : -COURT.halfW, ay = w ? s * 8.4 : s * COURT.halfL, bx = w ? w * COURT.halfW : COURT.halfW, by = s * COURT.halfL;
      const la = Math.hypot(ax - ox, ay - oy), lb = Math.hypot(bx - ox, by - oy);
      const ux = (ax - ox) / la + (bx - ox) / lb, uy = (ay - oy) / la + (by - oy) / lb;
      return [clamp(ox + ux * (ry - oy) / uy, -2.6, 2.6), ry];
    }
    _ai(p, dt) {
      const a = p.ai, b = this.ball, s = p.side, L = p.L, st = this.state, srv = this.score.server === p.id;
      a.ix = a.iy = 0;
      if (this.practice) { // a coach, not an opponent: feeds, or stands in to receive and lets the serve go
        if (this.practice !== 'serve') this._coach(p); else if (st === 'preServe') this._goto(p, this.pos[p.id].x, this.pos[p.id].y, 1);
        return;
      }
      if (st === 'preServe') {
        if (srv) { if (this.st > a.wait) this._startToss(p); }
        else { const r = this._recvSpot(); this._goto(p, r.x, r.y, 1); } // and moves across as the server moves along the baseline
        return;
      }
      if (st === 'toss') { if (srv && this.st >= this.tossIdeal + a.jit) this._serveSwing(p, a.sax, a.sq, a.sk); return; }
      if (st !== 'rally' || p.sw) return; // through the swing the feet stay where they are
      if (!this._canHit(p)) { // its own shot is in the air: finish the stroke, then cover the reply
        if (p.anim.kind === 'ready') p.anim.kind = 'idle';
        if (a.hold > 0) { a.hold -= dt * (a.rush ? 2.5 : 1); return; } // someone coming in does not stand and admire the shot
        const atNet = b.live && b.land && b.land.in && (a.rush || Math.abs(p.y) < 6), c = this._cover(p); // coming in behind the shot, or already there
        this._goto(p, clamp(c[0] + a.lean, -2.8, 2.8), atNet ? s * 3.8 : c[1], L.rec);
        return;
      }
      a.still = Math.hypot(p.vx, p.vy) < 1.2 ? (a.still || 0) + dt : 0;
      if (a.react > 0) { a.react -= dt; return; }
      if (!a.plan) { a.plan = this._plan(p); a.tj = gauss() * L.tim; if (!a.plan.volley && Math.abs(a.plan.y) > Math.abs(p.y) + 1.2) a.rush = false; } // driven back by a lob: the rush is over
      const pl = a.plan;
      if (pl.late && p.turn && this._lobbed(p)) { // no getting round it in time: the bolder ones run on after it for a shot between the legs
        const bl = this.ball;
        if (a.twFor !== this.rallyHits) { a.twFor = this.rallyHits; a.tw = rnd() < (L.key === 'champ' ? 0.85 : L.key === 'pro' ? 0.5 : 0.15); }
        if (a.tw) { this._goto(p, bl.bounces || !bl.land ? bl.x : bl.land.x, p.side * AREA.back, 1); return; }
      }
      this._goto(p, pl.x, pl.y, 1);
      if (pl.leave || p.cool > 0) return;
      const e = this._eta(p, 'top'), an = p.anim;
      if (e && e.t < 0.7 && an.kind !== 'swing') { an.kind = 'ready'; an.side = e.side >= 0 ? 1 : -1; an.wing = an.side > 0 ? 'fh' : 'bh'; an.rt = 'top'; } // racket back in good time
      if (an.kind === 'ready') { an.eta = e ? e.t : 1; an.cz = e ? e.z : null; }
      if (e && e.z < (L.key === 'rookie' ? BODY.high : BODY.jump) && (e.n >= 1 || pl.volley) && e.t <= BODY.swing - a.tj) this._aiSwing(p, e, a.tj);
    }
    // Choose where to meet the ball along its trace, and on which wing: the spot that asks for the least running at a comfortable
    // height, or failing that the one it gets closest to in time. It stands beside the ball, not on it.
    _plan(p) {
      const s = p.side, b = this.ball, land = b.land, now = this.time - b.pathAt;
      const fwd = !!p.L && (p.ai.rush || Math.abs(p.y) < 6.5); // coming in, or already up: take it in the air
      const mayVolley = !b.isServe && !!land && land.in && Math.abs(p.y) < (fwd ? 11.2 : 7.5);
      let best = null, bestScore = 1e9, late = null, lateBy = 1e9;
      for (const c of b.path) {
        const t = c.t - now;
        if (t <= 0 || c.n >= 2 || c.y * s < 0.6 || c.z > (c.n === 0 && fwd && p.L.key !== 'rookie' ? 3.3 : 2.6) || c.z < 0.25) continue; // up at the net the better players will jump for it
        if (c.n === 0 && !mayVolley) continue;
        if (Math.abs(c.x) > AREA.x + 0.8 || Math.abs(c.y) > AREA.back + 0.2) continue;
        for (let w = 0; w < 2; w++) { // forehand first; the backhand when that is the shorter way
          const g = w ? BODY.bh : BODY.fh, tx = c.x - p.hand * (w ? -1 : 1) * g.side * 0.9, ty = c.y + s * g.front;
          const dist = Math.hypot(tx - p.x, ty - p.y), slack = t - BODY.swing - this._travel(p, Math.max(0, dist - 0.25));
          if (slack >= 0) {
            const score = dist * 0.6 + Math.abs(c.z - 0.95) * 1.2 + Math.max(0, Math.abs(c.y) - 13.2) * 2.5 + (c.n === 0 ? (fwd ? -0.9 : 1.5) : fwd ? 1.2 : 0) + (w ? 0.3 : 0);
            if (score < bestScore) { bestScore = score; best = { x: tx, y: ty, volley: c.n === 0, wing: w ? 'bh' : 'fh' }; }
          } else if (-slack < lateBy) { lateBy = -slack; late = { x: tx, y: ty, volley: c.n === 0, wing: w ? 'bh' : 'fh' }; }
        }
      }
      if (!best && late) late.late = true;
      return best || late || { x: p.x, y: p.y, leave: true };
    }
    // The shot is chosen as the swing starts, the way a player reads the point: defend when in trouble, go for it when the
    // opponent is out of position or the ball is short, and otherwise rally cross-court or to the backhand with margin.
    // How it comes off is settled at contact, like anyone's.
    // One way of building the point, chosen as it starts from what the style likes.
    _aiPattern(p) {
      const a = p.ai, pt = this.stats[0].points + this.stats[1].points;
      if (a.patPt === pt && a.pat) return a.pat;
      a.patPt = pt; a.patN = 0; a.patK = 2 + ((rnd() * 3) | 0);
      let r = rnd(), k = 'xdl'; for (const key in p.S.pat) { r -= p.S.pat[key]; if (r <= 0) { k = key; break; } }
      return (a.pat = k);
    }
    // Which of the other player's wings has given more away this match: towards +1 the backhand, -1 the forehand. It takes a few
    // strokes off each wing to tell, and a beginner does not look.
    _aiRead(p) {
      const f = p.ai.seen.fh, b = p.ai.seen.bh;
      if (f[0] < 10 || b[0] < 10) return 0;
      const rf = (f[1] + 1.6) / (f[0] + 20), rb = (b[1] + 1.6) / (b[0] + 20); // error rates, held towards an ordinary 8 % until there is enough to go on
      return clamp((rb - rf) / 0.1, -1, 1) * p.L.read;                        // ten points between the wings: no doubt about it
    }
    // What to tell the player about the opponent: its style, and what it has worked out about them so far.
    scout() {
      const q = this.players[1]; if (!q.L || !q.S) return null;
      const r = this._aiRead(q), sv = q.ai.srv; let to = '', best = 0;
      if (q.L.read > 0) for (const k of ['bh', 'body', 'fh']) if (sv[k][0] >= 4 && sv[k][1] / sv[k][0] > best + 0.001 && sv[k][1] / sv[k][0] >= 0.4) { best = sv[k][1] / sv[k][0]; to = k; }
      return { style: q.S.key, name: q.S.name, plays: q.S.plays, soft: q.S.soft, reads: r > 0.25 ? 'bh' : r < -0.25 ? 'fh' : '', serveTo: to };
    }
    _aiSwing(p, e, tj) {
      const L = p.L, S = p.S, a = p.ai, opp = this.players[1 - p.id];
      const oh = e.z > 2.0, wing = oh ? 'oh' : e.side >= 0 ? 'fh' : 'bh', g = wing === 'bh' ? BODY.bh : BODY.fh, sd = Math.abs(e.side);
      const stretch = oh || sd <= g.side ? 0 : clamp((sd - g.side) / (g.max - g.side), 0, 1); // as it looks from here
      const oppNet = Math.abs(opp.y), mine = Math.abs(p.y), heat = Math.min(1, this.rallyHits / TUNE.heat), set = clamp((a.still || 0) / 0.45, 0, 1);
      const open = Math.abs(opp.x) < 0.8 ? (rnd() < 0.5 ? -1 : 1) : -Math.sign(opp.x); // which side of their court is open
      const outPos = clamp((Math.abs(opp.x) - 1.2) / 2.2, 0, 1) + (Math.abs(opp.vx) > 2.5 && opp.vx * opp.x > 0 ? 0.3 : 0);
      const shortBall = clamp((11.6 - mine) / 2.5, 0, 1); // met well inside the baseline
      const trouble = Math.max(stretch, clamp((mine - 13.2) / 1.5, 0, 1), set < 0.3 ? 0.5 : 0, !oh && e.z > 1.5 ? 0.5 : 0, e.z < 0.45 ? 0.4 : 0);
      const easy = set * (1 - stretch) * clamp((e.z - 0.55) / 0.3, 0, 1) * clamp((1.5 - e.z) / 0.3, 0, 1); // a ball sitting up in the hitting zone with time to set the feet
      const chance = clamp(Math.max(outPos, shortBall, (0.4 + TUNE.agg * L.kill) * easy) * (0.6 + 0.4 * set) - trouble, 0, 1); // the better the player, the less a comfortable ball is merely kept in play
      // The point is built to a pattern (see STYLES), on the wing that has given most away so far.
      const pat = this._aiPattern(p), bhX = opp.hand * opp.side, soft = this._aiRead(p), weakX = soft < 0 ? -bhX : bhX;
      const plus1 = this.score.server === p.id && this.rallyHits === 2 && (shortBall > 0.2 || easy > 0.3 || outPos > 0.3) && trouble < 0.45 && rnd() < S.plus; // the first ball after my serve
      const dtl = pat === 'xdl' && a.patN >= a.patK && trouble < 0.4 && (easy > 0.4 || chance > 0.25); // cross-court long enough: change direction
      let type = 'top', ax, ay, mode;
      if (e.n === 0 && mine < 8.5 && !(oppNet < 5.5)) { // a volley or an overhead: put it away into the open court, or drop it short
        mode = 'volley';
        ax = open * Math.min(1, L.aim + 0.2) * (0.8 + 0.2 * rnd()); ay = oh ? 0.4 + rnd() * 0.4 : 0.25 + rnd() * 0.55;
        if (!oh && e.z < 1.1 && mine < 5 && rnd() < L.drop * 2) { type = 'slice'; ay = -1; }
      } else if (oppNet < 5.5) { // they are at the net: over them or past them
        mode = 'pass';
        if (rnd() < 0.4 + 0.3 * trouble) { type = 'lob'; ay = 0.7; ax = open * 0.5; }
        else { ay = 0.1 + rnd() * 0.3; ax = open * Math.min(1, L.aim + 0.25); }
      } else if (trouble > 0.55) { // defend: high and deep through the middle, or a floated slice
        mode = 'defend';
        type = rnd() < 0.3 * S.slice ? 'slice' : stretch > 0.8 && rnd() < 0.4 ? 'lob' : 'top';
        ax = (rnd() * 2 - 1) * 0.35; ay = 0.65 + rnd() * 0.3;
      } else if (plus1 || dtl || rnd() < chance * (0.55 + 0.6 * S.attack) * (pat === 'wall' ? 0.45 : 1)) { // attack: into the open court, or behind them as they run
        mode = 'attack';
        const side = dtl && !plus1 ? (Math.abs(p.x) > 1 ? Math.sign(p.x) : open) : rnd() < 0.2 && Math.abs(opp.vx) > 2 ? (Math.sign(opp.x) || open) : open;
        ax = side * Math.min(1.06, lerp(L.aim, 1, TUNE.kill * L.kill) * (0.85 + 0.25 * rnd()) + 0.14 * heat); ay = 0.3 + rnd() * 0.6; // going for it: nearer the line the better the player
        if (shortBall > 0.5 && oppNet > 12.4 && rnd() < L.drop * 2 * S.slice) { type = 'slice'; ay = -1; }
        else if (set > 0.7 && rnd() < L.flat * S.flat * 2) type = 'flat';
      } else { // rally: cross-court with margin, or at the backhand
        mode = 'rally'; a.patN++;
        const cross = Math.abs(p.x) > 1 ? -Math.sign(p.x) : (rnd() < 0.5 ? -1 : 1);
        let side, wide = 0.45 + 0.4 * rnd(); ay = 0.45 + rnd() * 0.45 + 0.2 * heat;
        if (pat === 'bh') { side = weakX; wide = 0.55 + 0.3 * rnd() + 0.15 * heat; }             // at one wing, wider as it goes on
        else if (pat === 'swing') { side = open; wide = 0.6 + 0.3 * rnd(); }                      // away from them every time
        else if (pat === 'wall') { side = rnd() < 0.5 ? -1 : 1; wide = 0.3 * rnd(); ay = 0.7 + 0.25 * rnd(); } // deep through the middle
        else side = rnd() < Math.abs(soft) * 0.7 ? weakX : rnd() < S.bh * 0.5 ? bhX : cross;      // cross-court, now and then at the weaker wing
        ax = side * L.aim * wide;
        if (rnd() < L.drop * S.slice) { type = 'slice'; ay = 0.5; }
        else if (easy > 0.8 && rnd() < L.flat * S.flat * 0.5) type = 'flat'; // stepping in on a comfortable ball
      }
      // the approach: a short ball, hit deep to the backhand or the open court, and in behind it
      const comeIn = pat === 'net' ? shortBall > 0.15 || (a.patN >= 2 && easy > 0.5) : shortBall > 0.3 && rnd() < S.net * (mode === 'attack' ? 1.2 : 0.8);
      if ((mode === 'attack' || mode === 'rally') && !(type === 'slice' && ay < 0) && comeIn) {
        a.rush = true; ay = Math.max(ay, 0.6); if (mode === 'rally') ax = (rnd() < 0.6 ? weakX : open) * L.aim * 0.8;
      }
      // where this style comes apart
      const W = S.weak; let wk = 1;
      if (W.bh && wing === 'bh' && mine > 9) wk += W.bh;                              // a backhand from the back of the court
      if (W.low && !oh && e.z < 0.65) wk += W.low;                                    // a ball that stays low
      if (W.feet && mine < 7 && e.z < 0.65) wk += W.feet;                             // at the net, a ball at the feet
      if (W.fwd && (mode === 'volley' || (mine < 9 && e.z < 0.8))) wk += W.fwd;      // dragged up the court
      if (W.pass && mode === 'pass') wk += W.pass;
      if (W.run && (set < 0.5 || Math.hypot(p.vx, p.vy) > 1.5)) wk += W.run;          // made to run for it
      const spot = wk > 1; wk = 1 + (wk - 1) * L.soft; // the better the player, the less the weakness shows
      if (W.long) wk += W.long * heat * L.soft;                                                // a long rally
      // power needs time with the feet set, as it does for a person; nerves cost accuracy on the big points
      const charge = (mode === 'defend' ? 0.4 : 1) * Math.min(1, lerp(L.chg[0], L.chg[1], rnd()) + 0.3 * heat) * clamp((a.still || 0) / 0.5, 0.25, 1);
      const nerve = 1 + L.nerve * this.score.stakes().level / 3;
      const loose = Math.min(1, Math.abs(gauss()) * L.touch);
      this._swing(p, type, e.t + tj, { oh, wing, ax, ay, charge, err: L.err * S.steady * (1 + 0.3 * heat) * nerve * wk, pace: Math.min(0.99, L.pace * S.pace),
        flub: rnd() < L.flub * (1 + 2 * stretch), loose, mode, pat, wk, spot });
    }

    /* --- per-step update --- */
    _player(p, dt) {
      const st = this.state, an = p.anim, srv = this.score.server === p.id;
      p.cool = Math.max(0, p.cool - dt); p.split = Math.max(0, p.split - dt);
      if ((an.kind === 'cheer' || an.kind === 'rue') && this.time >= an.until) an.kind = 'idle';
      if (an.kind === 'trophy') an.load = clamp(this.st / this.tossIdeal, 0, 1); // the knees bend as the toss goes up
      if (an.kind === 'swing') { an.t += dt / an.dur; if (an.t >= 1) { an.kind = 'idle'; an.t = 0; } }
      let ix = 0, iy = 0, mul = 1;
      if (st === 'between' && this.walk && this.st >= 0.9) { // walk to the next serve position
        const t = this.pos[p.id], dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy);
        if (d > 0.08) { const m = Math.min(1, d / 0.7); ix = dx / d * m; iy = dy / d * m; }
        mul = 0.75;
      } else if (p.human) {
        ix = -p.side * p.in.x; iy = -p.side * p.in.y; // own frame to court frame
        const m = Math.hypot(ix, iy); if (m > 1) { ix /= m; iy /= m; }
        if (st === 'preServe' && srv) { iy = 0; mul = 0.55; }
        else if ((st === 'toss' && srv) || st === 'over') ix = iy = 0;
        if (st === 'rally') this._humanReady(p, dt);
        else if (p.ready) { p.ready = null; p.set = false; p.charge = 0; if (an.kind === 'ready') an.kind = 'idle'; }
        if (p.sw) ix = iy = 0;         // planted through the swing
        else if (p.ready && p.set) {   // set up: the stick aims, and the feet shuffle the ball into the hitting zone
          ix = p.hand * clamp(p.adj / 0.45, -1, 1) * (p.auto ? 3.4 : 2.4) / p.speed; iy = 0;
        } else if (p.ready) mul = 0.92;
      } else { this._ai(p, dt); ix = p.ai.ix; iy = p.ai.iy; }
      this._swingStep(p);
      { // Turned round and sprinting: for a ball that has gone over the head a player turns and runs flat out, quicker than any
        // shuffle along the baseline. It builds over half a second of running straight back and is gone when they stop to hit.
        const on = st === 'rally' && !p.sw && !(p.ready && p.set) && iy * p.side > 0.6 && this._lobbed(p);
        p.dash = clamp(p.dash + (on ? dt / 0.5 : -dt / 0.3), 0, 1);
        if (p.dash > 0.55) p.turn = true; else if (st !== 'rally' || p.vy * p.side < 2) p.turn = false; // turned until they pull up
        if (p.dash > 0 && p.human) mul = Math.max(mul, 1) * (1 + 0.22 * p.dash);
      }
      if (st === 'rally' && !p.sw && this._tweenerChance(p)) this._tweener(p);
      if (p.stag > 0) { p.stag -= dt; mul *= 0.4; }
      const v0 = Math.hypot(p.vx, p.vy);
      stepMove(p, ix, iy, mul, dt);
      // on clay a hard stop is a slide
      const v1 = Math.hypot(p.vx, p.vy); p.slide = clamp(p.slide + (this.surf.key === 'clay' && v0 - v1 > 5 * dt && v1 > 1.2 ? dt / 0.08 : -dt / 0.18), 0, 1);
      p.x += p.vx * dt; p.y += p.vy * dt;
      let x0 = -AREA.x, x1 = AREA.x;
      if (srv && (st === 'preServe' || st === 'toss')) { if (serveX(p.side, this.score.deuceSide()) > 0) { x0 = 0.3; x1 = 3.9; } else { x0 = -3.9; x1 = -0.3; } }
      if (p.x < x0) { p.x = x0; p.vx = 0; } else if (p.x > x1) { p.x = x1; p.vx = 0; }
      const y0 = p.side === -1 ? -AREA.back : AREA.net, y1 = p.side === -1 ? -AREA.net : AREA.back;
      if (p.y < y0) { p.y = y0; p.vy = 0; } else if (p.y > y1) { p.y = y1; p.vy = 0; }
      const sp = Math.hypot(p.vx, p.vy);
      p.run += sp * dt * 2.6;
      if (st === 'rally') { const eff = sp / p.speed; p.en = clamp(p.en + (eff > 0.55 ? -0.05 * eff * eff * (p.C ? p.C.tire : 1) : 0.02) * dt, 0, p.enMax); } // sprinting spends energy
    }
    update(dt) {
      this.time += dt; this.st += dt; this.sinceHit += dt;
      for (let i = this.timers.length - 1; i >= 0; i--) {
        const tm = this.timers[i];
        if ((tm.t -= dt) <= 0) { this.timers.splice(i, 1); tm.fn(); }
      }
      const b = this.ball;
      for (const p of this.players) this._player(p, dt);
      if (b.mode === 'held') {
        const p = this.players[b.holder]; b.x = p.x - p.hand * 0.26; b.y = p.y - p.side * 0.05; b.z = 1.0;
        const u = this.st - 0.35; // the server bounces the ball a few times first
        if (this.state === 'preServe' && b.holder === this.score.server && u > 0 && u < 1.92) { b.z = 0.04 + 0.86 * Math.abs(Math.cos((u % 0.48) / 0.48 * Math.PI)); b.x = p.x - p.hand * 0.3; b.y = p.y - p.side * 0.24; }
        if (this.state === 'preServe' && this.st >= SERVE_CLOCK && !this.practice && !this.demo && !this.versus && p.human && b.holder === this.score.server) this._timeViolation();
      }
      else if (b.mode === 'toss') {
        const sp = this.players[this.score.server];
        b.vz -= G * dt; b.z += b.vz * dt;
        if (sp.sv && this.time >= sp.sv.at) { const v = sp.sv; sp.sv = null; this._serveHit(sp, v.ax, v.q, v.type); }
        else if (!sp.sv && b.vz < 0 && b.z < 1.2) this._retoss(sp);
      } else if (!b.gone) {
        const ev = this._ev; ev.length = 0;
        stepBall(b, dt, this.surf, ev);
        for (let i = 0; i < ev.length; i++) this._ballEvent(ev[i]);
      }
      if (this.state === 'rally' && this.sinceHit > 12 && b.live) this._let(); // safety net: never leave a point hanging
    }
  }

  Object.assign(TG, { TUNE, CHARS, STAT_NAMES, charMul, G, COURT, AREA, SURFACES, LEVELS, STYLES, FORMATS, DRILLS, HUMAN, SERVE_CLOCK, LINE, lineCall, BODY, BALL, RPM, stepMove, mkBall, topspin, TOSS, netH, stepBall, launch, aimPoint, Score, Match, clamp, lerp });
})(typeof window !== 'undefined' ? window : globalThis);
