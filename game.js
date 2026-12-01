// ================================================================
//  MOON LANDER — PewPlay
//  @bg #05060c
//  @accent #ffcf4a
//  @files art.js
//  Fai atterrare il modulo lunare dolcemente su una piazzola:
//  ruota, accendi il motore, risparmia carburante. Piazzole più
//  strette valgono di più.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
  const A = PP.art;

  const GAME_ID = 'moon-lander';
  const WORLDS = [
    { label: 'Moon', desc: 'Gentle gravity, wide pads', g: 1.62, sky: ['#05060c', '#141a30'], ground: '#9a968c' },
    { label: 'Mars', desc: 'Stronger pull, thin air', g: 3.7, sky: ['#2a0f0a', '#7a3a24'], ground: '#b0643c' },
    { label: 'Ice moon', desc: 'Light gravity, jagged cliffs', g: 1.35, sky: ['#060a18', '#1a2c4a'], ground: '#c8dce8' },
  ];
  const WW = 1000;                          // larghezza del mondo in metri-unità

  let world, terrain, pads, ship, fuel, score, round, over, landed, msg, stars, wind, flame, touch;
  let geo = {};

  function buildTerrain() {
    const W = WORLDS[world], r = A.rng(Math.floor(Math.random() * 1e9));
    terrain = []; pads = [];
    let h = 120 + r() * 80;
    const N = 60;
    const padAt = new Map();
    const nPads = 3;
    const slots = PP.shuffle([8, 18, 28, 38, 48]).slice(0, nPads);
    slots.forEach((sx, i) => padAt.set(sx, [4, 3, 2][i]));
    for (let i = 0; i <= N; i++) {
      const x = i / N * WW;
      if (padAt.has(i)) {
        const w = padAt.get(i);
        const mult = { 4: 2, 3: 3, 2: 5 }[w];
        pads.push({ x0: x, x1: (i + w) / N * WW, y: h, mult });
        for (let k = 0; k <= w; k++) terrain.push([(i + k) / N * WW, h]);
        i += w; continue;
      }
      const jag = world === 2 ? 90 : world === 1 ? 70 : 55;
      h = clamp(h + (r() - 0.5) * jag * 2, 40, 360);
      terrain.push([x, h]);
    }
    // il mondo si richiude su sé stesso: gli ultimi punti raggiungono l'altezza iniziale
    const h0 = terrain[0][1], n = terrain.length;
    for (let k = 1; k <= 4; k++) { const i = n - k; if (!pads.some(p => terrain[i][0] >= p.x0 && terrain[i][0] <= p.x1)) terrain[i][1] = lerp(terrain[i][1], h0, (5 - k) / 5); }
    terrain[n - 1][1] = h0;
  }
  function groundAt(x) {
    for (let i = 0; i < terrain.length - 1; i++) { const [x0, y0] = terrain[i], [x1, y1] = terrain[i + 1]; if (x >= x0 && x <= x1) return lerp(y0, y1, (x - x0) / (x1 - x0 || 1)); }
    return 0;
  }
  function newRound() {
    buildTerrain();
    ship = { x: rand(150, WW - 150), y: 760, vx: rand(-25, 25), vy: 0, a: 0, alive: true };
    wind = world === 1 ? rand(-4, 4) : 0;
    landed = false; msg = ''; flame = 0;
  }
  function prep() { score = 0; round = 1; fuel = 1000; over = false; newRound(); }
  function start() { prep(); store.set('played', store.get('played', 0) + 1); }

  // ── FISICA ──────────────────────────────────────
  function update(dt) {
    if (!ship) return;
    dt = Math.min(dt, 1 / 30);
    if (over || landed) { flame = Math.max(0, flame - dt * 4); return; }
    const W = WORLDS[world];
    const left = PP.keys.ArrowLeft || PP.keys.KeyA || touch.l, right = PP.keys.ArrowRight || PP.keys.KeyD || touch.r;
    let thrust = (PP.keys.ArrowUp || PP.keys.KeyW || PP.keys.Space || touch.t) && fuel > 0;
    if (auto) { const pad = pads[0], tx = (pad.x0 + pad.x1) / 2, dx = tx - ship.x; ship.a = clamp(dx * 0.004 - ship.vx * 0.03, -0.6, 0.6); thrust = ship.vy < -12 - (ship.y - groundAt(ship.x)) * 0.03; }
    if (left) ship.a -= 2.2 * dt; if (right) ship.a += 2.2 * dt;
    ship.a = clamp(ship.a, -Math.PI * 0.6, Math.PI * 0.6);
    const ax = thrust ? Math.sin(ship.a) * W.g * 3.1 : 0, ay = thrust ? Math.cos(ship.a) * W.g * 3.1 : 0;
    if (thrust) { fuel = Math.max(0, fuel - 32 * dt); if (Math.random() < 0.3) sfx.noise(0.06, 0.03, 300); }
    flame = lerp(flame, thrust ? 1 : 0, dt * 12);
    ship.vx += (ax + wind * 0.1) * dt * 10; ship.vy += (ay - W.g) * dt * 10;
    ship.x += ship.vx * dt; ship.y += ship.vy * dt;
    if (ship.x < 0) ship.x += WW; if (ship.x > WW) ship.x -= WW;
    // contatto col suolo (piedi del modulo)
    const g = groundAt(ship.x);
    if (ship.y - 14 <= g) {
      const pad = pads.find(p => ship.x - 10 > p.x0 && ship.x + 10 < p.x1);
      const soft = Math.abs(ship.vy) < 10 && Math.abs(ship.vx) < 6 && Math.abs(ship.a) < 0.22;
      if (pad && soft) land(pad);
      else crash(pad ? (Math.abs(ship.vy) >= 10 ? 'Too fast!' : Math.abs(ship.a) >= 0.22 ? 'Not level!' : 'Sliding sideways!') : 'Missed the pad!');
    }
    if (ship.y > 1100) ship.vy = Math.min(ship.vy, 0);
  }
  function land(pad) {
    landed = true; ship.y = pad.y + 14; ship.vy = ship.vx = 0;
    const gentle = Math.max(0, 10 - Math.abs(ship.vy));
    const pts = Math.round((50 + gentle * 5) * pad.mult);
    score += pts; fuel = Math.min(1000, fuel + 120);
    msg = `Perfect landing! +${pts}`;
    sfx.win(); PP.burst(geo.sx(ship.x), geo.sy(ship.y - 14), ['#e8e2d0', '#fff'], 30, 140, 3, 0.8, 200);
    setTimeout(() => { if (!over && landed) { round++; newRound(); } }, 2200);
  }
  function crash(why) {
    ship.alive = false; landed = true;
    PP.shake = 12; sfx.noise(0.8, 0.25, 500);
    PP.burst(geo.sx(ship.x), geo.sy(ship.y), ['#ffcf4a', '#ff6a3d', '#fff', '#666'], 70, 380, 4, 1.4, 300);
    fuel = Math.max(0, fuel - 250);
    msg = why;
    if (fuel <= 0) return end(why);
    setTimeout(() => { if (!over) { round++; newRound(); } }, 1800);
  }
  function end(why) {
    over = true;
    const b = store.get(`best-${world}`, 0), rec = score > b; if (rec) store.set(`best-${world}`, score);
    PP.game.overDelay = 1200;
    PP.result({ title: 'Out of fuel', text: why, score, record: rec && b > 0, best: Math.max(b, score), stats: [{ label: 'Landings', value: round - 1 }] });
  }

  // ── DISEGNO ─────────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H;
    // zoom: si avvicina quando il modulo è vicino al suolo
    const alt = ship ? ship.y - groundAt(ship.x) : 400;
    const k = 1 - clamp((alt - 30) / 260, 0, 1);
    const base = Math.min(W / 700, H / 900), s = base * (1 + k * 1.3);
    const camX = ship ? ship.x : WW / 2, camY = lerp(430, ship ? ship.y - 20 : 430, k);
    geo = { W, H, s, sx: x => W / 2 + (x - camX) * s, sy: y => H * 0.56 - (y - camY) * s };
  }
  function draw(ctx, W, H) {
    if (!ship) { world = world || 0; prep(); }
    layout();
    const Wd = WORLDS[world];
    const sky = ctx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, Wd.sky[0]); sky.addColorStop(1, Wd.sky[1]);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    if (!stars) stars = Array.from({ length: 160 }, () => [Math.random(), Math.random(), Math.random()]);
    for (const [x, y, b] of stars) { ctx.fillStyle = `rgba(255,255,255,${(world === 1 ? 0.25 : 0.5) * (0.4 + b)})`; ctx.fillRect(x * W, y * H * 0.8, b > 0.85 ? 2 : 1, b > 0.85 ? 2 : 1); }
    // pianeta sullo sfondo
    if (world !== 1) { const ex = W * 0.8, ey = H * 0.2, er = Math.min(W, H) * 0.07; A.glow(ctx, ex, ey, er * 2.2, '#6fb8ff', 0.3); A.ball(ctx, ex, ey, er, world === 0 ? '#3a7fd0' : '#d8a060', { spec: false }); ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.ellipse(ex - er * 0.2, ey - er * 0.1, er * 0.5, er * 0.18, 0.3, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(0,0,10,.55)'; ctx.beginPath(); ctx.arc(ex + er * 0.35, ey, er, 0, Math.PI * 2); ctx.fill(); }
    // terreno (disegnato tre volte per il giro del mondo)
    const { s } = geo;
    for (const off of [-WW, 0, WW]) {
      ctx.save();
      ctx.beginPath(); ctx.moveTo(geo.sx(terrain[0][0] + off), H + 10);
      for (const [x, y] of terrain) ctx.lineTo(geo.sx(x + off), geo.sy(y));
      ctx.lineTo(geo.sx(terrain[terrain.length - 1][0] + off), H + 10); ctx.closePath();
      ctx.clip();
      A.fillTex(ctx, 'stone', { color: Wd.ground, seed: 71 + world, scale: Math.max(0.6, s * 1.5) }, 0, 0, W, H);
      const g = ctx.createLinearGradient(0, H * 0.4, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.55)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1.5; ctx.beginPath();
      terrain.forEach(([x, y], i) => (i ? ctx.lineTo(geo.sx(x + off), geo.sy(y)) : ctx.moveTo(geo.sx(x + off), geo.sy(y)))); ctx.stroke();
      for (const p of pads) {
        const x0 = geo.sx(p.x0 + off), x1 = geo.sx(p.x1 + off), y = geo.sy(p.y);
        if (x1 < -50 || x0 > W + 50) continue;
        ctx.fillStyle = '#d8d8d0'; ctx.fillRect(x0, y - 3, x1 - x0, 5);
        for (let k = 0; k < 6; k++) { ctx.fillStyle = Math.sin(PP.time * 6 + k) > 0 ? '#ffcf4a' : '#5a4a1a'; ctx.beginPath(); ctx.arc(lerp(x0, x1, k / 5), y - 5, 2, 0, 7); ctx.fill(); }
        PP.text(`x${p.mult}`, (x0 + x1) / 2, y + 14, 13, '#ffcf4a', 'center', 900);
      }
    }
    if (ship.alive) lander(ctx, geo.sx(ship.x), geo.sy(ship.y), Math.max(0.6, s * 1.3), ship.a, flame);
    PP.drawFx();
    // strumenti
    const alt = Math.max(0, Math.round(ship.y - 14 - groundAt(ship.x)));
    const box = (x, label, val, warn) => { ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.roundRect(x, 10, 92, 42, 10); ctx.fill(); PP.text(label, x + 46, 22, 9.5, 'rgba(255,255,255,.6)', 'center', 800); PP.text(val, x + 46, 40, 15, warn ? '#ff7a6a' : '#fff', 'center', 850); };
    PP.text(`${score}`, 14, 26, 22, '#fff', 'left', 900);
    PP.text(`Landing ${round} · ${Wd.label}`, 14, 46, 11, 'rgba(255,255,255,.7)', 'left', 650);
    const bx = Math.max(140, W / 2 - 150);
    if (W > 520) {
      box(bx, 'ALTITUDE', `${alt}`); box(bx + 100, 'H SPEED', `${Math.round(ship.vx)}`, Math.abs(ship.vx) >= 6); box(bx + 200, 'V SPEED', `${Math.round(ship.vy)}`, Math.abs(ship.vy) >= 10);
    } else PP.text(`alt ${alt} · h ${Math.round(ship.vx)} · v ${Math.round(ship.vy)}`, W / 2, 70, 12, Math.abs(ship.vy) >= 10 ? '#ff7a6a' : '#fff', 'center', 800);
    // carburante
    const fw = Math.min(220, W * 0.4), fx = W / 2 - fw / 2, fy = H - 22;
    ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.beginPath(); ctx.roundRect(fx, fy, fw, 10, 5); ctx.fill();
    ctx.fillStyle = fuel < 200 ? '#ff6a5a' : '#ffcf4a'; ctx.beginPath(); ctx.roundRect(fx, fy, Math.max(4, fw * fuel / 1000), 10, 5); ctx.fill();
    PP.text('FUEL', fx - 24, fy + 5, 10, 'rgba(255,255,255,.7)', 'center', 800);
    if (msg) PP.text(msg, W / 2, H * 0.32, 24, ship.alive ? '#7cf0a4' : '#ff8a7a', 'center', 900);
    // comandi touch
    if (touch.ui) {
      const bs = 64;
      tb.l = A.button(ctx, 14, H - bs - 34, bs, bs, '⟲', { size: 24 }); tb.r = A.button(ctx, 14 + bs + 10, H - bs - 34, bs, bs, '⟳', { size: 24 });
      tb.t = A.button(ctx, W - bs * 1.6 - 14, H - bs - 34, bs * 1.6, bs, 'Thrust', { primary: true, color: '#ffcf4a', size: 15 });
    }
  }
  const tb = {};
  function lander(ctx, x, y, s, a, fl) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s);
    if (fl > 0.05) {
      const len = 18 + fl * 22 + Math.random() * 8;
      const g = ctx.createLinearGradient(0, 10, 0, 10 + len); g.addColorStop(0, 'rgba(255,255,220,.95)'); g.addColorStop(0.4, 'rgba(255,170,60,.8)'); g.addColorStop(1, 'rgba(255,60,30,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-6, 10); ctx.quadraticCurveTo(0, 10 + len * 1.1, 6, 10); ctx.fill();
      A.glow(ctx, 0, 14, 30 * fl, '#ffb050', 0.5);
    }
    // gambe
    ctx.strokeStyle = '#c8ccd4'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-8, 4); ctx.lineTo(-15, 14); ctx.moveTo(8, 4); ctx.lineTo(15, 14); ctx.moveTo(-18, 14); ctx.lineTo(-12, 14); ctx.moveTo(12, 14); ctx.lineTo(18, 14); ctx.stroke();
    // stadio di discesa dorato
    const g2 = ctx.createLinearGradient(-12, 0, 12, 0); g2.addColorStop(0, '#8a6a1a'); g2.addColorStop(0.5, '#f2cf6a'); g2.addColorStop(1, '#8a6a1a');
    ctx.fillStyle = g2; ctx.beginPath(); ctx.moveTo(-12, -2); ctx.lineTo(12, -2); ctx.lineTo(10, 8); ctx.lineTo(-10, 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3a3a40'; ctx.fillRect(-4, 8, 8, 3);
    // cabina
    const g3 = ctx.createLinearGradient(-10, -16, 10, -2); g3.addColorStop(0, '#f0f2f6'); g3.addColorStop(1, '#8a92a0');
    ctx.fillStyle = g3; ctx.beginPath(); ctx.moveTo(-10, -2); ctx.lineTo(-8, -14); ctx.lineTo(0, -18); ctx.lineTo(8, -14); ctx.lineTo(10, -2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#1e2a3a'; ctx.beginPath(); ctx.moveTo(-5, -12); ctx.lineTo(0, -15); ctx.lineTo(5, -12); ctx.lineTo(4, -7); ctx.lineTo(-4, -7); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(160,220,255,.6)'; ctx.fillRect(-3, -12, 2, 3);
    ctx.strokeStyle = '#c8ccd4'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(6, -16); ctx.lineTo(9, -22); ctx.stroke();
    ctx.restore();
  }

  // ── INPUT ───────────────────────────────────────
  touch = { l: false, r: false, t: false, ui: false };
  const ids = new Map();
  function pointerDown(p) {
    if (p.type === 'touch') touch.ui = true;
    if (!touch.ui) return;
    const k = A.hit(p, tb.l) ? 'l' : A.hit(p, tb.r) ? 'r' : A.hit(p, tb.t) ? 't' : (p.x > PP.W / 2 ? 't' : null);
    if (k) { ids.set(p.id, k); touch[k] = true; }
  }
  function pointerUp(p) { const k = ids.get(p.id); ids.delete(p.id); if (k) touch[k] = [...ids.values()].includes(k); }

  let auto = false;
  function demo(n) {
    world = [0, 0, 1, 2][n]; prep(); auto = true;
    if (n >= 2) { const pad = pads[0]; ship.x = (pad.x0 + pad.x1) / 2 + 30; ship.y = pad.y + 120; ship.vy = -8; }
    score = [0, 640, 1810, 300][n];
  }
  const _start = start;

  function icon(c, S) {
    const sky = c.createLinearGradient(0, 0, 0, S); sky.addColorStop(0, '#05060c'); sky.addColorStop(1, '#141a30'); c.fillStyle = sky; c.fillRect(0, 0, S, S);
    A.ball(c, S * 0.78, S * 0.2, S * 0.1, '#3a7fd0', { spec: false });
    c.save(); c.beginPath(); c.moveTo(0, S * 0.75); c.lineTo(S * 0.3, S * 0.7); c.lineTo(S * 0.45, S * 0.82); c.lineTo(S * 0.75, S * 0.82); c.lineTo(S, S * 0.68); c.lineTo(S, S); c.lineTo(0, S); c.clip();
    A.fillTex(c, 'stone', { color: '#9a968c', seed: 71 }, 0, 0, S, S); c.restore();
    c.fillStyle = '#d8d8d0'; c.fillRect(S * 0.45, S * 0.815, S * 0.3, S * 0.015);
    lander(c, S * 0.58, S * 0.5, S / 70, 0.1, 1);
  }

  PP.run({
    id: GAME_ID,
    title: 'Moon Lander',
    intro: 'Guide the lunar module down onto a landing pad: slow, level and upright.\nNarrow pads pay more. Every landing refuels you a little; every crash costs fuel.',
    stats: () => [{ label: 'Best', value: store.get(`best-${world}`, 0), hi: true }, { label: 'Flights', value: store.get('played', 0) }],
    choices: () => [{ label: 'World', style: 'cards', value: world, options: WORLDS, onChange: i => { world = i; store.set('world', i); ship = null; PP.showMain(); } }],
    pauseText: () => `${score} points · fuel ${Math.round(fuel)}`,
    init() { world = store.get('world', 0); },
    start() { auto = false; _start(); }, update, draw, pointerDown, pointerUp, demo, icon,
  });
})();
