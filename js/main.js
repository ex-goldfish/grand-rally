/* Grand Rally — app shell: menus, input, score graphics and the frame loop. */
(function () {
  'use strict';
  const TG = window.TG, AU = TG.Audio, NET = TG.Net;
  const el = {};
  for (const id of ['rp', 'rpCap', 'rpSkip', 'lt', 'ltK', 'ltV', 'flash', 'btnHi', 'cv', 'hud', 'r0', 'r1', 'tag', 'chip', 'banner', 'bMain', 'bSub', 'hint', 'pad', 'stick', 'knob', 'bTop', 'bSlice', 'bLob',
    'menu', 'help', 'pause', 'result', 'optNote', 'start', 'btnHelp', 'btnHelp2', 'btnHelpClose', 'btnAssist', 'btnSetup', 'setup', 'btnSetupClose', 'bFlat', 'en0', 'en1', 'btnSound', 'btnSound2', 'btnPause', 'btnResume',
    'btnRestart', 'btnQuit', 'btnAgain', 'btnMenu2', 'resTitle', 'resScore', 'resStats', 'resRally', 'resNet', 'pauseNote',
    'clock', 'eye', 'eyeCv', 'eyeTxt', 'co', 'coTitle', 'coStats', 'scout', 'scTitle', 'scPlays', 'scSoft', 'pauseScout', 'psTitle', 'psPlays', 'psSoft', 'psReads', 'styleNote', 'btnDrill', 'drill', 'drillNote', 'btnDrillGo', 'btnDrillClose', 'btnSetup2', 'keys', 'btnOnline', 'online', 'netStatus', 'netDiag', 'nick', 'ring', 'ringText', 'btnAccept', 'btnDecline', 'dial', 'roster', 'rosterN', 'byId', 'friend', 'btnCall', 'btnInvite', 'idSheet', 'idIn', 'idNote', 'btnIdOk', 'btnIdSkip', 'btnOnlineClose', 'kvShirt', 'kvShorts', 'kvRacket', 'charNote', 'charStats', 'lost', 'lostText', 'btnLostOk']) el[id] = document.getElementById(id);
  const R = new TG.Renderer(el.cv);
  const STEP = 1 / 120, STORE = 'grand-rally';
  const NOTES = {
    level: { rookie: '루키. 느긋하게 받아 줍니다. 처음이라면 여기서 시작하세요.', pro: '프로. 빈 곳을 노리고 실수가 적습니다.', champ: '챔피언. 빠르고 정확합니다. 각도와 강타로 무너뜨려야 합니다.' },
    surface: { hard: '하드. 표준 속도와 바운드의 야간 경기.', clay: '클레이. 공이 느려지고 높이 튀어 랠리가 길어집니다.', grass: '잔디. 낮고 빠르게 미끄러져 서브와 강타가 통합니다.' },
    drill: { mix: '섞어서. 빠른 공, 높은 공, 짧은 공, 깎인 공이 번갈아 옵니다.', fh: '포핸드. 포핸드 쪽으로만 옵니다.', bh: '백핸드. 백핸드 쪽으로만 옵니다.', run: '좌우 뛰기. 양쪽 구석으로 번갈아 옵니다.',
      net: '발리. 네트 앞에 서서 바운드 전에 받습니다. 가끔 머리 위로도 옵니다.', serve: '서브. 양쪽을 번갈아 서브만 칩니다.' },
    format: { quick: '3게임. 세 게임을 먼저 따면 이깁니다. 3-3이면 타이브레이크.', set1: '1세트. 여섯 게임 한 세트, 6-6이면 타이브레이크.', set3: '3세트. 두 세트를 먼저 따면 이깁니다.' },
  };
  const TIPS = ['버튼을 누른 채 멈춰 서면 옆의 원이 차오릅니다. 가득 차면 강타!', '공은 몸 옆에서 맞힙니다. 몸으로 오는 공은 비켜설 시간이 필요합니다.', '상대가 치는 순간 멈춰 서 있으면 첫발이 빨라집니다.', '치는 순간 스틱을 기울인 쪽으로 공이 갑니다. 빈 곳을 노리세요.', '슬라이스를 누르며 스틱을 아래로 당기면 드롭샷이 됩니다.'];
  const opts = { level: 'rookie', surface: 'hard', format: 'quick', sound: true, nick: '', assist: 'easy', hand: 'right', style: 'random', side: 'right', size: 'normal', vib: 'on', voice: 'on', cam: 'game', replay: 'on', drill: 'mix', shirt: 'white', shorts: 'navy', racket: 'lime', char: 'all' }; // assist easy: the swing is timed for you
  const keys = Object.create(null), stick = { id: null, x: 0, y: 0, ox: 0, oy: 0 };
  const pad = { gp: null, down: {}, aim: false, seen: false }; // a game controller, when one is plugged in
  let mode = 'menu', match = null, demo = null, names = ['나', '루키']; // mode: menu | play | pause | over | lost
  const bootAt = performance.now();
  let online = null, lastState = '';                                    // online: null, or this screen's part in an online match ('host' | 'guest')
  let touch = matchMedia('(pointer: coarse)').matches, helpFrom = 'menu';
  let bannerLeft = 0, hintLeft = 0, slow = 0, acc = 0, last = 0, tips = { serve: 0, recv: 0, more: 0 }, mainLabel = '';

  /* ---------- settings ---------- */
  function load() {
    try {
      const j = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (!j) return;
      for (const k of ['level', 'surface', 'format']) if (NOTES[k][j[k]]) opts[k] = j[k];
      if (typeof j.sound === 'boolean') opts.sound = j.sound;
      if (j.assist === 'real' || j.assist === 'easy') opts.assist = j.assist;
      if (j.hand === 'left' || j.hand === 'right') opts.hand = j.hand;
      if (typeof j.char === 'string' && TG.CHARS[j.char]) opts.char = j.char;
      for (const k of ['shirt', 'shorts', 'racket']) if (typeof j[k] === 'string' && TG.KIT[j[k]]) opts[k] = j[k];
      if (j.style === 'random' || TG.STYLES[j.style]) opts.style = j.style;
      if (j.side === 'left' || j.side === 'right') opts.side = j.side;
      if (j.size === 'big' || j.size === 'normal') opts.size = j.size;
      if (j.vib === 'on' || j.vib === 'off') opts.vib = j.vib;
      if (j.voice === 'on' || j.voice === 'off') opts.voice = j.voice;
      if (j.cam === 'game' || j.cam === 'tv') opts.cam = j.cam;
      if (j.replay === 'on' || j.replay === 'off') opts.replay = j.replay;
      if (TG.DRILLS[j.drill]) opts.drill = j.drill;
      if (typeof j.nick === 'string' && TG.idOk(j.nick)) opts.nick = TG.cleanId(j.nick);
      if (j.asked) opts.asked = 1;
    } catch (e) { /* storage may be unavailable; the defaults are fine */ }
  }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(opts)); } catch (e) { /* see load */ } }
  // My colours go to the renderer, to the little figure in the settings and, for an online match, to the other player.
  function applyKit() {
    const K = TG.KIT, o = online && NET.oppKit ? NET.oppKit : null;
    R.setKit({ shirt: opts.shirt, shorts: opts.shorts, racket: opts.racket }, o && K[o[0]] && K[o[1]] && K[o[2]] ? { shirt: o[0], shorts: o[1], racket: o[2] } : null);
    NET.kit = [opts.shirt, opts.shorts, opts.racket];
    if (el.kvShirt) { el.kvShirt.setAttribute('fill', K[opts.shirt]); el.kvShorts.setAttribute('fill', K[opts.shorts]); el.kvRacket.setAttribute('stroke', K[opts.racket]); }
  }
  // The chosen character: what it is like, and its six abilities as bars.
  function showChar(v) {
    const c = TG.CHARS[v] || TG.CHARS.all;
    NET.char = TG.CHARS[v] ? v : 'all';
    el.charNote.textContent = c.name + '. ' + c.note + ' 다음 경기부터 적용됩니다.';
    el.charStats.textContent = '';
    for (const k of Object.keys(TG.STAT_NAMES)) {
      const cell = document.createElement('div'), name = document.createElement('span'), bar = document.createElement('u'), fill = document.createElement('i');
      name.textContent = TG.STAT_NAMES[k] + ' ' + c.st[k]; fill.style.width = (c.st[k] * 20) + '%'; bar.appendChild(fill); cell.appendChild(name); cell.appendChild(bar); el.charStats.appendChild(cell);
    }
  }
  function setOpt(k, v, quiet) {
    opts[k] = v;
    document.querySelectorAll('.seg[data-opt="' + k + '"] button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    if (k === 'side' || k === 'size') { el.hud.classList.toggle('swap', opts.side === 'left'); el.hud.classList.toggle('big', opts.size === 'big'); }
    if (k === 'drill') el.drillNote.textContent = NOTES.drill[v];
    if (k === 'shirt' || k === 'shorts' || k === 'racket') applyKit();
    if (k === 'char') showChar(v);
    if (k === 'voice') { AU.voiceOn = v !== 'off'; if (!AU.voiceOn) AU.hush(); }
    if (k === 'cam' && mode !== 'replay') R.setCam(v);
    if (k === 'style') { const S = TG.STYLES[v]; el.styleNote.textContent = S ? S.plays + ' ' + S.soft : ''; el.styleNote.hidden = !S; }
    if (quiet) return;
    save(); if (NOTES[k] && k !== 'drill') el.optNote.textContent = NOTES[k][v]; AU.ui();
    if (k === 'vib' && v === 'on') buzz(18);
    if (k === 'surface') { R.setVenue(v); newDemo(); }
  }
  function syncSound() {
    AU.setMuted(!opts.sound);
    el.btnSound.textContent = el.btnSound2.textContent = opts.sound ? '소리 끄기' : '소리 켜기';
  }
  function setTouch(v) { if (touch === v) return; touch = v; el.hud.classList.toggle('touch', v); layout(); }

  /* ---------- layout ---------- */
  function layout() {
    const w = innerWidth, h = innerHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    const cs = getComputedStyle(document.documentElement), px = n => parseFloat(cs.getPropertyValue(n)) || 0;
    const st = px('--st'), sb = px('--sb');
    let r;
    if (h > w * 1.05) { // portrait: keep the court clear of the score bug and most of the thumb area
      const top = st + 72, bot = (touch ? 124 : 48) + sb;
      r = { x: 0, y: top, w, h: Math.max(160, h - top - bot) };
    } else {
      const left = mode === 'menu' && w >= 760 ? Math.min(500, w * 0.48) * 0.72 : 0; // the menu column covers the left
      r = { x: left, y: 8 + st, w: w - left, h: Math.max(160, h - 16 - st - sb - (touch ? 0 : 36)) };
    }
    R.resize(w, h, dpr, r);
  }

  /* ---------- score graphics ---------- */
  function board() {
    const s = match.score;
    if (match.practice) { // no score: what went in, and the run of them
      const d = match.drill, rows = [[TG.DRILLS[match.practice], d.ok + '/' + d.n], ['연속 성공', String(d.streak)]];
      for (let i = 0; i < 2; i++) { const row = el['r' + i]; row.classList.toggle('srv', i === 0); row.children[1].textContent = rows[i][0]; row.children[2].textContent = ''; row.children[3].textContent = rows[i][1]; }
      el.tag.textContent = d.best > 1 ? '최고 연속 ' + d.best : '연습';
      return;
    }
    for (let i = 0; i < 2; i++) {
      const row = el['r' + i];
      row.classList.toggle('srv', s.server === i);
      row.children[1].textContent = names[i];
      row.children[2].innerHTML = s.sets.map(g => '<span>' + g[i] + '</span>').join('');
      row.children[3].textContent = s.ptText(i);
    }
  }
  // big: across the court, for the moments when play has stopped anyway; otherwise a small one up by the scoreboard, clear of the play
  function banner(main, sub, tone, dur, big) {
    el.bMain.textContent = main; el.bSub.textContent = sub || '';
    el.banner.className = (tone || '') + (big ? ' big' : '');
    void el.banner.offsetWidth; // restart the sweep
    el.banner.classList.add('on');
    bannerLeft = dur;
  }
  function hint(text, dur) {
    if (!text) { el.hint.classList.remove('on'); hintLeft = 0; return; }
    el.hint.textContent = text; el.hint.classList.add('on'); hintLeft = dur || 5;
  }
  const chip = t => { el.chip.textContent = t; };
  function buzz(ms) { // a tick in the hand at contact, on the phone or the pad, where there is one
    if (opts.vib !== 'on') return;
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* not allowed here */ }
    try { const a = pad.gp && pad.gp.vibrationActuator; if (a && a.playEffect) a.playEffect('dual-rumble', { duration: Array.isArray(ms) ? 120 : ms * 5, strongMagnitude: 0.5, weakMagnitude: 0.7 }); } catch (e) { /* no rumble */ }
  }

  // The score as the umpire calls it, for the device's voice: the server's score first.
  function spoken(m, e) {
    const r = e.res, who = i => (i === 0 ? opts.nick || '플레이어' : names[1]), sc = m.score, s = sc.server, p = sc.pts, W = ['러브', '피프틴', '서티', '포티'];
    if (r.match) return '게임 세트 매치, ' + who(e.winner);
    if (r.set) return '게임 앤드 세트, ' + who(e.winner);
    if (r.game) return '게임, ' + who(e.winner);
    if (sc.tb) return p[s] + ' 대 ' + p[1 - s];
    if (p[0] >= 3 && p[1] >= 3) return p[0] === p[1] ? '듀스' : '어드밴티지 ' + (((p[0] > p[1]) ? 0 : 1) === s ? '서버' : '리시버');
    return W[p[s]] + ' ' + (p[0] === p[1] ? '올' : W[p[1 - s]]);
  }
  // Shoes on the court: a squeak when someone stops hard, and on clay the slide with its dust and the scuff it leaves.
  const foot = [{ v: 0, cool: 0, slid: 0 }, { v: 0, cool: 0, slid: 0 }];
  function footSounds(m, dt, quiet) {
    for (let i = 0; i < 2; i++) {
      const p = m.players[i], f = foot[i], v = Math.hypot(p.vx, p.vy), drop = f.v - v; f.cool -= dt;
      if (m.surf.key === 'clay') {
        const on = (p.slide || 0) > 0.5;
        if (on && !f.slid) { if (!quiet) AU.squeak(Math.min(1, v / 4), 'clay'); R.fx.bounce(p.x, p.y, 3, 'clay', false); }
        if (on && v > 0.8 && f.cool <= 0) { f.cool = 0.1; R.addMark(p.x + (Math.random() - 0.5) * 0.2, p.y + (Math.random() - 0.5) * 0.2); } // the scuff a slide leaves
        f.slid = on;
      } else if (drop > 0.2 && f.v > 3.2 && f.cool <= 0 && m.state === 'rally') { f.cool = 0.4; if (!quiet) AU.squeak(Math.min(1, drop / 0.45) * (i === 0 ? 1 : 0.6), m.surf.key); }
      f.v = v;
    }
  }
  function serveReady(m, e) {
    board(); chip('');
    if (!e.second) pointX = { tw: 0, jump: 0, kmh: 0, cord: 0, stake: e.stakes.level, server: e.server };
    const s = e.stakes.level;
    if (!m.practice) el.tag.textContent = e.second ? '세컨드 서브' : s === 3 ? '매치 포인트' : s === 2 ? '세트 포인트' : s === 1 ? '브레이크 포인트' : e.tb ? '타이브레이크' : '';
    const tight = !m.practice && (s > 0 || e.tb); el.tag.classList.toggle('hot', tight); // a big point: everybody's ball strays a little more
    if (tight && !tips.nerve && m === match) { tips.nerve = 1; m.after(1.2, () => { if (match === m && mode === 'play') hint('큰 포인트에서는 양쪽 모두 공이 조금 더 흩어집니다. 평소보다 안전하게 치세요.', 5); }); }
    if (e.server === 0) {
      if (tips.serve < 2) hint(touch ? '아무 버튼으로 공을 띄우세요. 칠 때 누르는 버튼이 구질입니다: 플랫은 빠르게, 탑스핀은 안전하게.' : 'Space로 공을 띄우세요. 칠 때 J는 플랫, Space는 킥, K는 슬라이스 서브.', 7);
    } else if (m.practice) { /* the coach does not serve */ }
    else if (tips.recv < 2) {
      tips.recv++; hint(opts.assist === 'real' ? '노란 원은 공이 튀는 자리, 점선 기둥은 공이 내 자리에 올 때의 높이입니다. 기둥 옆에서 버튼을 누르고 있다가, 고리가 닫히는 순간 떼세요.' : '노란 원은 공이 튀는 자리, 점선 기둥은 공이 내 자리에 올 때의 높이입니다. 기둥 옆에 서서 버튼을 미리 눌러 두세요.', 7);
      if (m.players[1].L) m.players[1].ai.wait = Math.max(m.players[1].ai.wait, 3); // the CPU waits while this is read
    }
    else if (touch && !tips.aim && m.stats[0].points + m.stats[1].points >= 1) { tips.aim = 1; hint('샷 버튼을 누른 채 엄지를 밀면 그쪽으로 칩니다. 스틱은 움직이는 데만 쓰면 됩니다.', 7); }
    else if (tips.more < TIPS.length && m.stats[0].points + m.stats[1].points >= 2) hint(TIPS[tips.more++], 6);
  }
  // The numbers a broadcast shows: errors here are the unforced ones, the player's own.
  function statRows(full) {
    const a = match.stats[0], b = match.stats[1];
    const pct = t => (t.first ? Math.round((t.firstIn / t.first) * 100) + '%' : '–'), kmh = t => (t.maxServe ? t.maxServe + ' km/h' : '–'), bp = t => t.bpWon + '/' + t.bp;
    const rows = [['', names[0], names[1]], ['에이스', a.aces, b.aces], ['위너', a.winners, b.winners], ['범실', a.unforced, b.unforced], ['첫 서브 성공', pct(a), pct(b)], ['브레이크 포인트', bp(a), bp(b)]];
    if (full) { rows.splice(1, 0, ['득점', a.points, b.points]); rows.splice(3, 0, ['더블 폴트', a.df, b.df]); rows.push(['최고 서브', kmh(a), kmh(b)]); }
    return rows;
  }
  function fillStats(box, rows) {
    box.textContent = '';
    rows.forEach((r, i) => {
      const row = document.createElement('div');
      if (!i) row.className = 'hd';
      for (const [tag, text] of [['b', r[1]], ['span', r[0]], ['b', r[2]]]) { const c = document.createElement(tag); c.textContent = String(text); row.appendChild(c); }
      box.appendChild(row);
    });
  }
  // Between games at a changeover: the match so far, for a few seconds.
  function showChange(setOver, m) {
    el.coTitle.textContent = setOver ? '세트 종료' : '체인지오버';
    fillStats(el.coStats, statRows(false)); el.co.classList.add('on');
    m.after(3.1, () => el.co.classList.remove('on'));
  }
  // A close call, seen from above: the lines at their real width and the ball's mark where it came down.
  let eyeT = 0;
  function showEye(eye) {
    const cv = el.eyeCv, W = 150, H = 104, d = Math.min(2, window.devicePixelRatio || 1), S = 300, C = TG.COURT, col = R.colors(), t = 0.05;
    cv.width = W * d; cv.height = H * d;
    const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0);
    let cx = eye.x, cy = eye.y; // centred on the line that decided it
    if (eye.line === 'side') cx = Math.sign(eye.x) * C.halfW; else if (eye.line === 'centre') cx = 0; else cy = Math.sign(eye.y) * (eye.line === 'base' ? C.halfL : C.service);
    const X = x => W / 2 + (x - cx) * S, Y = y => H / 2 - (y - cy) * S;
    const box = (x0, y0, x1, y1, f) => { c.fillStyle = f; c.fillRect(X(Math.min(x0, x1)), Y(Math.max(y0, y1)), Math.abs(x1 - x0) * S, Math.abs(y1 - y0) * S); };
    c.fillStyle = col.apron; c.fillRect(0, 0, W, H);
    box(-C.halfW, -C.halfL, C.halfW, C.halfL, col.court);
    for (const g of [-1, 1]) { box(g * C.halfW, -C.halfL, g * (C.halfW - t), C.halfL, col.line); box(-C.halfW, g * C.halfL, C.halfW, g * (C.halfL - t), col.line); box(-C.halfW, g * C.service, C.halfW, g * (C.service - t), col.line); }
    box(-t / 2, -C.service, t / 2, C.service, col.line);
    const upright = eye.line === 'side' || eye.line === 'centre'; // across the line the mark is exactly as wide as the rule's "touching"
    c.fillStyle = 'rgba(8,16,24,0.8)'; c.beginPath(); c.ellipse(X(eye.x), Y(eye.y), (upright ? TG.LINE : 0.066) * S, (upright ? 0.066 : TG.LINE) * S, 0, 0, Math.PI * 2); c.fill();
    el.eyeTxt.textContent = (eye.m >= 0 ? '인 · ' : '아웃 · ') + Math.max(1, Math.round(Math.abs(eye.m) * 1000)) + 'mm';
    el.eye.className = 'on ' + (eye.m >= 0 ? 'in' : 'out');
    clearTimeout(eyeT); eyeT = setTimeout(() => { el.eye.className = ''; }, 2700);
  }
  function showResult() {
    const s = match.score, a = match.stats[0], b = match.stats[1], win = s.winner === 0;
    const rows = statRows(true);
    el.resTitle.textContent = win ? '승리' : '패배';
    el.result.classList.toggle('lost', !win);
    el.resScore.textContent = s.sets.map(g => g[0] + '–' + g[1]).join('   ');
    el.resStats.textContent = '';
    fillStats(el.resStats, rows);
    el.resRally.textContent = '가장 긴 랠리 ' + match.longest + '타';
    el.resNet.textContent = ''; el.btnAgain.disabled = false; el.btnAgain.textContent = online ? '한 판 더' : '다시 하기';
    el.btnHi.hidden = !!online || !clips.length; el.btnHi.textContent = '하이라이트 보기 (' + clips.length + ')';
    el.result.hidden = false; el.btnAgain.focus({ preventScroll: true });
  }

  /* ---------- replays, highlights and the caption between games ---------- */
  // Matches against the computer are recorded as they go. A point worth seeing again is shown once more, slowly and from
  // closer in; the best few of the match can be watched in a row from the result screen.
  let rec = null, replay = null, replayDone = null, replayBack = 'play', replayHold = 0, rview = null, clips = [], lastClip = null, sinceReplay = 9, reel = null;
  let pointX = { tw: 0, jump: 0, kmh: 0, cord: 0, stake: 0, server: 0 };
  function flash() { if (R.fx.calm) return; el.flash.classList.remove('on'); void el.flash.offsetWidth; el.flash.classList.add('on'); }
  function keepClip(c) { clips.push(c); if (clips.length > 5) { let w = 0; for (let i = 1; i < clips.length; i++) if (clips[i].score < clips[w].score) w = i; clips.splice(w, 1); } }
  // The point just played, cut out of the recording 0.65 s after it ended (the ball has come down again by then).
  function cutPoint(m, e, rt, x) {
    const s = rec.strokes(), end = rec.t, r = e.res;
    if (!s.last) return null;
    let t0 = s.last - (s.kind === 'serve' ? 1.2 : 0.95);                                  // the toss, or the wind-up
    if (s.prev && s.kind !== 'serve' && end - (s.prev - 0.35) <= 3.8) t0 = s.prev - 0.35;  // and the shot it answered, when that fits
    const g = m.score.sets[m.score.sets.length - 1] || [0, 0];
    return rec.cut(Math.max(t0, end - 5), end, s.last, { caption: rt.caption, score: rt.score, server: x.server, mine: e.winner === 0,
      ctx: (r.match ? '매치 포인트' : r.set ? '세트 포인트' : x.stake === 1 && r.game ? '브레이크 포인트' : m.score.sets.length + '세트 ' + g[0] + '–' + g[1]) });
  }
  function startReplay(clip, done, label) {
    if (!match || !clip || (mode !== 'play' && mode !== 'over')) return false;
    replay = new TG.Replay(clip, match); replayDone = done || null; replayBack = mode; mode = 'replay'; replayHold = 0; rview = null; sinceReplay = 0;
    for (const k in keys) keys[k] = false;
    el.banner.classList.remove('on'); bannerLeft = 0; hint(''); el.co.classList.remove('on'); el.lt.classList.remove('on');
    el.rp.firstElementChild.textContent = label ? '하이라이트' : '리플레이';
    el.rpCap.textContent = (label ? label + ' · ' : '') + (clip.mine ? '나' : names[1]) + (clip.caption ? ' · ' + clip.caption : '');
    el.rpSkip.textContent = touch ? '화면을 누르면 넘어갑니다' : '아무 키나 누르면 넘어갑니다';
    el.rp.classList.add('on'); el.hud.classList.add('replay'); flash();
    R.fx.clear(); R.trail.length = 0; R.setCam('tv');
    AU.swoosh(); AU.crowd(0.5);
    return true;
  }
  // stop: leave the highlights altogether instead of going on to the next one
  function endReplay(stop) {
    if (mode !== 'replay') return;
    const d = replayDone; replay = null; replayDone = null;
    el.rp.classList.remove('on'); el.hud.classList.remove('replay'); flash();
    R.view = null; R.setCam(opts.cam); R.fx.clear(); R.trail.length = 0;
    mode = replayBack; last = performance.now(); acc = 0;
    if (reel) { if (!stop && ++reel.i < clips.length) { playReel(); return; } reel = null; el.result.hidden = false; el.btnHi.focus({ preventScroll: true }); return; }
    if (d) d();
  }
  let skipAt = 0; // the tap that moves a replay on is not also a shot
  function skipReplay(stop) { if (replay && replay.shown > 0.4) { skipAt = performance.now(); endReplay(stop); } }
  function playReel() { const c = clips[reel.i]; startReplay(c, null, (reel.i + 1) + '/' + clips.length + (c.ctx ? ' · ' + c.ctx : '')); }
  function replayFrame(dt, now) {
    const rp = replay;
    if (!rp.done) rp.update(dt); else if ((replayHold += dt) > 0.35) { endReplay(false); return; }
    if (rp.events.length) for (const e of rp.events.splice(0)) {
      if (e.type === 'hit') R.fx.spark(e.x, e.y, e.z, e.power > 0);
      else if (e.type === 'bounce') { if (!e.silent) R.fx.bounce(e.x, e.y, e.v, match.surf.key, e.line); }
      else if (e.type === 'net') R.fx.netHit(e.x, e.cord ? 0.5 : 1);
    }
    R.fx.update(dt * rp.rate());
    // The replay camera: in close, following the ball, and staying with the player around the stroke that decided the point.
    const b = rp.ball, h = rp.players[b.lastHitter === 0 || b.lastHitter === 1 ? b.lastHitter : rp.score.server], held = b.mode !== 'play' || b.gone;
    const qh = R.P(h.x, h.y, 1.1), qb = held ? qh : R.P(b.x, b.y, Math.min(b.z, 2.6));
    const stay = held ? 1 : Math.abs(rp.t - rp.clip.key) < 0.45 ? 0.7 : 0.2, far = Math.min(1, Math.max(0, ((held ? h.y : b.y) + 12) / 24));
    const net = R.P(0, 0, 0.5), tx = qb[0] + (qh[0] - qb[0]) * stay, ty0 = qb[1] + (qh[1] - qb[1]) * stay, ty = ty0 + (net[1] - ty0) * 0.3, tz = (1.5 + 0.55 * far) * (innerHeight > innerWidth * 1.05 ? 0.9 : 1); // aimed a little towards the net: where the ball is going
    if (!rview) rview = { x: tx, y: ty, z: tz };
    else { const k = 1 - Math.exp(-dt / 0.28), kz = 1 - Math.exp(-dt / 0.7); rview.x += (tx - rview.x) * k; rview.y += (ty - rview.y) * k; rview.z += (tz - rview.z) * kz; }
    R.view = rview;
    R.draw(rp, now / 1000, { assist: false });
  }
  // One line of the match's numbers after a game, the way a broadcast drops one in: a different one each time.
  let ltN = 0, ltT = 0;
  function lowerThird() {
    if (!match || mode !== 'play') return;
    const a = match.stats[0], b = match.stats[1], pct = t => Math.round((t.firstIn / t.first) * 100) + '%', n = names;
    const list = [
      a.first >= 4 && b.first >= 4 ? ['첫 서브 성공률', n[0] + ' ' + pct(a) + ' · ' + n[1] + ' ' + pct(b)] : null,
      a.winners + b.winners + a.unforced + b.unforced >= 4 ? ['위너 / 범실', n[0] + ' ' + a.winners + ' / ' + a.unforced + ' · ' + n[1] + ' ' + b.winners + ' / ' + b.unforced] : null,
      a.bp + b.bp > 0 ? ['브레이크 포인트', n[0] + ' ' + a.bpWon + '/' + a.bp + ' · ' + n[1] + ' ' + b.bpWon + '/' + b.bp] : null,
      match.longest >= 6 ? ['가장 긴 랠리', match.longest + '타'] : null,
      a.maxServe || b.maxServe ? ['최고 서브', n[0] + ' ' + (a.maxServe ? a.maxServe + ' km/h' : '–') + ' · ' + n[1] + ' ' + (b.maxServe ? b.maxServe + ' km/h' : '–')] : null,
      a.aces + b.aces > 0 ? ['에이스', n[0] + ' ' + a.aces + ' · ' + n[1] + ' ' + b.aces] : null,
    ].filter(Boolean);
    if (!list.length) return;
    const it = list[ltN++ % list.length];
    el.ltK.textContent = it[0]; el.ltV.textContent = it[1]; el.lt.classList.add('on');
    clearTimeout(ltT); ltT = setTimeout(() => el.lt.classList.remove('on'), 3800);
  }

  /* ---------- what the match reports ---------- */
  function on(m, e, quiet) {
    const fx = R.fx;
    switch (e.type) {
      case 'hit':
        fx.spark(e.x, e.y, e.z, e.power > 0);
        if (e.kind === 'smash') fx.kick(5); else if (e.power) fx.kick(3.5);
        if (quiet) break;
        if (e.wing === 'tw') pointX.tw = 1; else if (e.kind === 'smash' && e.z > 2.95) pointX.jump = 1;
        if (e.wing === 'tw') banner('트위너!', e.pid === 0 ? '다리 사이로 받아쳤습니다' : names[1] + '의 다리 사이 샷', e.pid === 0 ? 'good' : '', 1.1);
        else if (e.kind === 'smash' && e.z > 2.95) banner('점프 스매시!', e.pid === 0 ? '뛰어올라 내리쳤습니다' : names[1] + '의 점프 스매시', e.pid === 0 ? 'good' : '', 1.1);
        AU.hit(e.kind, e.power, e.speed, e.shank);
        if (e.kind === 'serve') AU.crowd(0.25); else if (m.rallyHits >= 4) AU.crowd(Math.min(1, 0.3 + m.rallyHits * 0.06)); // the stands rise with a rally
        if (e.pid === 0) {
          buzz(e.power ? 24 : e.jam > 0.45 || e.stretch > 0.6 ? [8, 40, 8] : 10);
          if (m.assist === 'real' && e.kind !== 'serve') R.meter = { t: performance.now() / 1000, v: e.tim };
          // how the ball was met, when it was not met well
          const how = e.kind === 'serve' ? '' : e.shank ? '빗맞음' : e.jam > 0.45 ? '몸에 막힘' : e.stretch > 0.6 ? '겨우 닿음' : e.ret > 0.5 ? '서브에 밀림' : e.run > 0.55 ? '뛰면서 침' : e.tim > 0.4 ? '늦음' : e.tim < -0.4 ? '빠름' : '';
          if (e.power && e.kind !== 'serve') fx.text(e.x, e.y, e.z + 0.9, '강타!', '#ffba54', 22, 0.8);
          else if (how) fx.text(e.x, e.y, e.z + 0.9, how, '#f4f1e6', 18, 0.8);
        }
        // every ball at its real speed, with the spin actually on it
        if (e.kind !== 'serve') chip((m.rallyHits >= 4 ? m.rallyHits + '타 · ' : '') + Math.round(e.speed * 3.6) + ' km/h' + (Math.abs(e.rpm) >= 400 ? ' · ' + (e.rpm > 0 ? '탑스핀 ' : '백스핀 ') + Math.round(Math.abs(e.rpm) / 100) * 100 : ''));
        break;
      case 'bounce':
        if (e.silent) break;
        fx.bounce(e.x, e.y, e.v, m.surf.key, e.line);
        if (m.surf.key === 'clay' && e.v > 2) R.addMark(e.x, e.y);
        if (!quiet) AU.bounce(e.v, m.surf.key);
        break;
      case 'net': fx.netHit(e.x, e.cord ? 0.5 : 1); if (!quiet) { if (e.cord) pointX.cord = 1; AU.net(e.cord); if (e.cord && m.state === 'rally') AU.gasp(0.7); } break;
      case 'wall': if (!quiet) AU.wall(); break;
      case 'whiff': if (!quiet) AU.swoosh(); break;
      case 'toss':
        hideScout(false);
        if (quiet) break;
        AU.crowd(0); AU.hush(); // quiet, please
        el.lt.classList.remove('on');
        AU.toss();
        if (e.pid === 0 && tips.serve < 2) hint(touch ? '고리가 공에 닿는 순간 다시 누르세요.' : '고리가 공에 닿는 순간 다시 Space.', 3);
        break;
      case 'serve':
        if (quiet) break;
        chip((e.second ? '세컨드 서브 ' : '서브 ') + e.kmh + ' km/h'); hint(''); // hints never cover a live ball
        pointX.kmh = e.kmh;
        R.speed = { text: e.kmh + ' km/h', t: performance.now() / 1000 };
        if (e.pid === 0) {
          const p = m.players[0];
          tips.serve++;
          fx.text(p.x, p.y, 3.1, e.q >= 0.97 ? 'PERFECT' : e.q >= 0.7 ? 'GOOD' : e.q >= 0.35 ? 'OK' : 'WEAK', e.q >= 0.97 ? '#ffba54' : e.q >= 0.7 ? '#dcf43a' : '#f4f1e6', 24, 0.9);
        }
        break;
      case 'serveReady': if (!quiet) serveReady(m, e); break;
      case 'call':
        if (quiet) break;
        if (e.what === 'fault') { banner('폴트', e.why === 'net' ? '네트에 걸렸습니다' : '서비스 박스 밖', e.server === 0 ? 'bad' : '', 1.1); AU.call('fault'); if (e.eye) showEye(e.eye); }
        else if (e.what === 'time') { banner('시간 초과', e.warning ? '경고입니다. 다음부터는 첫 서브를 잃습니다' : e.second ? '포인트를 잃었습니다' : '첫 서브를 잃었습니다', 'bad', 1.5); AU.call('fault'); }
        else { banner('렛', '네트를 스쳤습니다. 다시 서브', '', 1.1); AU.call('let'); }
        break;
      case 'point': {
        if (quiet) break;
        const mine = e.winner === 0, r = e.res, tone = mine ? 'good' : 'bad';
        if (e.reason !== 'time') banner({ out: '아웃', net: '네트', winner: '위너', ace: '에이스', df: '더블 폴트' }[e.reason], mine ? '내 득점' : names[1] + ' 득점', tone, 0.95);
        if (e.eye) showEye(e.eye);
        if (e.change) m.after(2.75, () => showChange(r.set, m));
        AU.call(e.reason); hint('');
        const big = e.reason === 'ace' || e.reason === 'winner' || e.rally >= 8;
        // the stands: louder for a winner, a long rally and a big point, and a gasp first when it was a matter of millimetres
        const lv = Math.min(1, (mine ? 0.45 : 0.25) + (big ? 0.2 : 0) + Math.min(0.25, e.rally * 0.02) + (r.match ? 0.4 : r.set ? 0.25 : r.game ? 0.1 : 0));
        if (e.eye && Math.abs(e.eye.m) < 0.06) AU.gasp(0.9);
        m.after(0.2, () => { AU.applause(lv); if (lv > 0.7) AU.roar(lv); AU.crowd(0.4 + 0.4 * lv); });
        m.after(2.4, () => AU.crowd(0.35));
        if (r.match && !online) slow = 1.3; // slow motion would pull the two screens apart
        if (rec && m === match) {
          const x = pointX, rt = TG.rateReplay(e, x);
          sinceReplay++; lastClip = null;
          if (rt.score >= 3) m.after(0.65, () => {
            const clip = cutPoint(m, e, rt, x);
            if (!clip) return;
            keepClip(clip);
            if (r.match) lastClip = clip; // shown before the result
            else if (opts.replay !== 'off' && (rt.score >= 6 || sinceReplay >= 4)) m.after(1.45, () => startReplay(clip));
          });
          if (r.game && !r.set && !r.match && !e.change) m.after(2.9, lowerThird);
        }
        m.after(1.05, () => {
          board();
          const w = names[e.winner];
          if (r.match) { banner('게임 · 세트 · 매치', w, tone, 1.7, true); AU.jingle(mine ? 'win' : 'lose'); }
          else if (r.set) { banner('세트', w, tone, 1.6, true); AU.jingle('set'); }
          else if (r.game) { banner('게임', w, tone, 1.5); AU.jingle('game'); }
          else { const c = m.score.callText(names); banner(c.main, c.sub, '', 1.05); }
          if (!m.practice) AU.say(spoken(m, e));
        });
        break;
      }
      case 'feedReady':
        if (quiet) break;
        board();
        if (!e.n) hint(m.practice === 'net' ? '네트 앞에 서서, 공이 튀기 전에 받으세요.' : touch ? '코치가 공을 줍니다. 버튼을 누른 채 엄지를 밀면 그쪽으로 칩니다.' : '코치가 공을 줍니다. 점수는 없으니 마음껏 쳐 보세요.', 6);
        break;
      case 'rep': {
        if (quiet) break;
        board();
        if (!e.counted) break;
        const C = TG.COURT, L = e.land, f = v => (Math.round(v * 10) / 10).toFixed(1) + 'm';
        let main = e.ok ? '인' : e.reason === 'net' ? '네트' : e.reason === 'miss' ? '놓쳤습니다' : e.serve ? '폴트' : '아웃', sub = '';
        if (e.ok) sub = e.serve ? e.kmh + ' km/h' : L ? (C.halfL - Math.abs(L.y) < 2 ? '깊게 들어갔습니다 · ' : Math.abs(L.y) < C.service ? '짧았습니다 · ' : '') + '베이스라인 ' + f(C.halfL - Math.abs(L.y)) + ' 앞' : '';
        else if (e.reason === 'net') sub = '네트를 넘지 못했습니다';
        else if (e.reason === 'miss') sub = '공이 두 번 튀었습니다';
        else if (L) { const far = Math.abs(L.y) - (e.serve ? C.service : C.halfL), wide = Math.abs(L.x) - C.halfW; sub = far > 0 && far >= wide ? f(far) + ' 길었습니다' : wide > 0 ? '옆으로 ' + f(wide) + ' 나갔습니다' : '서비스 박스를 벗어났습니다'; }
        banner(main, sub, e.ok ? 'good' : 'bad', 0.85);
        if (!e.ok && e.reason !== 'miss') AU.call(e.reason === 'net' ? 'net' : 'out'); else if (e.ok) AU.ui();
        if (e.ok && e.streak > 0 && e.streak % 10 === 0) m.after(0.2, () => AU.applause(0.6));
        hint('');
        break;
      }
      case 'over': {
        if (quiet) break;
        const fin = () => { mode = 'over'; AU.ambient(false); showResult(); };
        if (!(lastClip && opts.replay !== 'off' && startReplay(lastClip, fin))) fin(); // the last point once more, then the result
        break;
      }
    }
  }

  /* ---------- screens ---------- */
  function newDemo() { demo = new TG.Match({ demo: true, surface: opts.surface, format: 'set1', server: Math.random() < 0.5 ? 1 : 0 }); R.fx.clear(); R.trail.length = 0; }
  function begin(oppName) { // a match object is in place: show it
    names = ['나', oppName || '상대'];
    R.setVenue(match.surf.key); R.fx.clear(); R.trail.length = 0;
    mode = 'play'; tips = { serve: 0, recv: 0, more: 0 }; slow = 0; acc = 0; mainLabel = ''; lastState = '';
    rec = !online && !match.practice && TG.Recorder ? new TG.Recorder() : null; replay = null; reel = null; clips = []; lastClip = null; sinceReplay = 9; ltN = 0;
    R.view = null; R.setCam(opts.cam); el.rp.classList.remove('on'); el.lt.classList.remove('on'); el.hud.classList.remove('replay');
    for (const s of [el.menu, el.help, el.pause, el.result, el.online, el.idSheet, el.lost, el.setup, el.drill]) s.hidden = true;
    el.hud.hidden = false; el.hud.classList.toggle('touch', touch); el.hud.classList.toggle('drill', !!match.practice);
    board(); chip(''); hint(''); el.tag.textContent = ''; el.eye.className = ''; el.co.classList.remove('on'); el.scout.classList.remove('on'); clearTimeout(scoutT); R.speed = null; clockTxt = '';  el.clock.textContent = '';
    layout();
    const S = match.players[1].S; // say how this opponent plays, so there is something to plan against
    if (match.practice) banner('연습 코트', TG.DRILLS[match.practice] + ' · ' + match.surf.name + ' 코트', '', 1.8, true);
    else banner(names[0] + ' vs ' + names[1], (online && TG.CHARS[NET.oppChar] ? '상대 ' + TG.CHARS[NET.oppChar].name + ' · ' : '') + (S ? S.name + (match.players[1].lefty ? ' · 왼손' : '') + ' · ' : '') + match.surf.name + ' 코트 · ' + match.format.name, '', S ? 2.4 : 1.7, true);
  }
  // What kind of player is across the net: how it builds a point and where it comes apart. Shown for a few seconds as the match
  // starts, without getting in the way of the controls, and kept in the pause sheet with what it has worked out about the player.
  let scoutT = 0;
  function showScout(m) {
    const sc = m.scout && m.scout(); if (!sc || m.state !== 'preServe' || m.ball.mode !== 'held') return; // only while nothing is happening yet
    el.scTitle.textContent = '상대 분석 · ' + m.level.name + ' ' + sc.name;
    el.scPlays.textContent = sc.plays; el.scSoft.textContent = sc.soft; el.scout.classList.add('on');
    clearTimeout(scoutT); scoutT = setTimeout(() => el.scout.classList.remove('on'), 9000);
  }
  // Gone as soon as play starts. A shot button puts it away early, and an opponent waiting to serve then gets on with it.
  function hideScout(skip) {
    if (!el.scout.classList.contains('on')) return;
    el.scout.classList.remove('on'); clearTimeout(scoutT);
    if (skip && match && !online && match.state === 'preServe' && match.score.server === 1) { const a = match.players[1].ai; a.wait = Math.min(a.wait, 0.6); }
  }
  function fillPauseScout() {
    const sc = !online && match && !match.practice && match.scout ? match.scout() : null;
    el.pauseScout.hidden = !sc; if (!sc) return;
    el.psTitle.textContent = '상대 분석 · ' + match.level.name + ' ' + sc.name; el.psPlays.textContent = sc.plays; el.psSoft.textContent = sc.soft;
    const wing = { bh: '백핸드', fh: '포핸드' }, to = { bh: '백핸드 쪽', body: '몸 쪽', fh: '포핸드 쪽' };
    el.psReads.textContent = (sc.reads ? '상대가 내 ' + wing[sc.reads] + '에서 실수가 많다고 보고 그쪽을 노립니다. ' : '') + (sc.serveTo ? '서브는 잘 통한 ' + to[sc.serveTo] + '으로 더 자주 넣습니다.' : '');
    el.psReads.hidden = !el.psReads.textContent;
  }
  function startMatch(snap) {
    if (online) { NET.leave(); online = null; applyKit(); }
    AU.init(); syncSound(); AU.ambient(true); AU.ui();
    match = new TG.Match({ level: opts.level, surface: opts.surface, format: opts.format, assist: opts.assist, style: opts.style, left: opts.hand === 'left', char: opts.char, server: !snap && Math.random() < 0.5 ? 1 : 0 }); // a coin toss for the first serve
    const fresh = !snap;
    if (snap) match.restore(snap);
    begin(match.level.name);
    if (fresh) { const m = match; m.after(2.55, () => { if (match === m && mode !== 'menu') banner('코인 토스', m.score.server === 0 ? '내가 먼저 서브합니다' : names[1] + ' 서브로 시작합니다', '', 1.5, true); }); m.after(4.2, () => { if (match === m && mode !== 'menu') showScout(m); }); }
  }
  function startPractice() {
    if (online) { NET.leave(); online = null; applyKit(); }
    AU.init(); syncSound(); AU.ambient(false); AU.ui();
    match = new TG.Match({ practice: opts.drill, surface: opts.surface, assist: opts.assist, left: opts.hand === 'left', char: opts.char, level: 'pro' });
    begin('코치');
  }
  // An online match: the host runs the real one, the guest shows what the host publishes.
  function startOnline(info) {
    online = info.role; applyKit();
    AU.init(); syncSound(); AU.ambient(true);
    if (online === 'host') {
      match = new TG.Match({ versus: true, surface: info.surface, format: info.format, server: Math.random() < 0.5 ? 1 : 0, left: opts.hand === 'left', char: opts.char, char1: TG.CHARS[NET.oppChar] ? NET.oppChar : 'all' });
      if (NET.oppLeft) { const q = match.players[1]; q.lefty = true; q.hand = -q.hand; } // the other player's own choice of hand
      match.level = { key: 'rival', name: info.name };
    } else match = new TG.RemoteMatch({ surface: info.surface, format: info.format, name: info.name, char: opts.char });
    begin(info.name);
  }
  function showPause() {
    mode = 'pause'; el.pause.hidden = false; AU.ambient(false); AU.hush();
    for (const k in keys) keys[k] = false;
    el.btnRestart.hidden = !!online;
    el.pauseNote.textContent = online ? '상대 화면도 함께 멈춥니다. 둘 중 누구든 다시 시작할 수 있습니다.' : '';
    fillPauseScout();
    el.btnResume.focus({ preventScroll: true });
  }
  function hidePause() {
    AU.init(); AU.ambient(!(match && match.practice));
    mode = 'play'; el.pause.hidden = true; el.help.hidden = true; el.setup.hidden = true; last = performance.now();
  }
  function pause() {
    if (mode === 'replay') endReplay(true);
    if (mode !== 'play') return;
    if (!online) { showPause(); return; }
    NET.setPaused(true); // both screens stop once the host has it
    if (online === 'host') showPause(); else NET.guestSend(match, true);
  }
  function resume() {
    if (mode !== 'pause') return;
    if (!online) { hidePause(); return; }
    NET.setPaused(false);
    if (online === 'host') hidePause(); else NET.guestSend(match, true);
  }
  function toMenu() {
    if (online) { NET.leave(); online = null; applyKit(); }
    mode = 'menu'; match = null; rec = null; replay = null; reel = null; clips = []; AU.ambient(false); R.view = null;
    el.hud.hidden = el.pause.hidden = el.result.hidden = el.help.hidden = el.lost.hidden = el.online.hidden = el.idSheet.hidden = el.setup.hidden = el.drill.hidden = true; el.menu.hidden = false;
    R.setVenue(opts.surface); newDemo(); layout();
  }

  /* ---------- online: my ID, and a match against a friend's ID ---------- */
  let wantVs = '', idNext = '', takenShown = false, stallShown = false, rosterKey = ''; // wantVs: the ID an invitation link asked for
  function renderLobby() {
    const N = NET, f = N.from;
    if (wantVs && N.state === 'idle' && N.link === 'up') { // opened from a friend's invitation: ask them for the match straight away
      const to = wantVs; wantVs = '';
      if (!TG.sameId(to, opts.nick)) { el.friend.value = to; N.call(to, opts.surface, opts.format); return; }
    }
    const plain = mode === 'menu' && el.idSheet.hidden, here = N.lobby === 'host' || N.lobby === 'member', free = N.roster.filter(r => !r.busy).length;
    el.btnOnline.textContent = '친구와 온라인 대전' + (here && N.roster.length ? ' · ' + N.roster.length + '명 접속' + (free ? '' : ' (경기 중)') : '');
    if (el.online.hidden && plain && (N.state === 'ringing' || (N.link === 'taken' && !takenShown))) { openOnline(); return; } // somebody is asking, or the ID is in use
    if (el.online.hidden) return;
    let status;
    if (!opts.nick) status = '먼저 내 아이디를 정하세요. 한글, 영문, 숫자로 2~10자입니다.';
    else if (N.link === 'taken') { status = '‘' + opts.nick + '’ 아이디는 지금 다른 사람이 쓰고 있습니다. 다른 아이디로 바꿔 주세요.'; takenShown = true; }
    else if (N.state === 'calling') status = '‘' + N.to + '’ 님에게 대전을 신청했습니다. 수락을 기다리는 중…';
    else if (N.state === 'ringing') status = '';
    else if (N.link === 'down') status = '서버에 연결되지 않았습니다. 인터넷 연결을 확인해 주세요. 계속 다시 시도하고 있습니다.';
    else if (N.link !== 'up') status = '서버에 연결하는 중입니다…';
    else status = N.note || (here && N.roster.length ? '상대를 골라 신청하세요.' : '');
    el.netStatus.textContent = status;
    el.ring.hidden = N.state !== 'ringing'; el.dial.hidden = N.state === 'ringing';
    if (f) el.ringText.textContent = '‘' + f.id + '’ 님이 대전을 신청했습니다. ' + TG.SURFACES[f.surface].name + ' 코트 · ' + TG.FORMATS[f.format].name;
    // who is online, each with a button to ask them; rebuilt only when something in it changes, so a tap is never lost to a redraw
    const can = N.state === 'idle' && N.link === 'up';
    const key = [N.lobby, N.state, N.to, can].join('|') + '|' + N.roster.map(r => r.id + (r.busy ? '*' : '')).join(',');
    el.rosterN.textContent = here ? N.roster.length + '명' : '';
    if (key !== rosterKey) {
      rosterKey = key; el.roster.textContent = '';
      const sorted = N.roster.slice().sort((a, b) => (a.busy - b.busy) || a.id.localeCompare(b.id));
      for (const r of sorted) {
        const row = document.createElement('div'), name = document.createElement('b'), mineCall = N.state === 'calling' && TG.sameId(N.to, r.id);
        row.className = 'row' + (r.busy ? ' busy' : ''); row.setAttribute('role', 'listitem'); name.textContent = r.id; row.appendChild(name);
        if (r.busy || mineCall) { const st = document.createElement('span'); st.className = 'st'; st.textContent = mineCall ? '수락을 기다리는 중…' : '경기 중'; row.appendChild(st); }
        if (!r.busy || mineCall) {
          const b = document.createElement('button'); b.type = 'button'; b.dataset.id = r.id; b.textContent = mineCall ? '취소' : '신청';
          if (mineCall) b.className = 'off'; else b.disabled = !can;
          row.appendChild(b);
        }
        el.roster.appendChild(row);
      }
      if (!sorted.length) {
        const none = document.createElement('p'); none.className = 'none';
        none.textContent = N.lobby === 'down' ? '접속자 목록에 연결하지 못했습니다. 계속 다시 시도합니다. 아래에서 아이디로 직접 신청할 수도 있습니다.'
          : N.lobby === 'full' ? '접속자가 많아 목록에 들어가지 못했습니다. 아래에서 아이디로 직접 신청해 주세요.'
          : here ? '지금 접속한 다른 사람이 없습니다. 초대 링크를 보내면 친구가 바로 들어올 수 있습니다.' : '접속자 목록을 불러오는 중…';
        el.roster.appendChild(none);
      }
    }
    el.btnCall.textContent = N.state === 'calling' ? '신청 취소' : '대전 신청';
    el.btnCall.disabled = !(N.state === 'calling' || (N.state === 'idle' && N.link === 'up'));
    el.friend.disabled = N.state === 'calling'; el.nick.disabled = N.state === 'calling' || N.state === 'ringing';
    el.btnInvite.disabled = !opts.nick;
    el.netDiag.textContent = N.diag() || (N.state === 'ringing' ? '' : '신청한 사람이 메뉴에서 고른 설정으로 합니다. 내 설정: ' + TG.SURFACES[opts.surface].name + ' 코트 · ' + TG.FORMATS[opts.format].name);
  }
  function goOnline(again) { NET.left = opts.hand === 'left'; if (NET.ok && opts.nick) NET.start(opts.nick, again); }
  function setId(v) {
    const id = TG.cleanId(v);
    if (!TG.idOk(id)) return false;
    if (id !== opts.nick) takenShown = false;
    opts.nick = id; opts.asked = 1; save(); el.nick.value = id; goOnline();
    return true;
  }
  function openOnline(byHand) {
    if (!opts.nick) { openId('online'); return; }
    el.help.hidden = el.setup.hidden = el.drill.hidden = true;
    el.online.hidden = false; NET.note = ''; el.nick.value = opts.nick; goOnline(byHand === true); renderLobby();
    (NET.state === 'ringing' ? el.btnAccept : el.btnOnlineClose).focus({ preventScroll: true });
  }
  function closeOnline() { if (NET.state === 'calling') NET.cancel(); else if (NET.state === 'ringing') NET.decline(); el.online.hidden = true; el.btnOnline.focus({ preventScroll: true }); }
  function openId(next) {
    idNext = next || ''; el.idSheet.hidden = false; el.idIn.value = opts.nick || ''; el.idNote.textContent = '';
    (touch ? el.btnIdOk : el.idIn).focus({ preventScroll: true });
  }
  function closeId(ok) {
    const next = idNext; idNext = ''; el.idSheet.hidden = true;
    if (!ok) { opts.asked = 1; save(); wantVs = ''; el.start.focus({ preventScroll: true }); return; }
    if (next === 'online' || wantVs) openOnline(); else el.start.focus({ preventScroll: true });
  }
  function invite() {
    const url = location.origin + location.pathname + '?vs=' + encodeURIComponent(opts.nick);
    const said = msg => { NET.note = msg; renderLobby(); };
    const copy = () => {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => said('초대 링크를 복사했습니다. 친구에게 붙여 보내고, 게임을 열어 둔 채 기다리세요.'), () => said('친구에게 이 주소를 보내세요: ' + url));
      else said('친구에게 이 주소를 보내세요: ' + url);
    };
    if (navigator.share) navigator.share({ title: '그랜드 랠리 테니스', text: '테니스 한 판 하자! 링크를 열면 ' + opts.nick + '에게 바로 대전 신청이 갑니다.', url }).then(() => said('초대 링크를 보냈습니다. 게임을 열어 둔 채 기다리세요.'), e => { if (!e || e.name !== 'AbortError') copy(); });
    else copy();
  }
  NET.onChange = renderLobby;
  NET.onStart = startOnline;
  NET.onLost = why => {
    if (!online) return;
    online = null; mode = 'lost'; AU.ambient(false); applyKit();
    el.pause.hidden = el.result.hidden = el.help.hidden = true;
    el.lostText.textContent = why === 'left' ? '상대가 경기에서 나갔습니다.' : '상대와 연결이 끊겼습니다.';
    el.lost.hidden = false; el.btnLostOk.focus({ preventScroll: true });
  };
  // Once a frame: hear the other side, and keep both screens in the same state.
  function netIn() {
    if (!online) return;
    if (online === 'host') NET.hostPoll(match); else NET.guestPoll(match);
    if (!online) return; // the other player is gone
    if (mode === 'play' && NET.paused) showPause(); else if (mode === 'pause' && !NET.paused) hidePause();
    if (mode === 'play' && NET.stalled !== stallShown) { stallShown = NET.stalled; hint(stallShown ? '상대의 응답을 기다리는 중…' : '', 12); }
    if (mode === 'over') {
      el.resNet.textContent = NET.oppAgain && !NET.wantAgain ? names[1] + ' 님이 한 판 더 하자고 합니다.' : '';
      if (online === 'host' && NET.wantAgain && NET.oppAgain) { NET.newMatch(); startOnline({ role: 'host', name: NET.oppNick, surface: NET.opts[0], format: NET.opts[1] }); }
    }
    if (online === 'guest' && match.state !== lastState) { lastState = match.state; if (lastState === 'preServe') board(); } // in case the event that does this was missed
  }
  function netOut(force) { if (online === 'host') NET.hostSend(match, force); else if (online === 'guest') NET.guestSend(match, force); }
  // Help and settings open over the menu or over the pause sheet, and give way to it again when closed.
  let setupFrom = 'menu';
  function openHelp(from) { helpFrom = from; if (from === 'pause') el.pause.hidden = true; el.help.hidden = false; el.btnHelpClose.focus({ preventScroll: true }); }
  function closeHelp() { el.help.hidden = true; if (helpFrom === 'pause' && mode === 'pause') el.pause.hidden = false; (helpFrom === 'pause' ? el.btnResume : el.start).focus({ preventScroll: true }); }
  function openSetup(from) { setupFrom = from; if (from === 'pause') el.pause.hidden = true; el.setup.hidden = false; el.btnSetupClose.focus({ preventScroll: true }); AU.init(); syncSound(); AU.ui(); }
  function closeSetup() { el.setup.hidden = true; if (setupFrom === 'pause' && mode === 'pause') el.pause.hidden = false; (setupFrom === 'pause' ? el.btnResume : el.btnSetup).focus({ preventScroll: true }); }
  function press(shot) { if (mode === 'replay') { skipReplay(false); return; } if (performance.now() - skipAt < 300) return; if (mode === 'play') { hideScout(true); match.press(0, shot); } }
  function release() { if (match && match.release) match.release(0); } // with real timing, letting go is the swing
  const enShown = [-1, -1];
  function stamina() { // the thin line under each name
    for (let i = 0; i < 2; i++) {
      const en = match.players[i].en, v = Math.round((en == null ? 1 : en) * 40);
      if (v !== enShown[i]) { enShown[i] = v; el['en' + i].style.transform = 'scaleX(' + v / 40 + ')'; el['en' + i].classList.toggle('low', v < 14); }
    }
  }
  function syncAssist() { el.btnAssist.textContent = opts.assist === 'real' ? '타이밍: 직접' : '타이밍: 자동'; }

  /* ---------- input ---------- */
  // A controller: left stick (or the d-pad) moves, right stick aims, the four face buttons are the four shots.
  const PAD_SHOT = { 0: 'top', 2: 'flat', 1: 'slice', 3: 'lob' };
  const PAD_KEYS = '<span><kbd>L</kbd>이동</span><span><kbd>R</kbd>조준</span><span><kbd>A</kbd>탑스핀·서브</span><span><kbd>X</kbd>플랫</span><span><kbd>B</kbd>슬라이스</span><span><kbd>Y</kbd>로브</span><span><kbd>Start</kbd>일시정지</span>';
  function readPad() {
    let gp = null;
    try { const list = navigator.getGamepads ? navigator.getGamepads() : []; for (const g of list) if (g && g.connected && g.buttons && g.buttons.length >= 4 && (!gp || g.mapping === 'standard')) gp = g; } catch (e) { /* not available here */ }
    pad.gp = gp;
    if (!gp) return null;
    const dz = (x, y, d) => { const m = Math.hypot(x, y); if (m < d) return [0, 0]; const k = Math.min(1, (m - d) / (1 - d)) / m; return [x * k, y * k]; };
    const B = i => !!(gp.buttons[i] && gp.buttons[i].pressed), ax = gp.axes || [];
    let mv = dz(ax[0] || 0, -(ax[1] || 0), 0.2);
    const dx = (B(15) ? 1 : 0) - (B(14) ? 1 : 0), dy = (B(12) ? 1 : 0) - (B(13) ? 1 : 0);
    if (dx || dy) mv = [dx * (dx && dy ? 0.7071 : 1), dy * (dx && dy ? 0.7071 : 1)];
    const am = dz(ax[2] || 0, -(ax[3] || 0), 0.3);
    let used = mv[0] || mv[1] || am[0] || am[1];
    for (const i of [0, 1, 2, 3, 9]) {
      const d = B(i);
      if (d !== !!pad.down[i]) {
        pad.down[i] = d; used = true;
        if (i === 9) { if (d) { if (mode === 'play') pause(); else if (mode === 'pause' && el.help.hidden && el.setup.hidden) resume(); } }
        else if (mode === 'play') { if (d) press(PAD_SHOT[i]); else release(); }
      }
    }
    if (used && !pad.seen) { pad.seen = true; el.keys.innerHTML = PAD_KEYS; }
    if (used && touch) setTouch(false);
    return { mv, am };
  }
  let clockTxt = '';
  function serveClock(m) { // the last fifteen of the server's twenty-five seconds
    const left = !m.practice && !online && m.state === 'preServe' && m.score.server === 0 ? Math.ceil(TG.SERVE_CLOCK - m.st) : 0, txt = left > 0 && left <= 15 ? '서브 ' + left + '초' : '';
    if (txt !== clockTxt) { clockTxt = txt; el.clock.textContent = txt; el.clock.classList.toggle('hot', left > 0 && left <= 5); }
  }
  function readInput(gp) {
    let x = 0, y = 0;
    if (gp && match.setAim) { // the right stick aims for as long as it is held over
      if (gp.am[0] || gp.am[1]) { match.setAim(0, gp.am[0], gp.am[1]); pad.aim = true; }
      else if (pad.aim) { pad.aim = false; if (!match.players[0].sw) match.setAim(0, null); }
    }
    if (stick.id !== null) { x = stick.x; y = stick.y; }
    else if (gp && (gp.mv[0] || gp.mv[1])) { x = gp.mv[0]; y = gp.mv[1]; }
    else {
      x = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
      y = (keys.ArrowUp || keys.KeyW ? 1 : 0) - (keys.ArrowDown || keys.KeyS ? 1 : 0);
      if (x && y) { x *= 0.7071; y *= 0.7071; }
    }
    match.setInput(0, x, y);
  }
  addEventListener('keydown', e => {
    const c = e.code;
    if (mode === 'play' && (c === 'Space' || c.startsWith('Arrow'))) e.preventDefault();
    if (e.repeat) return;
    if (mode === 'replay') { e.preventDefault(); skipReplay(c === 'Escape'); return; }
    keys[c] = true;
    if (mode === 'play') {
      if (touch && (c.startsWith('Arrow') || c === 'KeyW' || c === 'KeyA' || c === 'KeyS' || c === 'KeyD')) setTouch(false);
      const shot = c === 'Space' ? 'top' : c === 'KeyJ' ? 'flat' : c === 'KeyK' ? 'slice' : c === 'KeyL' ? 'lob' : null;
      if (shot) press(shot);
      else if (c === 'KeyP' || c === 'Escape') pause();
    } else if (mode === 'pause' && (c === 'KeyP' || c === 'Escape') && el.help.hidden) resume();
  });
  addEventListener('keyup', e => { const c = e.code; keys[c] = false; if (c === 'Space' || c === 'KeyJ' || c === 'KeyK' || c === 'KeyL') release(); });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  addEventListener('touchstart', () => setTouch(true), { passive: true });
  addEventListener('pointerdown', () => { if (mode === 'replay') skipReplay(false); }, true); // a tap anywhere moves a replay on
  document.addEventListener('touchmove', e => { if (!e.target.closest || !e.target.closest('.sheet')) e.preventDefault(); }, { passive: false });
  addEventListener('contextmenu', e => e.preventDefault());

  // Floating stick: it appears where the thumb lands and follows it, so it never runs out of travel.
  el.pad.addEventListener('pointerdown', e => {
    if (stick.id !== null) return;
    stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.y = 0;
    try { el.pad.setPointerCapture(e.pointerId); } catch (err) { /* capture is a nicety */ }
    el.stick.style.left = stick.ox + 'px'; el.stick.style.top = stick.oy + 'px'; el.stick.classList.add('on');
    e.preventDefault();
  });
  el.pad.addEventListener('pointermove', e => {
    if (e.pointerId !== stick.id) return;
    const R0 = 48, dead = 0.14;
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy, d = Math.hypot(dx, dy);
    if (d > R0) {
      const k = (d - R0) / d;
      stick.ox += dx * k; stick.oy += dy * k; dx = e.clientX - stick.ox; dy = e.clientY - stick.oy; d = R0;
      el.stick.style.left = stick.ox + 'px'; el.stick.style.top = stick.oy + 'px';
    }
    const m = d / R0;
    if (m < dead) stick.x = stick.y = 0;
    else { const s = (m - dead) / (1 - dead) / d; stick.x = dx * s; stick.y = -dy * s; }
    el.knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
  });
  function endStick(e) {
    if (e.pointerId !== stick.id) return;
    stick.id = null; stick.x = stick.y = 0;
    el.knob.style.transform = ''; el.stick.classList.remove('on'); el.stick.style.left = el.stick.style.top = '';
  }
  el.pad.addEventListener('pointerup', endStick); el.pad.addEventListener('pointercancel', endStick);
  const AIM_START = 12, AIM_FULL = 48; // px of thumb travel before a press becomes an aim, and for a full one
  for (const [b, shot] of [[el.bTop, 'top'], [el.bFlat, 'flat'], [el.bSlice, 'slice'], [el.bLob, 'lob']]) {
    // Press, and the racket goes back; slide the thumb, and that is where the shot is aimed (up is deep, down is short);
    // let go, and with real timing that is the swing. A press that does not slide leaves the aiming to the stick.
    let id = null, ox = 0, oy = 0, aimed = false;
    const up = e => {
      if (id === null || (e && e.pointerId !== id)) return;
      id = null; b.classList.remove('dn', 'aim'); b.style.removeProperty('--ax'); b.style.removeProperty('--ay'); release();
    };
    b.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (id !== null) return;
      id = e.pointerId; ox = e.clientX; oy = e.clientY; aimed = false;
      try { b.setPointerCapture(id); } catch (err) { /* capture is a nicety */ }
      b.classList.add('dn'); press(shot);
    });
    b.addEventListener('pointermove', e => {
      if (e.pointerId !== id || mode !== 'play' || !match || !match.setAim) return;
      const dx = e.clientX - ox, dy = e.clientY - oy, d = Math.hypot(dx, dy);
      if (!aimed && d < AIM_START) return; // a press that stays put is not an aim
      aimed = true;
      const k = Math.min(1, d / AIM_FULL) / (d || 1), ax = dx * k, ay = -dy * k;
      match.setAim(0, ax, ay);
      b.classList.add('aim'); b.style.setProperty('--ax', (ax * 20).toFixed(1) + 'px'); b.style.setProperty('--ay', (-ay * 20).toFixed(1) + 'px');
    });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, up);
  }

  const KIT_NAMES = { white: '흰색', black: '검정', navy: '남색', sky: '하늘색', red: '빨강', orange: '주황', lime: '라임', green: '초록', pink: '분홍', purple: '보라' };
  document.querySelectorAll('.seg.sw').forEach(seg => { // the colour swatches
    for (const id of Object.keys(TG.KIT)) {
      const b = document.createElement('button'), i = document.createElement('i');
      b.type = 'button'; b.dataset.v = id; b.setAttribute('aria-label', KIT_NAMES[id] || id); i.style.background = TG.KIT[id]; b.appendChild(i); seg.appendChild(b);
    }
  });
  document.querySelectorAll('.seg').forEach(seg => seg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (b) setOpt(seg.dataset.opt, b.dataset.v);
  }));
  el.start.addEventListener('click', () => startMatch());
  el.btnHelp.addEventListener('click', () => openHelp('menu'));
  el.btnHelp2.addEventListener('click', () => openHelp('pause'));
  el.btnHelpClose.addEventListener('click', closeHelp);
  el.btnSetup.addEventListener('click', () => openSetup('menu'));
  el.btnSetup2.addEventListener('click', () => openSetup('pause'));
  el.btnSetupClose.addEventListener('click', closeSetup);
  el.btnDrill.addEventListener('click', () => { el.drill.hidden = false; el.btnDrillGo.focus({ preventScroll: true }); AU.init(); syncSound(); AU.ui(); });
  el.btnDrillClose.addEventListener('click', () => { el.drill.hidden = true; el.btnDrill.focus({ preventScroll: true }); });
  el.btnDrillGo.addEventListener('click', startPractice);
  el.btnAssist.addEventListener('click', () => { opts.assist = opts.assist === 'real' ? 'easy' : 'real'; save(); syncAssist(); AU.init(); syncSound(); AU.ui(); });
  for (const b of [el.btnSound, el.btnSound2]) b.addEventListener('click', () => { opts.sound = !opts.sound; save(); AU.init(); syncSound(); AU.ui(); });
  el.btnPause.addEventListener('click', pause);
  el.btnResume.addEventListener('click', resume);
  el.btnRestart.addEventListener('click', () => { if (match && match.practice) startPractice(); else startMatch(); });
  el.btnHi.addEventListener('click', () => { if (mode !== 'over' || !clips.length || online) return; AU.init(); reel = { i: 0 }; el.result.hidden = true; playReel(); });
  el.btnAgain.addEventListener('click', () => {
    if (!online) { startMatch(); return; }
    NET.again(); el.btnAgain.disabled = true; el.btnAgain.textContent = '상대를 기다리는 중…'; netOut(true);
  });
  el.btnOnline.addEventListener('click', () => openOnline(true));
  el.btnOnlineClose.addEventListener('click', closeOnline);
  el.btnCall.addEventListener('click', () => { AU.init(); syncSound(); if (NET.state === 'calling') NET.cancel(); else NET.call(el.friend.value, opts.surface, opts.format); renderLobby(); });
  el.btnAccept.addEventListener('click', () => { AU.init(); syncSound(); NET.accept(); });
  el.roster.addEventListener('click', e => { // 신청 / 취소 beside a name
    const b = e.target.closest ? e.target.closest('button[data-id]') : null;
    if (!b || b.disabled) return;
    AU.init(); syncSound();
    if (NET.state === 'calling') NET.cancel(); else NET.call(b.dataset.id, opts.surface, opts.format);
    renderLobby();
  });
  el.btnDecline.addEventListener('click', () => { NET.decline(); renderLobby(); });
  el.btnInvite.addEventListener('click', invite);
  el.friend.addEventListener('input', () => { const v = TG.cleanId(el.friend.value); if (v !== el.friend.value) el.friend.value = v; });
  el.friend.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); el.friend.blur(); el.btnCall.click(); } });
  el.nick.addEventListener('change', () => { if (!setId(el.nick.value)) el.nick.value = opts.nick; renderLobby(); });
  el.nick.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); el.nick.blur(); } });
  el.btnIdOk.addEventListener('click', () => { if (setId(el.idIn.value)) closeId(true); else el.idNote.textContent = '한글, 영문, 숫자로 2자 이상 적어 주세요.'; });
  el.btnIdSkip.addEventListener('click', () => closeId(false));
  el.idIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); el.idIn.blur(); el.btnIdOk.click(); } });
  el.btnLostOk.addEventListener('click', toMenu);
  el.btnQuit.addEventListener('click', toMenu);
  el.btnMenu2.addEventListener('click', toMenu);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { NET.wake(); return; }
    if (online) { if (mode === 'play') { NET.setPaused(true); netOut(true); } } else pause();
  });
  addEventListener('pagehide', () => NET.quit());
  // A page that is hidden, or that the browser has simply stopped drawing, gets no frames, but the other side should still hear
  // from it: the match stops for both until this screen is back.
  setInterval(() => {
    if (!online) return;
    const still = performance.now() - last > 700;
    if (!document.hidden && !still) return;
    if (still && mode === 'play' && !NET.paused) NET.setPaused(true);
    netIn(); netOut();
  }, 400);
  addEventListener('resize', layout);
  addEventListener('orientationchange', () => setTimeout(layout, 200));

  /* ---------- frame loop ---------- */
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000; last = now;
    if (!(dt > 0)) dt = 0; else if (dt > 0.1) dt = 0.1;
    netIn();
    const cur = mode === 'menu' ? demo : match;
    if (!cur) return;
    if (mode === 'replay' && replay) { replayFrame(dt, now); return; }
    const gp = cur === match ? readPad() : null; // also while paused: Start has to be able to resume
    if (mode !== 'pause' && mode !== 'lost') {
      if (cur === match) {
        readInput(gp);
        const st = match.state, mine = match.score.server === 0;
        const label = mine && st === 'preServe' ? '서브' : mine && st === 'toss' ? '지금!' : '탑스핀';
        if (label !== mainLabel) el.bTop.textContent = mainLabel = label;
      }
      const ts = slow > 0 ? 0.35 : 1; // the last point of the match plays out in slow motion
      if (slow > 0) slow -= dt;
      acc += dt * ts;
      for (let n = 0; acc >= STEP && n < 16; n++) {
        cur.update(STEP); acc -= STEP;
        if (rec && cur === match) rec.tick(cur, STEP);
        if (cur.events.length) {
          const ev = cur.events.splice(0);
          if (online === 'host') NET.record(ev);
          for (const e of ev) { if (rec && cur === match) rec.note(e); on(cur, e, cur === demo); if (mode === 'replay') break; }
        }
        if (mode === 'replay') break;
      }
      if (acc > STEP * 4) acc = 0;
      R.fx.update(dt * ts);
      if (bannerLeft > 0 && (bannerLeft -= dt * ts) <= 0) el.banner.classList.remove('on');
      if (hintLeft > 0 && (hintLeft -= dt * ts) <= 0) el.hint.classList.remove('on');
      if (cur === demo && demo.state === 'over') newDemo();
    }
    netOut();
    if (match && mode === 'play') { stamina(); serveClock(match); footSounds(match, dt, false); }
    R.draw(cur, now / 1000, { assist: cur === match && mode !== 'over' && mode !== 'lost' });
  }

  /* ---------- start ---------- */
  function boot(data) {
    load();
    if (data && data.opts) for (const k of ['level', 'surface', 'format']) if (NOTES[k][data.opts[k]]) opts[k] = data.opts[k];
    for (const k of ['level', 'surface', 'format']) setOpt(k, opts[k], true);
    el.optNote.textContent = NOTES.level[opts.level];
    if (data && typeof data.nick === 'string' && TG.idOk(data.nick)) opts.nick = TG.cleanId(data.nick);
    el.nick.value = opts.nick;
    NET.init(); NET.busy = () => mode !== 'menu' || !el.idSheet.hidden; syncAssist(); for (const k of ['hand', 'style', 'side', 'size', 'vib', 'voice', 'cam', 'replay', 'drill', 'shirt', 'shorts', 'racket', 'char']) setOpt(k, opts[k], true);
    R.fx.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    R.venue = opts.surface;
    syncSound(); layout(); newDemo();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => R.build()); // board lettering wants the display face
    if (data && data.playing && data.snap) { startMatch(data.snap); pause(); } // a republish reloads the page: pick the match back up
    last = performance.now(); requestAnimationFrame(frame);
    if (NET.ok) { // online play: on the web version only
      el.btnOnline.hidden = false;
      try { // an invitation link carries the friend's ID; it is taken out of the address so a reload does not ask again
        const u = new URL(location.href);
        if (u.searchParams.has('vs')) { wantVs = TG.idOk(u.searchParams.get('vs')) ? TG.cleanId(u.searchParams.get('vs')) : ''; u.searchParams.delete('vs'); history.replaceState(null, '', u.pathname + u.search + u.hash); }
      } catch (e) { /* no invitation */ }
      if (mode !== 'menu') wantVs = '';
      else if (!opts.nick) { if (wantVs || !opts.asked) openId(wantVs ? 'online' : ''); }
      else { goOnline(); if (wantVs) openOnline(); }
    }
  }
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) {
    hot.snapshot(() => ({
      opts: { level: opts.level, surface: opts.surface, format: opts.format }, nick: opts.nick,
      playing: !online && (mode === 'play' || mode === 'pause'), // an online match cannot be picked up again: a reload empties the room
      snap: match && !online && !match.practice && (mode === 'play' || mode === 'pause') ? match.snapshot() : null,
    }));
  }
  if (hot && hot.ready) hot.ready(boot); else boot((hot && hot.data) || {});
  // test hook: lets a script read the state and drive the game
  window.__grandRally = { get match() { return match; }, get demo() { return demo; }, get mode() { return mode; }, get online() { return online; }, get rec() { return rec; }, get clips() { return clips; }, get replay() { return replay; }, R, NET, press, showEye, AU, on, startReplay, opts };
})();
