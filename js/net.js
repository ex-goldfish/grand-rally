/* Grand Rally — online play
   Two people find each other by ID through a signalling server (PeerJS) and are then linked browser to
   browser (a WebRTC data channel). The one who sent the challenge is the host: the host runs the real
   match and sends a snapshot of it about thirty times a second; the guest sends stick and button input,
   shows the snapshot from the other end of the court, and fills the gaps between snapshots itself.
   Each message carries the whole latest state, so one that is lost or arrives late does no harm.
   Everything heard from the other side is untrusted: it is read as numbers and known words only, and
   names are shown as text. */
(function (root) {
  'use strict';
  const TG = root.TG, SURFACES = TG.SURFACES, FORMATS = TG.FORMATS, HUMAN = TG.HUMAN, AREA = TG.AREA, TOSS = TG.TOSS, BODY = TG.BODY, G = TG.G;
  const stepBall = TG.stepBall, stepMove = TG.stepMove, mkBall = TG.mkBall, Score = TG.Score, clamp = TG.clamp;
  const PROTO = 3;                 // both sides must speak the same version
  const PREFIX = 'grandrally-';    // keeps these IDs apart from other apps on a shared signalling server
  const LOBBY = PREFIX + 'lobby-0', LOBBY_MAX = 40; // the list of who is online is kept by whichever player holds this ID
  const STATES = ['idle', 'preServe', 'toss', 'rally', 'between', 'over'], KINDS = ['idle', 'ready', 'swing', 'trophy', 'cheer', 'rue'];
  const SUBS = ['fh', 'bh', 'oh', 'slf', 'slb', 'vf', 'vb', 'tw'], SHOTS = ['top', 'slice', 'lob', 'flat'], MODES = ['held', 'toss', 'play'];
  const REASONS = ['out', 'net', 'winner', 'ace', 'df', 'time'], HITS = ['', 'top', 'slice', 'lob', 'flat', 'smash', 'volley', 'serve'];
  const SERVES = ['', 'flat', 'slice', 'kick'], LINES = ['side', 'service', 'centre', 'base'];
  const SIM_KEYS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'wx', 'wy', 'wz', 'acc', 'bounces', 'rolling', 'gone', 'netCord', 'netHit'];
  const STAT_KEYS = ['points', 'winners', 'aces', 'df', 'errors', 'unforced', 'first', 'firstIn', 'maxServe', 'bp', 'bpWon'];
  const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000, r4 = v => Math.round(v * 10000) / 10000;
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d || 0);
  const arr = v => (Array.isArray(v) ? v : []);
  const idx = (list, v) => Math.max(0, list.indexOf(v));
  const other = v => (v === 0 ? 1 : v === 1 ? 0 : -1); // the same player as seen from the other end
  const now = () => (root.performance ? root.performance.now() : Date.now());
  function cleanNick(s) {
    return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').trim().slice(0, 10);
  }
  // An ID: letters and digits of any language and the underscore, two to ten of them. Upper and lower case are the same ID.
  function cleanId(s) {
    let t = String(s == null ? '' : s);
    try { t = t.normalize('NFC'); } catch (e) { /* as typed */ }
    try { t = t.replace(/[^\p{L}\p{N}_]/gu, ''); } catch (e) { t = t.replace(/[^A-Za-z0-9_\uac00-\ud7a3]/g, ''); }
    return t.slice(0, 10);
  }
  const idOk = s => cleanId(s).length >= 2;
  const readChar = v => (typeof v === 'string' && TG.CHARS[v] ? v : 'all'); // the character the other person plays
  const readKit = v => (Array.isArray(v) && v.length === 3 && v.every(x => typeof x === 'string' && x.length <= 12) ? v.slice() : null); // the other player's colours, as three palette names
  const sameId = (a, b) => cleanId(a).toLowerCase() === cleanId(b).toLowerCase();
  // The signalling server takes plain letters and digits only, so the ID goes there as the hex of its bytes.
  function peerId(id) {
    const bytes = new TextEncoder().encode(cleanId(id).toLowerCase());
    let h = '';
    for (const b of bytes) h += (b < 16 ? '0' : '') + b.toString(16);
    return PREFIX + h;
  }
  function fromPeerId(p) {
    p = String(p || '');
    if (p.indexOf(PREFIX) !== 0) return '';
    const h = p.slice(PREFIX.length);
    if (!/^([0-9a-f]{2}){1,40}$/.test(h)) return '';
    const bytes = new Uint8Array(h.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(h.substr(i * 2, 2), 16);
    try { return cleanId(new TextDecoder().decode(bytes)); } catch (e) { return ''; }
  }

  /* ---------- what the host sends ---------- */
  // free: the stick moves this player directly just now, so their own screen may run ahead of the host
  function packPlayer(m, p) {
    const a = p.anim, r = p.ready, st = m.state, srv = m.score.server === p.id;
    const led = (st === 'between' && m.walk && m.st >= 0.9) || st === 'over' || !!p.sw || p.stag > 0 || p.dash > 0 || !!(r && p.set) || (srv && (st === 'preServe' || st === 'toss'));
    return [r3(p.x), r3(p.y), r2(p.vx), r2(p.vy), r2(p.run % 6.2832), idx(KINDS, a.kind), idx(SUBS, a.sub), a.side > 0 ? 1 : -1,
      r3(a.t), r2(a.dur), r ? 1 : p.queued ? 2 : 0, r2(p.charge), led ? 0 : 1, idx(SHOTS, r ? r.type : p.queued || 'top'),
      r2(p.split), r2(a.pw || 0), r2(a.eta === undefined ? 1 : a.eta), idx(SHOTS, a.rt || 'top'), r2(a.cx || 0), a.cz == null ? -1 : r2(a.cz), p.hand > 0 ? 1 : -1, r2(p.en), p.turn ? 1 : 0, r2(p.slide || 0)];
  }
  function packBall(b) {
    const fl = (b.rolling ? 1 : 0) | (b.gone ? 2 : 0) | (b.live ? 4 : 0) | (b.isServe ? 8 : 0) | (b.netCord ? 16 : 0) | (b.netHit ? 32 : 0);
    return [r3(b.x), r3(b.y), r3(b.z), r3(b.vx), r3(b.vy), r3(b.vz), r1(b.wx), r1(b.wy), r1(b.wz), b.bounces, fl, idx(MODES, b.mode), b.holder, b.lastHitter,
      b.power ? 1 : 0, idx(HITS, b.kind), idx(SERVES, b.sk || ''), r4(b.acc || 0)];
  }
  const packEye = e => (e ? [r3(e.m), idx(LINES, e.line), r3(e.x), r3(e.y)] : 0);
  function packEvent(e) {
    switch (e.type) {
      case 'hit': return ['h', e.pid, idx(HITS, e.kind), e.power ? 1 : 0, r2(e.x), r2(e.y), r2(e.z), r1(e.speed || 0), Math.round(e.rpm || 0), r2(e.tim || 0), r2(e.jam || 0), r2(e.stretch || 0), e.wing === 'tw' ? 1 : 0, r2(e.run || 0), r2(e.ret || 0), e.shank ? 1 : 0];
      case 'bounce': return e.silent ? null : ['b', r2(e.x), r2(e.y), r2(e.v), e.line ? 1 : 0];
      case 'net': return ['n', r2(e.x), e.cord ? 1 : 0];
      case 'wall': return ['w'];
      case 'whiff': return ['f', e.pid];
      case 'toss': return ['t', e.pid];
      case 'serve': return ['s', e.pid, r2(e.q), e.kmh, e.second ? 1 : 0, idx(SERVES, e.sk || '')];
      case 'serveReady': return ['R', e.server, e.second ? 1 : 0, e.stakes.level, e.stakes.who, e.tb ? 1 : 0];
      case 'call': return e.what === 'time' ? null : ['c', e.what === 'let' ? 'let' : 'fault', e.why === 'net' ? 'net' : 'out', e.server, packEye(e.eye)];
      case 'point': return ['p', e.winner, idx(REASONS, e.reason), e.rally, e.res.game ? 1 : 0, e.res.set ? 1 : 0, e.res.match ? 1 : 0, e.res.tb ? 1 : 0, e.change ? 1 : 0, packEye(e.eye)];
    }
    return null;
  }
  // The same things as the guest sees them: ends and players swapped.
  function unpackEye(a) {
    if (!Array.isArray(a) || a.length < 4) return null;
    return { m: clamp(num(a[0]), -1, 1), line: LINES[a[1]] || 'base', x: -clamp(num(a[2]), -30, 30), y: -clamp(num(a[3]), -30, 30) };
  }
  function unpackEvent(a) {
    switch (a[0]) {
      case 'h': return { type: 'hit', pid: other(a[1]), kind: HITS[a[2]] || 'top', power: a[3] ? 1 : 0, x: -num(a[4]), y: -num(a[5]), z: num(a[6]), speed: clamp(num(a[7]), 0, 90),
        rpm: clamp(num(a[8]), -9000, 9000), wing: a[12] ? 'tw' : '', run: clamp(num(a[13]), 0, 1), ret: clamp(num(a[14]), 0, 1), shank: a[15] ? 1 : 0, tim: clamp(num(a[9]), -1, 1), jam: clamp(num(a[10]), 0, 1), stretch: clamp(num(a[11]), 0, 1) };
      case 'b': return { type: 'bounce', x: -num(a[1]), y: -num(a[2]), v: num(a[3]), line: !!a[4], silent: false };
      case 'n': return { type: 'net', x: -num(a[1]), cord: !!a[2] };
      case 'w': return { type: 'wall' };
      case 'f': return { type: 'whiff', pid: other(a[1]) };
      case 't': return { type: 'toss', pid: other(a[1]) };
      case 's': return { type: 'serve', pid: other(a[1]), q: clamp(num(a[2]), 0, 1), kmh: Math.round(clamp(num(a[3]), 0, 400)), second: !!a[4], sk: SERVES[a[5]] || '' };
      case 'R': return { type: 'serveReady', server: other(a[1]), second: !!a[2], stakes: { level: clamp(num(a[3]) | 0, 0, 3), who: other(a[4]) }, tb: !!a[5] };
      case 'c': return { type: 'call', what: a[1] === 'let' ? 'let' : 'fault', why: a[2] === 'net' ? 'net' : 'out', server: other(a[3]), eye: unpackEye(a[4]) };
      case 'p': return { type: 'point', winner: other(a[1]) === 1 ? 1 : 0, reason: REASONS[a[2]] || 'out', rally: clamp(num(a[3]) | 0, 0, 999), change: !!a[8], eye: unpackEye(a[9]),
        res: { winner: other(a[1]) === 1 ? 1 : 0, game: !!a[4], set: !!a[5], match: !!a[6], tb: !!a[7] } };
    }
    return null;
  }
  function flipScore(c) {
    const pair = a => [num(arr(a)[1]) | 0, num(arr(a)[0]) | 0];
    const sets = arr(c && c.sets).slice(0, 5).map(pair);
    return { sets: sets.length ? sets : [[0, 0]], pts: pair(c && c.pts), setsWon: pair(c && c.setsWon), tb: !!(c && c.tb), tbStart: c && c.tbStart ? 0 : 1, server: c && c.server ? 0 : 1 };
  }
  const packStats = s => STAT_KEYS.map(k => s[k] | 0);
  function unpackStats(a) { const o = {}; STAT_KEYS.forEach((k, i) => { o[k] = clamp(num(arr(a)[i]) | 0, 0, 9999); }); return o; }

  /* ---------- the guest's side of a match ---------- */
  const view = id => ({ id, side: id === 0 ? -1 : 1, hand: id === 0 ? 1 : -1, lefty: false, human: true, L: null, S: null, auto: true,
    speed: HUMAN.speed, acc: HUMAN.acc, brk: HUMAN.brk, reach: BODY.fh.max, en: 1, enMax: 1, split: 0, sw: null, set: false, down: null, aim: null,
    x: 0, y: id === 0 ? -12.3 : 12.3, vx: 0, vy: 0, run: 0, ready: null, queued: null, rooted: false, charge: 0,
    anim: { kind: 'idle', sub: 'fh', side: 1, t: 0, dur: 0.46 }, in: { x: 0, y: 0 } });

  // Looks like a Match to the renderer and the app shell, but is driven by the host's snapshots.
  // Player 0 is always the person at this screen, so everything arrives turned end for end.
  class RemoteMatch {
    constructor(o) {
      this.remote = true; this.demo = false; this.versus = true; this.practice = null; this.assist = 'easy';
      this.surf = SURFACES[o.surface] || SURFACES.hard; this.format = FORMATS[o.format] || FORMATS.quick;
      this.level = { key: 'rival', name: o.name || '상대' };
      this.score = new Score(this.format);
      this.stats = [unpackStats([]), unpackStats([])]; this.longest = 0; this.drill = { n: 0, ok: 0, streak: 0, best: 0, fed: 0 };
      this.events = []; this.timers = [];
      this.time = 0; this.st = 0; this.state = 'idle'; this.serveNum = 1; this.rallyHits = 0; this.tossIdeal = TOSS.ideal - BODY.swing;
      this.phase = 0; this.paused = 0; this.again = 0;
      this.players = [view(0), view(1)];
      const cm = TG.charMul(o.char), me = this.players[0]; me.speed *= cm.speed; me.acc *= cm.speed; me.brk *= cm.speed * (this.surf.grip || 1); // my own legs, for moving at once on this screen
      this.ball = mkBall();   // as drawn
      this._b = mkBall();     // as simulated from the last snapshot
      this._err = [0, 0, 0]; this._oerr = [0, 0];
      this._h = { x: 0, y: -12.3, vx: 0, vy: 0, free: false }; // where the host has this player
      this._o = { x: 0, y: 12.3, vx: 0, vy: 0 };              // where the other player really is, before smoothing
      this._eid = 0; this._ev = []; this._over = false; this._opt = null; this._got = false;
      this.rtt = 0.12; this.lat = 0.06; // round trip and one-way delay, in seconds, measured as the match runs
      this.seq = 0; this.shot = 0; this.aseq = 0;
    }
    after(t, fn) { this.timers.push({ t, fn }); }
    setInput(pid, x, y) { const i = this.players[0].in; i.x = clamp(x, -1, 1); i.y = clamp(y, -1, 1); }
    setAim(pid, x, y) { this.players[0].aim = x == null ? null : { x: clamp(x, -1, 1), y: clamp(y, -1, 1) }; this.aseq++; }
    press(pid, type) {
      this.seq++; this.shot = idx(SHOTS, type); this._opt = { type, until: this.time + 0.45 };
      if (this.state !== 'toss' && this.players[0].aim) { this.players[0].aim = null; this.aseq++; } // a new press is a new aim, as on the host
    }
    release() { /* the host times the swing */ }
    snapshot() { return null; }
    restore() { /* an online match is not picked up again */ }
    _canHit(p) { const b = this.ball; return b.mode === 'play' && b.live && b.lastHitter === 1 - p.id && b.bounces < 2; }
    // Take a snapshot from the host (already known to be newer than the last one).
    apply(s) {
      const f = arr(s.f), ps = arr(s.p), B = arr(s.b), lat = this.lat, b = this._b, rb = this.ball, P1 = this.players[1], o = this._o;
      if (f.length < 8 || ps.length < 2 || B.length < 18) return;
      const ox = rb.x, oy = rb.y, oz = rb.z, opx = P1.x, opy = P1.y, wasMode = b.mode, first = !this._got;
      const wasState = this.state, wasSt = this.st, wasHits = this.rallyHits, wasLast = b.lastHitter, keep = this._keep || (this._keep = {});
      for (const k of SIM_KEYS) keep[k] = b[k];
      this._got = true;
      this.state = STATES[f[0]] || 'idle'; this.st = num(f[1]); this.serveNum = f[3] === 2 ? 2 : 1; this.rallyHits = clamp(num(f[4]) | 0, 0, 999);
      this.paused = f[5] ? 1 : 0; this.phase = f[6] ? 1 : 0; this.again = f[7] ? 1 : 0;
      this.score.load(flipScore(s.c));
      for (let hi = 0; hi < 2; hi++) {
        const a = arr(ps[hi]), v = this.players[1 - hi], an = v.anim, type = SHOTS[a[13]] || 'top';
        const x = clamp(-num(a[0]), -AREA.x, AREA.x), y = clamp(-num(a[1]), -AREA.back, AREA.back), vx = clamp(-num(a[2]), -12, 12), vy = clamp(-num(a[3]), -12, 12);
        if (hi === 1) { const h = this._h; h.x = x + vx * lat; h.y = y + vy * lat; h.vx = vx; h.vy = vy; h.free = !!a[12]; }
        else { o.x = x + vx * lat; o.y = y + vy * lat; o.vx = vx; o.vy = vy; v.run = num(a[4]); }
        an.kind = KINDS[a[5]] || 'idle'; an.sub = SUBS[a[6]] || 'fh'; an.side = a[7] > 0 ? 1 : -1; an.dur = clamp(num(a[9], 0.5), 0.2, 1);
        an.wing = an.sub === 'oh' ? 'oh' : an.side > 0 ? 'fh' : 'bh';
        an.t = clamp(num(a[8]) + (an.kind === 'swing' ? lat / an.dur : 0), 0, 1);
        v.ready = a[10] === 1 ? { type, t: 0 } : null; v.queued = a[10] === 2 ? type : null; v.charge = clamp(num(a[11]), 0, 1);
        v.split = clamp(num(a[14]) - lat, 0, 1); an.pw = clamp(num(a[15]), 0, 1); an.eta = clamp(num(a[16], 1) - lat, 0, 9); an.rt = SHOTS[a[17]] || 'top';
        an.cx = clamp(-num(a[18]), -3, 3); an.cz = num(a[19], -1) < 0 ? null : clamp(num(a[19]), 0, 4);
        v.hand = a[20] > 0 ? -1 : 1; v.lefty = v.hand !== (v.id === 0 ? 1 : -1); v.en = clamp(num(a[21], 1), 0, 1); v.turn = a[22] === 1; v.slide = clamp(num(a[23], 0), 0, 1);
      }
      const fl = num(B[10]) | 0;
      b.x = clamp(-num(B[0]), -40, 40); b.y = clamp(-num(B[1]), -40, 40); b.z = clamp(num(B[2]), 0, 40);
      b.vx = clamp(-num(B[3]), -80, 80); b.vy = clamp(-num(B[4]), -80, 80); b.vz = clamp(num(B[5]), -80, 80);
      b.wx = clamp(-num(B[6]), -900, 900); b.wy = clamp(-num(B[7]), -900, 900); b.wz = clamp(num(B[8]), -900, 900); // spin turns with the court
      b.bounces = clamp(num(B[9]) | 0, 0, 9); b.acc = clamp(num(B[17]), 0, 0.01);
      b.rolling = !!(fl & 1); b.gone = !!(fl & 2); b.live = !!(fl & 4); b.isServe = !!(fl & 8); b.netCord = !!(fl & 16); b.netHit = !!(fl & 32);
      b.mode = MODES[B[11]] || 'held'; b.holder = B[12] ? 0 : 1; b.lastHitter = other(B[13]); b.power = B[14] ? 1 : 0; b.kind = HITS[B[15]] || ''; b.sk = SERVES[B[16]] || '';
      const l = arr(s.l);
      b.land = l.length >= 4 && num(l[2]) > 0 ? { x: -num(l[0]), y: -num(l[1]), t: num(l[2]), at: this.time + num(l[3]) - lat - num(l[2]) } : null;
      // show the present, not the past: run everything forward by the time the snapshot took to arrive
      this.st += lat;
      for (let t = lat; t > 0; t -= 1 / 120) this._fly(Math.min(t, 1 / 120));
      // The flight worked out here is exact between hits, while each snapshot arrives a few milliseconds early or late. So where
      // the two agree about what is going on, the ball and the clock stay on their own smooth course and are only nudged.
      if (!first && this.state === wasState && Math.abs(this.st - wasSt) < 0.08) this.st = wasSt + (this.st - wasSt) * 0.1;
      if (!first && b.mode === wasMode && b.lastHitter === wasLast && this.rallyHits === wasHits && b.bounces === keep.bounces && b.rolling === keep.rolling && !b.gone && !keep.gone && b.mode !== 'held') {
        const dx = b.x - keep.x, dy = b.y - keep.y, dz = b.z - keep.z;
        if (Math.hypot(dx, dy, dz) < 1) { for (const k of SIM_KEYS) b[k] = keep[k]; b.x += dx * 0.1; b.y += dy * 0.1; b.z = Math.max(0, b.z + dz * 0.1); }
      }
      this._hold();
      // glide from what was on screen to the new truth instead of jumping
      const e = this._err, oe = this._oerr;
      e[0] = ox - b.x; e[1] = oy - b.y; e[2] = oz - b.z;
      if (first || b.mode !== wasMode || Math.hypot(e[0], e[1], e[2]) > 4) e[0] = e[1] = e[2] = 0;
      oe[0] = opx - o.x; oe[1] = opy - o.y;
      if (first || Math.hypot(oe[0], oe[1]) > 3) oe[0] = oe[1] = 0;
      if (first) { const me = this.players[0], h = this._h; me.x = h.x; me.y = h.y; }
      for (const ev of arr(s.e)) {
        if (!Array.isArray(ev) || !(ev[0] > this._eid)) continue;
        this._eid = ev[0];
        const u = unpackEvent(ev.slice(1));
        if (!u) continue;
        if ((u.type === 'hit' && u.pid === 0) || u.type === 'point') this.players[0].aim = null; // the aim lasted until that shot
        this.events.push(u);
      }
      const z = arr(s.z);
      if (z.length >= 3) { this.stats = [unpackStats(z[1]), unpackStats(z[0])]; this.longest = clamp(num(z[2]) | 0, 0, 999); }
      if (this.phase === 1 && !this._over) {
        this._over = true;
        this.score.over = true; this.score.winner = other(num(z[3], 0)) === 1 ? 1 : 0;
        this.events.push({ type: 'over', winner: this.score.winner });
      }
      this._place(); this._show();
    }
    _fly(dt) {
      const b = this._b;
      if (b.mode === 'play') { if (!b.gone) { this._ev.length = 0; stepBall(b, dt, this.surf, this._ev); } }
      else if (b.mode === 'toss') { b.vz -= G * dt; b.z = Math.max(1, b.z + b.vz * dt); }
    }
    // In the hand: beside the holder, and bounced a few times before a serve, as on the host.
    _hold() {
      const b = this._b;
      if (b.mode !== 'held') return;
      const p = this.players[b.holder], u = this.st - 0.35;
      b.x = p.x - p.hand * 0.26; b.y = p.y - p.side * 0.05; b.z = 1;
      if (this.state === 'preServe' && b.holder === this.score.server && u > 0 && u < 1.92) { b.z = 0.04 + 0.86 * Math.abs(Math.cos((u % 0.48) / 0.48 * Math.PI)); b.x = p.x - p.hand * 0.3; b.y = p.y - p.side * 0.24; }
      this._err[0] = this._err[1] = this._err[2] = 0;
    }
    _place() { const op = this.players[1], o = this._o, oe = this._oerr; op.x = o.x + oe[0]; op.y = o.y + oe[1]; op.vx = o.vx; op.vy = o.vy; }
    _show() {
      const b = this._b, rb = this.ball, e = this._err;
      rb.x = b.x + e[0]; rb.y = b.y + e[1]; rb.z = Math.max(0, b.z + e[2]); rb.vx = b.vx; rb.vy = b.vy; rb.vz = b.vz;
      rb.gone = b.gone; rb.rolling = b.rolling; rb.mode = b.mode; rb.live = b.live; rb.lastHitter = b.lastHitter; rb.bounces = b.bounces; rb.isServe = b.isServe;
      rb.power = b.power; rb.kind = b.kind; rb.sk = b.sk; rb.land = b.land; rb.holder = b.holder;
      rb.wx = b.wx; rb.wy = b.wy; rb.wz = b.wz; rb.acc = b.acc; rb.netCord = b.netCord; rb.netHit = b.netHit; // the spin too: the screen works out where the ball is going from it
    }
    update(dt) {
      this.time += dt; this.st += dt;
      for (let i = this.timers.length - 1; i >= 0; i--) { const tm = this.timers[i]; if ((tm.t -= dt) <= 0) { this.timers.splice(i, 1); tm.fn(); } }
      const me = this.players[0], h = this._h, o = this._o, e = this._err, oe = this._oerr;
      this._fly(dt);
      // the other player keeps going the way they were going
      o.x = clamp(o.x + o.vx * dt, -AREA.x, AREA.x); o.y = clamp(o.y + o.vy * dt, AREA.net, AREA.back);
      h.x = clamp(h.x + h.vx * dt, -AREA.x, AREA.x); h.y = clamp(h.y + h.vy * dt, -AREA.back, -AREA.net);
      if (h.free && this._got) {
        // my own player answers the stick at once, with the same legs as on the host; the host follows a moment later,
        // so only a gentle pull is needed towards where the host will have me once it has caught up
        let ix = me.in.x, iy = me.in.y; const m = Math.hypot(ix, iy); if (m > 1) { ix /= m; iy /= m; }
        stepMove(me, ix, iy, me.ready ? 0.92 : 1, dt);
        me.x += me.vx * dt; me.y += me.vy * dt;
        const ex = h.x + h.vx * this.lat - me.x, ey = h.y + h.vy * this.lat - me.y;
        if (Math.hypot(ex, ey) > 3) { me.x = h.x; me.y = h.y; me.vx = h.vx; me.vy = h.vy; }
        else { const k = 1 - Math.exp(-dt / 0.5); me.x += ex * k; me.y += ey * k; }
      } else { // serving, walking between points, planted for a swing: the host places me
        const k = 1 - Math.exp(-dt / 0.08);
        me.x += (h.x - me.x) * k; me.y += (h.y - me.y) * k; me.vx = h.vx; me.vy = h.vy;
      }
      me.x = clamp(me.x, -AREA.x, AREA.x); me.y = clamp(me.y, -AREA.back, -AREA.net);
      const kd = Math.exp(-dt / 0.07), ko = Math.exp(-dt / 0.1);
      e[0] *= kd; e[1] *= kd; e[2] *= kd; oe[0] *= ko; oe[1] *= ko;
      this._place();
      for (const p of this.players) {
        const an = p.anim;
        p.run += Math.hypot(p.vx, p.vy) * dt * 2.6; p.split = Math.max(0, p.split - dt);
        if (an.kind === 'swing') { an.t += dt / an.dur; if (an.t >= 1) { an.kind = 'idle'; an.t = 0; } }
        else if (an.kind === 'ready') an.eta = Math.max(0, (an.eta === undefined ? 1 : an.eta) - dt);
        else if (an.kind === 'trophy') an.load = clamp(this.st / this.tossIdeal, 0, 1);
      }
      // a button press shows at once, before the host has heard of it
      const q = this._opt;
      if (q && this.time < q.until) { if (!me.ready && !me.queued && this.state !== 'between' && this.state !== 'over') me.queued = q.type; } else this._opt = null;
      this._hold(); this._show();
    }
  }

  /* ---------- finding each other, and the two sending loops ---------- */
  const WHY = { busy: '상대가 지금 다른 경기 중입니다.', declined: '상대가 신청을 거절했습니다.', version: '상대의 게임 버전이 다릅니다. 두 사람 모두 새로 고침한 뒤 다시 해 보세요.' };
  const Net = TG.Net = {
    ok: false,         // this page can play online at all
    link: 'off',       // the signalling server: off | connecting | up | down | taken
    state: 'off',      // off | idle | calling | ringing | host | guest
    id: '', nick: '', left: false, note: '', kit: null, oppKit: null, char: 'all', oppChar: 'all',
    from: null,        // an incoming challenge: { id, surface, format }
    to: '',            // who is being challenged
    peer: null, conn: null, oppNick: '', oppLeft: false, opts: null, mid: 0,
    onChange: null, onStart: null, onLost: null, busy: null,
    lobby: 'off',      // the list of who is online: off | joining | member | host | full | down
    roster: [],        // everyone else who is online: [{ id, busy }]
    paused: false, wantAgain: false, oppAgain: false, stalled: false, lag: 0.06, rtt: 0,

    init() {
      const host = root.location ? String(root.location.hostname || '') : '';
      // Inside the Claude artifact frame connections to other servers are not allowed, so online play is left out there.
      let framed = false;
      try { framed = root.top !== root.self; } catch (e) { framed = true; }
      this.ok = typeof root.Peer === 'function' && typeof root.RTCPeerConnection === 'function' && typeof root.TextEncoder === 'function' && !framed && !root.claude && !/claude|anthropic/i.test(host);
      this._reset();
    },
    _changed() { if (this.onChange) this.onChange(); },
    // Go online under this ID (again after a change of ID).
    start(id, again) { // again: the person asks for another try with an ID that was found in use
      id = cleanId(id);
      if (!this.ok || !idOk(id)) return;
      if (sameId(id, this.id) && (this.link === 'taken' ? !again : this.peer && !this.peer.destroyed)) { this.nick = id; return; }
      if (this.state === 'host' || this.state === 'guest') return; // not in the middle of a match
      this._drop();
      this.id = this.nick = id; this._tries = 0; this._taken = 0; this.note = '';
      this._open();
    },
    stop() { this._drop(); this.id = this.nick = ''; this._changed(); },
    _drop() {
      clearTimeout(this._again); clearTimeout(this._callT);
      this._lobbyQuit();
      const p = this.peer; this.peer = null; this.conn = null; this.from = null; this.to = '';
      if (p) { try { p.destroy(); } catch (e) { /* already gone */ } }
      this.link = 'off'; this.state = 'off';
    },
    _open() {
      let peer;
      if (this.link !== 'taken') this.link = 'connecting';
      try { peer = new root.Peer(peerId(this.id), Object.assign({ debug: 0 }, root.__GR_SERVER || {})); }
      catch (e) { this.link = 'down'; this._retry(); this._changed(); return; }
      this.peer = peer;
      peer.on('open', () => {
        if (peer !== this.peer) return;
        clearTimeout(this._again);
        this.link = 'up'; this._tries = 0; this._taken = 0;
        if (this.state === 'off') this.state = 'idle';
        this._lobbyJoin();
        this._changed();
      });
      peer.on('connection', c => { if (peer === this.peer) this._wire(c, false); });
      peer.on('disconnected', () => { // the signalling link dropped; a match in progress carries on without it
        if (peer !== this.peer || peer.destroyed) return;
        this.link = 'down'; this._changed();
        this._relink(peer);
      });
      peer.on('close', () => { if (peer === this.peer && this.link !== 'taken') { this.link = 'down'; this._retry(); this._changed(); } });
      peer.on('error', err => {
        if (peer !== this.peer) return;
        const type = err && err.type;
        if (type === 'peer-unavailable') { // nobody is online under that ID: the list's keeper, or the person being asked
          const who = (String((err && err.message) || '').match(/peer\s+(\S+)/) || [])[1] || '';
          if (who === LOBBY) { if (this._lc) { this._lc = null; this._lobbyDown(); } }
          else if (this.state === 'calling') this._endCall('‘' + this.to + '’ 님은 지금 접속해 있지 않습니다. 아이디를 확인하고, 상대도 게임을 열어 두었는지 확인하세요.');
          return;
        }
        if (type === 'unavailable-id') { // somebody is online under this ID; right after a reload it can be this page's own earlier visit
          // Somebody is online under this ID. After a reload it is usually this page's own earlier visit, which the server may
          // go on holding for some seconds: so try again a few times before saying so, and keep trying quietly after that.
          this.peer = null; clearTimeout(this._again); // the library closes this one itself
          const n = this._taken++;
          if (n >= 3) { this.link = 'taken'; this.state = 'off'; } else this.link = 'connecting';
          this._again = setTimeout(() => { if (!this.peer && this.id && (this.link === 'connecting' || this.link === 'taken')) this._open(); }, n < 3 ? 2500 : 6000);
          this._changed(); return;
        }
        if (type === 'browser-incompatible') { this.ok = false; this._drop(); this._changed(); return; }
        if (type === 'webrtc') { if (this.state === 'calling') this._endCall('연결하지 못했습니다. 두 기기의 네트워크가 직접 연결을 막고 있을 수 있습니다.'); return; }
        // network, server-error, socket-error, socket-closed, …: the signalling server cannot be reached just now
        if (peer.destroyed) { this.link = 'down'; this._retry(); }
        else if (peer.disconnected) { this.link = 'down'; this._relink(peer); }
        this._changed();
      });
    },
    _relink(peer) { // the same ID again on a fresh socket; it keeps trying until the server answers
      clearTimeout(this._again);
      this._again = setTimeout(() => {
        if (peer !== this.peer || peer.destroyed || !peer.disconnected) return;
        try { peer.reconnect(); } catch (e) { /* tried again next time */ }
        this._relink(peer);
      }, 2000 + Math.min(8, this._tries++) * 2000);
    },
    _retry() { // start over with a fresh link to the server, a little later each time
      if (!this.id || this.link === 'taken') return;
      const peer = this.peer;
      clearTimeout(this._again);
      this._again = setTimeout(() => {
        if (peer !== this.peer || this.state === 'host' || this.state === 'guest') return;
        const st = this.state; this._drop(); if (st !== 'off') this.state = 'off';
        this._open(); this._changed();
      }, Math.min(30000, 3000 * Math.pow(1.6, this._tries++)));
    },
    // The page came back to the front (a phone that was in a pocket): make sure the link is still there.
    wake() {
      const p = this.peer;
      if (!this.ok || !this.id) return;
      if (!p || p.destroyed) { if (this.state !== 'host' && this.state !== 'guest') { this._tries = 0; this._drop(); this._open(); this._changed(); } }
      else if (p.disconnected) { this._tries = 0; try { p.reconnect(); } catch (e) { /* the timer handles it */ } this._relink(p); }
      else if (this.lobby !== 'host' && !(this.lobby === 'member' && now() - this._lcHeard < 20000)) { this._ltries = 0; this._lobbyQuit(); this._lobbyJoin(); }
    },

    /* --- pairing: one side calls, the other is asked --- */
    _tx(o, c) {
      c = c || this.conn;
      if (!c || !c.open) return false;
      try { c.send(o); return true; } catch (e) { return false; }
    },
    // How far a link has got, for the lobby: without it a link that cannot be made looks the same as a friend who is not answering.
    _watch(c, outgoing) {
      const dx = { c, out: outgoing, id: fromPeerId(c.peer), ice: '', host: 0, srflx: 0, relay: 0, at: now() }, pc = c.peerConnection;
      if (outgoing) this._dx = dx; else if (!this._dx || this._dx.c !== this.conn || !this.conn) this._dx = dx;
      if (!pc || !pc.addEventListener) return;
      pc.addEventListener('icecandidate', e => {
        const m = e.candidate && / typ (host|srflx|prflx|relay)/.exec(e.candidate.candidate || '');
        if (m) { dx[m[1] === 'prflx' ? 'srflx' : m[1]]++; if (this._dx === dx) this._changed(); }
      });
      pc.addEventListener('iceconnectionstatechange', () => {
        dx.ice = pc.iceConnectionState;
        if (dx.ice === 'failed' && !c.open) { // the two devices found no path to each other
          const who = '‘' + (dx.id || '상대') + '’ 님';
          if (c === this.conn && this.state === 'calling') this._endCall(who + '과 직접 연결하지 못했습니다. 두 기기의 네트워크가 직접 연결을 막고 있습니다. 한쪽이 와이파이와 모바일 데이터를 바꿔서 다시 해 보세요.');
          else if (!outgoing && this.state === 'idle') { this.note = who + '이 신청했지만 직접 연결되지 않았습니다. 한쪽이 와이파이와 모바일 데이터를 바꿔서 다시 해 보세요.'; }
        }
        if (this._dx === dx) this._changed();
      });
    },
    diag() {
      const d = this._dx;
      if (!d || now() - d.at > 60000 || this.state === 'host' || this.state === 'guest') return '';
      const ICE = { '': '준비 중', new: '준비 중', checking: '경로 찾는 중', connected: '연결됨', completed: '연결됨', failed: '실패', disconnected: '끊김', closed: '닫힘' };
      return '진단 · ' + (d.out ? '보낸 신청' : '받은 신청') + (d.id ? ' ‘' + d.id + '’' : '') + ' · 연결: ' + (ICE[d.ice] || d.ice) + ' · 경로 후보: 직접 ' + d.host + ', 공인 ' + d.srflx + ', 중계 ' + d.relay;
    },
    _wire(c, outgoing) {
      this._watch(c, outgoing);
      c.on('open', () => {
        if (outgoing && c === this.conn && this.state === 'calling') this._tx({ t: 'hi', v: PROTO, nick: this.nick, o: this.opts, lh: this.left ? 1 : 0, kit: this.kit, ch: this.char }, c);
      });
      c.on('data', d => { try { this._data(c, d); } catch (e) { /* a malformed message is dropped */ } });
      c.on('close', () => this._closed(c));
      c.on('error', () => this._closed(c));
    },
    call(to, surface, format) {
      to = cleanId(to); this.note = '';
      if (this.state !== 'idle' || this.link !== 'up') return;
      if (!idOk(to)) { this.note = '친구 아이디를 입력하세요.'; this._changed(); return; }
      if (sameId(to, this.id)) { this.note = '내 아이디입니다. 친구의 아이디를 입력하세요.'; this._changed(); return; }
      let c;
      try { c = this.peer.connect(peerId(to), { reliable: false, serialization: 'json' }); } catch (e) { c = null; }
      if (!c) { this.note = '연결을 시작하지 못했습니다. 잠시 뒤 다시 해 보세요.'; this._changed(); return; }
      this.state = 'calling'; this.to = to; this.opts = [SURFACES[surface] ? surface : 'hard', FORMATS[format] ? format : 'quick']; this.conn = c;
      this._wire(c, true);
      clearTimeout(this._callT);
      this._callT = setTimeout(() => {
        if (this.state !== 'calling' || this.conn !== c) return;
        const d = this._dx, none = d && d.c === c && !(d.host + d.srflx + d.relay); // not one way out was found: this browser or network does not allow direct links at all
        this._endCall(none ? '이 브라우저나 네트워크가 기기 간 직접 연결을 막고 있어 신청이 닿지 못했습니다. 다른 브라우저나 다른 네트워크에서 해 보세요.' : '응답이 없습니다. 상대가 게임을 열어 두었는지 확인하고 다시 신청해 보세요.');
      }, 30000);
      this._changed();
    },
    _endCall(note) {
      const c = this.conn;
      clearTimeout(this._callT);
      this.conn = null; this.to = ''; this.from = null;
      if (this.state === 'calling' || this.state === 'ringing') this.state = this.link === 'off' ? 'off' : 'idle';
      this.note = note || '';
      if (c) setTimeout(() => { try { c.close(); } catch (e) { /* gone */ } }, 300);
      this._changed();
    },
    cancel() { if (this.state === 'calling') { this._tx({ t: 'bye' }); this._endCall(''); } },
    accept() {
      const f = this.from;
      if (this.state !== 'ringing' || !f) return;
      if (!this._tx({ t: 'ok', v: PROTO, nick: this.nick, lh: this.left ? 1 : 0, kit: this.kit, ch: this.char })) { this._endCall('상대와 연결이 끊겼습니다.'); return; }
      this.from = null;
      this._begin('guest', f.id, f.surface, f.format);
    },
    decline() { if (this.state === 'ringing') { this._tx({ t: 'no', why: 'declined' }); this._endCall(''); } },
    _data(c, d) {
      if (!d || typeof d !== 'object' || typeof d.t !== 'string') return;
      const mine = c === this.conn;
      if (d.t === 'hi') { // somebody asks for a match
        const id = fromPeerId(c.peer), o = arr(d.o);
        const no = why => { this._tx({ t: 'no', why }, c); setTimeout(() => { try { c.close(); } catch (e) { /* gone */ } }, 400); };
        if (mine || !id) return;
        if (num(d.v) !== PROTO) { no('version'); return; }
        if (this.state !== 'idle' || (this.busy && this.busy())) { no('busy'); return; }
        this.state = 'ringing'; this.conn = c; this.note = '';
        this.from = { id: sameId(d.nick, id) ? cleanId(d.nick) : id, surface: SURFACES[o[0]] ? o[0] : 'hard', format: FORMATS[o[1]] ? o[1] : 'quick' };
        this.oppLeft = !!d.lh; this.oppKit = readKit(d.kit); this.oppChar = readChar(d.ch);
        this._changed(); return;
      }
      if (!mine) return;
      if (d.t === 'ok') { if (this.state === 'calling') { clearTimeout(this._callT); this.oppLeft = !!d.lh; this.oppKit = readKit(d.kit); this.oppChar = readChar(d.ch); this._begin('host', sameId(d.nick, this.to) ? cleanId(d.nick) : this.to, this.opts[0], this.opts[1]); } return; }
      if (d.t === 'no') { if (this.state === 'calling') this._endCall(WHY[d.why] || WHY.declined); return; }
      if (d.t === 'bye') { this._closed(c, true); return; }
      if ((d.t === 's' && this.state === 'guest') || (d.t === 'g' && this.state === 'host')) { this._in = d; this._inAt = now(); }
    },
    _closed(c, said) {
      if (c !== this.conn) return;
      if (this.state === 'ringing') this._endCall('상대가 신청을 취소했습니다.');
      else if (this.state === 'calling') this._endCall('상대와 연결이 끊겼습니다.');
      else if (this.state === 'host' || this.state === 'guest') this._lost(said ? 'left' : 'conn');
    },
    _begin(role, nick, surface, format) {
      this.state = role; this.oppNick = cleanNick(nick) || '상대'; this.opts = [surface, format]; this.mid = 1; this.to = ''; this.note = '';
      this._reset();
      if (this.onStart) this.onStart({ role, name: this.oppNick, surface, format, oppLeft: this.oppLeft });
    },
    _reset() {
      this.paused = false; this.wantAgain = this.oppAgain = false; this.stalled = false; this.rtt = 0; this.lag = 0.06;
      this._ring = []; this._eid = 0; this._n = 0; this._sentAt = 0; this._seq = -1; this._aseq = -1; this._pc = null; this._seen = null; this._in = null; this._inAt = now();
      this._echo = 0; this._echoAt = 0; this._pause = [0, 0];
    },
    leave() { // out of any match or call, back to waiting
      const c = this.conn, st = this.state;
      if (st === 'off') return;
      clearTimeout(this._callT);
      if (c) { this._tx({ t: st === 'ringing' ? 'no' : 'bye', why: 'declined' }); setTimeout(() => { try { c.close(); } catch (e) { /* gone */ } }, 300); }
      this.conn = null; this.from = null; this.to = ''; this.state = 'idle'; this.paused = false; this.wantAgain = this.oppAgain = false;
      this._changed();
    },
    _lost(why) {
      if (this.state !== 'host' && this.state !== 'guest') return;
      const c = this.conn;
      this.conn = null; this.state = 'idle';
      if (c) setTimeout(() => { try { c.close(); } catch (e) { /* gone */ } }, 300);
      if (this.onLost) this.onLost(why);
      this._changed();
    },
    // Is the other player still there? Short gaps are normal; a long silence is not.
    _alive(t) {
      const quiet = t - this._inAt;
      this.stalled = quiet > 1500;
      if (quiet > (this.paused ? 120000 : 10000)) { this._lost('silent'); return false; } // a paused match waits for someone who has put the phone down
      return true;
    },
    _clock(k, t, cap) { // each side sends its own clock; it comes back with how long the other side held it
      if (num(k[0]) !== this._echo) { this._echo = num(k[0]); this._echoAt = t; }
      if (num(k[1]) > 0) {
        const rtt = t - num(k[1]) - num(k[2]);
        if (rtt >= 0 && rtt < 3000) { this.rtt = this.rtt ? this.rtt * 0.85 + rtt * 0.15 : rtt; this.lag = clamp(this.rtt / 2000, 0, cap); }
      }
    },

    /* --- host --- */
    newMatch() { this.mid++; const lag = this.lag, rtt = this.rtt, seen = this._seen, at = this._inAt; this._reset(); this.lag = lag; this.rtt = rtt; this._seen = seen; this._inAt = at; },
    record(events) { // keep the last few things that happened so the guest can show and sound them
      const t = now(), ring = this._ring;
      for (const e of events) { const a = packEvent(e); if (a) ring.push([++this._eid, t, a]); }
      while (ring.length && (ring.length > 14 || t - ring[0][1] > 1500)) ring.shift();
    },
    hostPoll(m) {
      const t = now(), g = this._in;
      if (!this._alive(t) || !g || g === this._seen) return;
      this._seen = g;
      const inp = arr(g.in), pr = arr(g.pr), am = arr(g.am), pc = arr(g.pc);
      m.setInput(1, clamp(num(inp[0]), -1, 1), clamp(num(inp[1]), -1, 1));
      m.players[1].lead = this.lag; // judge their strokes from where they are on their own screen
      const seq = num(pr[0]) | 0, aseq = num(am[0]) | 0;
      if (num(g.i) === this.mid) { // the guest counts presses from nought in each match
        if (this._seq < 0) this._seq = seq;                     // presses from before the first word of this match do not count
        else if (seq > this._seq) { this._seq = seq; if (m.state !== 'over') m.press(1, SHOTS[pr[1]] || 'top', this.lag); }
        if (this._aseq < 0) this._aseq = aseq;
        else if (aseq > this._aseq) { this._aseq = aseq; if (am.length >= 3) m.setAim(1, clamp(num(am[1]), -1, 1), clamp(num(am[2]), -1, 1)); else m.setAim(1, null); }
      }
      this._clock(arr(g.k), t, 0.2);
      if (!this._pc) this._pc = [num(pc[0]) | 0, num(pc[1]) | 0];
      else {
        if ((num(pc[0]) | 0) > this._pc[0]) { this._pc[0] = num(pc[0]) | 0; this.paused = true; }
        if ((num(pc[1]) | 0) > this._pc[1]) { this._pc[1] = num(pc[1]) | 0; this.paused = false; }
      }
      this.oppAgain = num(g.ra) === this.mid;
    },
    hostSend(m, force) {
      const t = now(), slow = this.paused || m.state === 'over';
      if (!force && t - this._sentAt < (slow ? 200 : 30)) return;
      this._sentAt = t;
      const b = m.ball, sc = m.score, l = b.land;
      this._tx({
        t: 's', i: this.mid, n: ++this._n,
        f: [idx(STATES, m.state), r3(m.st), sc.server, m.serveNum, m.rallyHits, this.paused ? 1 : 0, m.state === 'over' ? 1 : 0, this.wantAgain ? 1 : 0],
        p: [packPlayer(m, m.players[0]), packPlayer(m, m.players[1])], b: packBall(b),
        l: l && l.t > 0 && b.mode === 'play' && b.bounces === 0 ? [r2(l.x), r2(l.y), r2(l.t), r2(l.at + l.t - m.time)] : 0,
        c: { sets: sc.sets.map(a => [a[0], a[1]]), pts: [sc.pts[0], sc.pts[1]], setsWon: [sc.setsWon[0], sc.setsWon[1]], tb: sc.tb, tbStart: sc.tbStart, server: sc.server },
        e: this._ring.map(r => [r[0]].concat(r[2])),
        k: [Math.round(t), this._echo, this._echo ? Math.round(t - this._echoAt) : 0],
        z: [packStats(m.stats[0]), packStats(m.stats[1]), m.longest, sc.winner],
      });
    },

    /* --- guest --- */
    guestPoll(m) {
      const t = now(), s = this._in;
      if (!this._alive(t) || !s || s === this._seen) return;
      this._seen = s;
      this._clock(arr(s.k), t, 0.15);
      if (num(s.i) !== this.mid) { // the host started another match
        if (num(s.i) < this.mid) return;
        this.mid = num(s.i); this._n = 0; this.wantAgain = false; this.oppAgain = false;
        if (this.onStart) this.onStart({ role: 'guest', name: this.oppNick, surface: this.opts[0], format: this.opts[1], rematch: true });
        return;
      }
      if (!(num(s.n) > this._n) || !m || !m.remote) return;
      this._n = num(s.n);
      m.rtt = this.rtt / 1000; m.lat = this.lag;
      try { m.apply(s); } catch (e) { /* a malformed snapshot is skipped; the next one replaces it */ }
      this.paused = !!m.paused; this.oppAgain = !!m.again;
    },
    guestSend(m, force) {
      const t = now();
      if (!force && t - this._sentAt < (this.paused ? 200 : 33)) return;
      this._sentAt = t;
      const me = m.players[0], i = me.in, a = me.aim;
      this._tx({ t: 'g', i: this.mid, in: [r2(i.x), r2(i.y)], pr: [m.seq, m.shot], am: a ? [m.aseq, r2(a.x), r2(a.y)] : [m.aseq],
        k: [Math.round(t), this._echo, this._echo ? Math.round(t - this._echoAt) : 0], pc: this._pause, ra: this.wantAgain ? this.mid : 0 });
    },

    /* --- both --- */
    setPaused(v) { // either player may stop the match for both, and either may start it again
      if (this.state === 'host') this.paused = v;
      else if (this.state === 'guest') this._pause = v ? [this._pause[0] + 1, this._pause[1]] : [this._pause[0], this._pause[1] + 1];
    },
    again() { this.wantAgain = true; },
    bye() { if (this.conn) this._tx({ t: 'bye' }); }, // the page is going away: say so, so the other side need not wait to find out
    quit() { // the page is closing: leave at once, so the ID and the list's seat are free for others
      this.bye(); this._lobbyQuit();
      const p = this.peer; this.peer = null;
      if (p) { try { p.destroy(); } catch (e) { /* gone */ } }
    },

    /* --- who is online ---
       There is no server of our own to keep the list, so the players keep it themselves. Whoever comes first takes a well-known
       ID and becomes the keeper; everyone after links to the keeper, says whether they are free, and is sent the list whenever
       it changes. When the keeper leaves, the others notice and one of them takes the ID. A challenge still goes straight to
       the other player, not through the keeper. */
    _mine() { return this.state !== 'idle' || !!(this.busy && this.busy()); }, // am I in a match (or otherwise not to be asked) just now
    _lobbyJoin() {
      if (!this.ok || this.link !== 'up' || this._lp || this._lc) return;
      clearTimeout(this._lt);
      if (this.lobby !== 'down' && this.lobby !== 'full') this.lobby = 'joining';
      let lp;
      try { lp = new root.Peer(LOBBY, Object.assign({ debug: 0 }, root.__GR_SERVER || {})); } catch (e) { this._lobbyDown(); return; }
      this._lp = lp;
      lp.on('open', () => { // the ID was free: this player keeps the list now
        if (lp !== this._lp) return;
        this.lobby = 'host'; this._ltries = 0; this._members = new Map(); this._wasBusy = this._mine();
        this._lobbyBeat(); this._lobbyTell(); this._changed();
      });
      lp.on('connection', c => { if (lp === this._lp) this._lobbyGuest(c); });
      lp.on('error', err => {
        if (lp !== this._lp) return;
        if (err && err.type === 'unavailable-id') { // somebody keeps the list already (or took it while this side was away): join them
          const was = this.lobby === 'host';
          this._lp = null; if (was) { this._lobbyQuit(); try { lp.destroy(); } catch (e) { /* gone */ } }
          this._lobbyDial(); return;
        }
        if (this.lobby !== 'host') { this._lp = null; try { lp.destroy(); } catch (e) { /* gone */ } this._lobbyDown(); }
        else if (lp.disconnected && !lp.destroyed) setTimeout(() => { if (lp === this._lp && !lp.destroyed && lp.disconnected) { try { lp.reconnect(); } catch (e) { /* next time */ } } }, 2500);
      });
      lp.on('disconnected', () => { setTimeout(() => { if (lp === this._lp && !lp.destroyed && lp.disconnected) { try { lp.reconnect(); } catch (e) { /* next time */ } } }, 2500); });
      lp.on('close', () => { if (lp === this._lp) { this._lp = null; this._lobbyDown(); } });
    },
    _lobbyDial() { // link to the keeper through this player's own ID
      if (!this.peer || this.link !== 'up') { this._lobbyDown(); return; }
      let c;
      try { c = this.peer.connect(LOBBY, { reliable: true, serialization: 'json', label: 'lobby' }); } catch (e) { c = null; }
      if (!c) { this._lobbyDown(); return; }
      this._lc = c; this._lcHeard = 0; if (this.lobby === 'off') this.lobby = 'joining';
      c.on('open', () => { if (c === this._lc) { this._wasBusy = this._mine(); this._lobbySay(); } });
      c.on('data', d => { if (c === this._lc) { try { this._lobbyNews(d); } catch (e) { /* a malformed list is dropped */ } } });
      c.on('close', () => { if (c === this._lc) { this._lc = null; this._lobbyDown(); } });
      c.on('error', () => { if (c === this._lc) { this._lc = null; this._lobbyDown(); } });
      clearTimeout(this._lt);
      this._lt = setTimeout(() => { if (c === this._lc && !this._lcHeard) { this._lc = null; try { c.close(); } catch (e) { /* gone */ } this._lobbyDown(); } }, 12000);
      this._lobbyBeat();
    },
    _lobbySay() { const c = this._lc; if (c && c.open) { try { c.send({ t: 'here', v: PROTO, st: this._mine() ? 1 : 0 }); } catch (e) { /* next beat */ } } },
    _lobbyNews(d) {
      if (!d || typeof d !== 'object') return;
      if (d.t === 'full') { const c = this._lc; this._lc = null; this.lobby = 'full'; this.roster = []; try { c.close(); } catch (e) { /* gone */ } clearTimeout(this._lt); this._lt = setTimeout(() => this._lobbyJoin(), 60000); this._changed(); return; }
      if (d.t !== 'roster') return;
      const seen = {}, list = [];
      for (const r of arr(d.l).slice(0, LOBBY_MAX + 2)) {
        const id = cleanId(arr(r)[0]), k = id.toLowerCase();
        if (!idOk(id) || seen[k] || sameId(id, this.id)) continue;
        seen[k] = 1; list.push({ id, busy: !!arr(r)[1] });
      }
      this.roster = list; this.lobby = 'member'; this._lcHeard = now(); this._ltries = 0;
      this._changed();
    },
    _lobbyGuest(c) { // keeper's side: one player's link
      const id = fromPeerId(c.peer), M = this._members;
      const gone = () => { if (M === this._members && M.delete(c)) this._lobbyTell(); };
      c.on('data', d => {
        if (M !== this._members || !d || d.t !== 'here' || !id) return;
        let m = M.get(c);
        if (!m) {
          if (M.size >= LOBBY_MAX) { try { c.send({ t: 'full' }); } catch (e) { /* gone */ } setTimeout(() => { try { c.close(); } catch (e) { /* gone */ } }, 500); return; }
          for (const [oc, om] of M) if (sameId(om.id, id)) { M.delete(oc); try { oc.close(); } catch (e) { /* gone */ } } // the same player back on a new link
          m = { id, busy: !d.st, at: 0 }; M.set(c, m);
        }
        const changed = m.busy !== !!d.st || !m.at;
        m.busy = !!d.st; m.at = now();
        if (changed) this._lobbyTell();
      });
      c.on('close', gone); c.on('error', gone);
    },
    _lobbyTell() { // keeper: work the list out again and send it to everyone on it
      if (this.lobby !== 'host' || !this._members) return;
      const l = [[this.id, this._mine() ? 1 : 0]], mine = [];
      for (const m of this._members.values()) { l.push([m.id, m.busy ? 1 : 0]); mine.push({ id: m.id, busy: m.busy }); }
      this.roster = mine;
      for (const c of this._members.keys()) { if (c.open) { try { c.send({ t: 'roster', l }); } catch (e) { /* dropped at the next beat */ } } }
      this._changed();
    },
    _lobbyBeat() { // every two seconds: has my own state changed; every eight: a sign of life, and a look for links gone quiet
      if (this._lb) return;
      let n = 0;
      this._lb = setInterval(() => {
        const t = now(), busy = this._mine(), turned = busy !== this._wasBusy, beat = ++n % 4 === 0;
        this._wasBusy = busy;
        if (this.lobby === 'host' && this._members) {
          let cut = false;
          if (beat) for (const [c, m] of this._members) if (t - m.at > 30000) { this._members.delete(c); cut = true; try { c.close(); } catch (e) { /* gone */ } }
          if (beat || turned || cut) this._lobbyTell();
        } else if (this._lc) {
          if (this._lcHeard && t - this._lcHeard > 26000) { const c = this._lc; this._lc = null; try { c.close(); } catch (e) { /* gone */ } this._lobbyDown(); }
          else if (beat || turned) this._lobbySay();
        }
      }, 2000);
    },
    _lobbyDown() { // the list is out of reach for now (its keeper left, or could not be reached): try again shortly, less often if it keeps failing
      const n = this._ltries = (this._ltries || 0) + 1;
      this.roster = []; this.lobby = n > 2 ? 'down' : 'joining';
      clearTimeout(this._lt);
      this._lt = setTimeout(() => this._lobbyJoin(), n <= 1 ? 400 + Math.random() * 2100 : Math.min(60000, 3000 * Math.pow(2, n - 2)) * (0.7 + Math.random() * 0.6));
      this._changed();
    },
    _lobbyQuit() { // leave the list altogether (also the keeper's seat)
      clearTimeout(this._lt); clearInterval(this._lb); this._lb = null;
      const lp = this._lp, c = this._lc; this._lp = null; this._lc = null; this._members = null; this.roster = []; this.lobby = 'off';
      if (c) { try { c.close(); } catch (e) { /* gone */ } }
      if (lp) { try { lp.destroy(); } catch (e) { /* gone */ } }
    },
  };

  TG.RemoteMatch = RemoteMatch; TG.cleanNick = cleanNick; TG.cleanId = cleanId; TG.idOk = idOk; TG.sameId = sameId;
})(typeof window !== 'undefined' ? window : globalThis);
