// ================================================================
//  MOON LANDER — PewPlay (originale PewPlay, revisionato 14/12/2026)
//  Mantenuti: tre mondi (Moon g1.62, Mars g3.7 con vento, Ice moon
//  g1.35), terreno con 3 piazzole x2/x3/x5, carburante 1000,
//  consumo 32/s, atterraggio +120, schianto -250, soglie di
//  sicurezza |vy|<10, |vx|<6, inclinazione <0.22 rad, punti
//  (50 + dolcezza*5) x moltiplicatore, chiavi vecchie
//  moon-lander:world/best-<mondo>/played/muted.
//  Nuovi: guscio pp-start/pp-panel, ui/ comune, tema chiaro/scuro,
//  strumenti DOM con simboli (✓ sicuro / ⚠ troppo veloce, mai solo
//  colore), vento di Marte mostrato, guida di traiettoria (G),
//  Continue con salvataggio automatico, pulsanti touch DOM
//  multi-dito, pausa vera congelata, fisica a passo fisso 120/s.
//  Fix: il bonus dolcezza era sempre massimo (vy azzerata prima
//  del calcolo); il passaggio alla manche successiva usava
//  setTimeout e scattava anche in pausa (ora timer di gioco).
//  Rifacimento profondo (lotto 10): identità Apollo crema/ottone,
//  zero barre (mondo+strumenti alto sinistra, punteggio grande alto
//  centro, fullscreen rosso alto destra anche in menu, carburante
//  basso centro), joystick TILT flottante proporzionale + THRUST
//  poco invasivi su touch, scena curata (montagne lontane, Terra
//  vera, rocce, piazzole con gambe e luci). Fisica/modalità invariate.
// ================================================================
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var startEl = $('start'), overlayEl = $('overlay'), hudEl = $('hud-mode'),
      scoreEl = $('scoreboard'), pauseBtn = $('btn-pause'), btnFs = $('btn-fullscreen'),
      msgEl = $('msg'), srEl = $('sr-status'),
      fuelWrap = $('fuelwrap'), touchEl = $('touch'), keysHint = $('keys-hint');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var WORLDS = [
    { label: 'Moon', mark: '●', g: 1.62, jag: 55,
      skyDark: ['#05060c', '#141a30'], skyLight: ['#a9c6e8', '#e6eef8'],
      ground: '#9a968c', groundLight: '#b5b0a4', planet: '#3a7fd0' },
    { label: 'Mars', mark: '■', g: 3.7, jag: 70,
      skyDark: ['#2a0f0a', '#7a3a24'], skyLight: ['#f0b98a', '#f7ddc4'],
      ground: '#b0643c', groundLight: '#c47a4e', planet: '#e8a06a' },
    { label: 'Ice moon', mark: '▲', g: 1.35, jag: 90,
      skyDark: ['#060a18', '#1a2c4a'], skyLight: ['#bfe0f2', '#eef7fb'],
      ground: '#c8dce8', groundLight: '#dcebf4', planet: '#d8a060' }
  ];
  var WW = 1000; // larghezza del mondo

  // ── salvataggi (prefisso gioco; vecchie chiavi intatte) ──
  var store = {
    get: function (k, fb) {
      try { var v = localStorage.getItem('moon-lander:' + k); return v === null ? fb : JSON.parse(v); }
      catch (e) { return fb; }
    },
    set: function (k, v) { try { localStorage.setItem('moon-lander:' + k, JSON.stringify(v)); } catch (e) { /* pieno */ } },
    del: function (k) { try { localStorage.removeItem('moon-lander:' + k); } catch (e) { /* ok */ } }
  };
  var muted = !!store.get('muted', false);
  var guideOn = store.get('guide', true) !== false;

  // rng identico all'originale (art.js)
  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var rand = function (a, b) { return a + Math.random() * (b - a); };

  // ── audio da codice ──
  var ac = null;
  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(vol || 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur);
    } catch (e) { /* niente audio */ }
  }
  function noise(dur, vol, freq) {
    if (muted) return;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      var n = Math.floor(ac.sampleRate * dur);
      var buf = ac.createBuffer(1, n, ac.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var src = ac.createBufferSource(); src.buffer = buf;
      var f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 500;
      var g = ac.createGain(); g.gain.value = vol || 0.15;
      src.connect(f); f.connect(g); g.connect(ac.destination); src.start();
    } catch (e) { /* niente audio */ }
  }
  function landSound() { [523, 659, 784].forEach(function (f, i) { setTimeout(function () { tone(f, 0.2, 'triangle', 0.09); }, i * 110); }); }

  // ── stato ──
  var world = 0, terrain = [], pads = [], ship = null;
  var fuel = 1000, score = 0, round = 1, landings = 0, wind = 0;
  var state = 'menu'; // menu | playing | paused | landed | crashed | over
  var overlayKind = '';
  var flame = 0, phaseTimer = 0, shake = 0, particles = [];
  var stars = null, lowFuelWarned = false, outFuelWarned = false;
  var keys = {}, touch = { tilt: 0, t: false };
  var auto = false, suppressSave = false, saveClock = 0;
  var view = { W: 0, H: 0, s: 1, camX: WW / 2, camY: 430 };

  function theme() { return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; }

  function buildTerrain() {
    var W = WORLDS[world], r = rng(Math.floor(Math.random() * 1e9));
    terrain = []; pads = [];
    var h = 120 + r() * 80, N = 60;
    var slots = [8, 18, 28, 38, 48];
    for (var i = slots.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var tmp = slots[i]; slots[i] = slots[j]; slots[j] = tmp; }
    var padAt = {};
    slots.slice(0, 3).forEach(function (sx, k) { padAt[sx] = [4, 3, 2][k]; });
    for (i = 0; i <= N; i++) {
      var x = i / N * WW;
      if (padAt[i]) {
        var w = padAt[i];
        pads.push({ x0: x, x1: (i + w) / N * WW, y: h, mult: { 4: 2, 3: 3, 2: 5 }[w] });
        for (var k2 = 0; k2 <= w; k2++) terrain.push([(i + k2) / N * WW, h]);
        i += w; continue;
      }
      h = clamp(h + (r() - 0.5) * W.jag * 2, 40, 360);
      terrain.push([x, h]);
    }
    var h0 = terrain[0][1], n = terrain.length;
    for (var k3 = 1; k3 <= 4; k3++) {
      var idx = n - k3;
      var onPad = pads.some(function (p) { return terrain[idx][0] >= p.x0 && terrain[idx][0] <= p.x1; });
      if (!onPad) terrain[idx][1] = lerp(terrain[idx][1], h0, (5 - k3) / 5);
    }
    terrain[n - 1][1] = h0;
  }
  function groundAt(x) {
    x = ((x % WW) + WW) % WW;
    for (var i = 0; i < terrain.length - 1; i++) {
      var x0 = terrain[i][0], y0 = terrain[i][1], x1 = terrain[i + 1][0], y1 = terrain[i + 1][1];
      if (x >= x0 && x <= x1) return lerp(y0, y1, (x - x0) / (x1 - x0 || 1));
    }
    return 0;
  }
  function newRound() {
    buildTerrain();
    ship = { x: rand(150, WW - 150), y: 760, vx: rand(-25, 25), vy: 0, a: 0, alive: true };
    wind = world === 1 ? rand(-4, 4) : 0;
    flame = 0; lowFuelWarned = fuel < 200; outFuelWarned = fuel <= 0;
    hideMsg();
    announce('Landing ' + round + ' on ' + WORLDS[world].label + '. Fuel ' + Math.round(fuel) +
      (world === 1 ? '. Wind ' + (wind < 0 ? 'left ' : 'right ') + Math.abs(wind).toFixed(1) + '.' : '.'));
  }

  // ── salvataggio / Continue ──
  function save() {
    if (suppressSave || state === 'menu' || state === 'over' || !ship) return;
    store.set('save', {
      world: world, terrain: terrain, pads: pads, ship: ship,
      fuel: Math.round(fuel), score: score, round: round,
      landings: landings, wind: wind
    });
  }
  function loadSave() {
    var sv = store.get('save', null);
    if (!sv || !WORLDS[sv.world] || !Array.isArray(sv.terrain) || !Array.isArray(sv.pads) ||
        !sv.ship || !(sv.fuel > 0)) return null;
    return sv;
  }

  function enterGame() {
    startEl.classList.add('hidden');
    overlayEl.classList.add('hidden');
    overlayKind = '';
    hudEl.classList.remove('hidden');
    scoreEl.classList.remove('hidden');
    pauseBtn.classList.remove('hidden');
    fuelWrap.classList.remove('hidden');
    var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    touchEl.classList.toggle('hidden', !coarse);
    keysHint.classList.toggle('hidden', !!coarse);
    resize();
    updateHud();
  }
  function startFlight(w, countPlayed) {
    world = w;
    store.set('world', w);
    score = 0; round = 1; landings = 0; fuel = 1000;
    auto = false;
    state = 'playing';
    newRound();
    if (countPlayed) store.set('played', store.get('played', 0) + 1);
    enterGame();
    save();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }
  function continueFlight() {
    var sv = loadSave();
    if (!sv) return;
    world = sv.world; terrain = sv.terrain; pads = sv.pads; ship = sv.ship;
    fuel = sv.fuel; score = sv.score || 0; round = sv.round || 1;
    landings = sv.landings || 0; wind = sv.wind || 0;
    flame = 0; lowFuelWarned = fuel < 200; outFuelWarned = false;
    store.set('played', store.get('played', 0) + 1);
    enterGame();
    state = 'paused';
    showOverlay('pause', 'Flight continued', 'Moon Lander',
      WORLDS[world].label + ' · landing ' + round + ' · ' + score + ' points · fuel ' + Math.round(fuel) +
      '. The module is frozen until you resume.',
      { label: 'Resume flight', onClick: resume },
      { label: 'Restart flight', onClick: function () { startFlight(world, false); } });
    announce('Flight continued on ' + WORLDS[world].label + ', landing ' + round + '. Paused.');
  }

  // ── fisica (passo fisso, costanti originali) ──
  function autopilot() {
    var best = null, bestDx = 1e9;
    pads.forEach(function (p) {
      var tx = (p.x0 + p.x1) / 2, dx = tx - ship.x;
      if (dx > WW / 2) dx -= WW; if (dx < -WW / 2) dx += WW;
      if (Math.abs(dx) < Math.abs(bestDx)) { bestDx = dx; best = p; }
    });
    var alt = ship.y - 14 - groundAt(ship.x);
    var desVx = clamp(bestDx * 0.09, -20, 20);
    if (alt < 90) desVx = clamp(bestDx * 0.05, -6, 6);
    var desA = clamp((desVx - ship.vx) * 0.028, -0.55, 0.55);
    if (alt < 60) desA = clamp(desA, -0.16, 0.16);
    ship.a += clamp(desA - ship.a, -2.2 / 120, 2.2 / 120);
    var desVy = -clamp(alt * 0.07, 4.5, 30);
    return fuel > 0 && ship.vy < desVy;
  }
  function step(dt) {
    if (state === 'landed' || state === 'crashed') {
      flame = Math.max(0, flame - dt * 4);
      phaseTimer -= dt;
      if (phaseTimer <= 0) { round++; state = 'playing'; newRound(); save(); }
      return;
    }
    if (state !== 'playing' || !ship) return;
    var W = WORLDS[world];
    var left = keys.ArrowLeft || keys.KeyA;
    var right = keys.ArrowRight || keys.KeyD;
    var thrust = (keys.ArrowUp || keys.KeyW || keys.Space || touch.t) && fuel > 0;
    if (auto) thrust = autopilot();
    if (!auto) {
      if (left) ship.a -= 2.2 * dt;
      if (right) ship.a += 2.2 * dt;
      if (touch.tilt) ship.a += 2.2 * dt * touch.tilt; // joystick TILT proporzionale
      ship.a = clamp(ship.a, -Math.PI * 0.6, Math.PI * 0.6);
    }
    var ax = thrust ? Math.sin(ship.a) * W.g * 3.1 : 0;
    var ay = thrust ? Math.cos(ship.a) * W.g * 3.1 : 0;
    if (thrust) {
      fuel = Math.max(0, fuel - 32 * dt);
      if (Math.random() < 0.25) noise(0.07, 0.028, 320);
      if (fuel <= 0 && !outFuelWarned) {
        outFuelWarned = true;
        showMsg('⚠ Out of fuel — falling!', 'bad');
        announce('Out of fuel. The module is falling.');
      }
    }
    if (fuel < 200 && fuel > 0 && !lowFuelWarned) {
      lowFuelWarned = true;
      showMsg('⚠ Fuel low: ' + Math.round(fuel), 'bad');
      tone(440, 0.14, 'square', 0.06);
    }
    flame = reduced ? (thrust ? 1 : 0) : lerp(flame, thrust ? 1 : 0, Math.min(1, dt * 12));
    ship.vx += (ax + wind * 0.1) * dt * 10;
    ship.vy += (ay - W.g) * dt * 10;
    ship.x += ship.vx * dt;
    ship.y += ship.vy * dt;
    if (ship.x < 0) ship.x += WW;
    if (ship.x > WW) ship.x -= WW;
    if (ship.y > 1100) ship.vy = Math.min(ship.vy, 0);
    var g = groundAt(ship.x);
    if (ship.y - 14 <= g) {
      var pad = null;
      pads.forEach(function (p) { if (ship.x - 10 > p.x0 && ship.x + 10 < p.x1) pad = p; });
      var soft = Math.abs(ship.vy) < 10 && Math.abs(ship.vx) < 6 && Math.abs(ship.a) < 0.22;
      if (pad && soft) land(pad);
      else crash(pad ? (Math.abs(ship.vy) >= 10 ? 'Too fast!' :
        Math.abs(ship.a) >= 0.22 ? 'Not level!' : 'Sliding sideways!') : 'Missed the pad!');
    }
    saveClock += dt;
    if (saveClock > 1 && state === 'playing') { saveClock = 0; save(); }
  }
  function burst(x, y, colors, n, speed) {
    if (reduced) return;
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = speed * (0.25 + Math.random() * 0.75);
      particles.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.abs(Math.sin(a) * v) * 0.8,
        life: 0.9 + Math.random() * 0.7, c: colors[i % colors.length], r: 1.6 + Math.random() * 2.4 });
    }
  }
  function land(pad) {
    var gentle = Math.max(0, 10 - Math.abs(ship.vy)); // prima di azzerare (fix)
    var pts = Math.round((50 + gentle * 5) * pad.mult);
    state = 'landed'; phaseTimer = 2.2;
    ship.y = pad.y + 14; ship.vy = 0; ship.vx = 0; ship.a = 0;
    score += pts; landings++;
    fuel = Math.min(1000, fuel + 120);
    showMsg('✓ Perfect landing! +' + pts + ' (×' + pad.mult + ' pad, +120 fuel)', 'good');
    announce('Perfect landing. Plus ' + pts + ' points. Score ' + score + ', fuel ' + Math.round(fuel) + '.');
    landSound();
    burst(ship.x, ship.y - 14, ['#e8e2d0', '#ffffff', '#ffcf4a'], 26, 90);
    updateHud(); save();
  }
  function crash(why) {
    ship.alive = false;
    fuel = Math.max(0, fuel - 250);
    shake = reduced ? 0 : 10;
    noise(0.8, 0.22, 480);
    burst(ship.x, ship.y, ['#ffcf4a', '#ff6a3d', '#ffffff', '#888888'], 60, 240);
    showMsg('✕ ' + why + ' −250 fuel', 'bad');
    announce('Crashed. ' + why + ' Fuel left ' + Math.round(fuel) + '.');
    updateHud();
    if (fuel <= 0) { endGame(why); return; }
    state = 'crashed'; phaseTimer = 1.8;
    save();
  }
  function endGame(why) {
    state = 'over'; phaseTimer = 0;
    store.del('save');
    var b = store.get('best-' + world, 0), rec = score > b;
    if (rec) store.set('best-' + world, score);
    setTimeout(function () {
      if (state !== 'over') return;
      showOverlay('over', 'Out of fuel', score + ' points',
        why + ' ' + landings + (landings === 1 ? ' landing' : ' landings') + ' on ' + WORLDS[world].label +
        ' · best ' + Math.max(b, score) + (rec && b > 0 ? ' — new record!' : '.'),
        { label: 'Fly again', onClick: function () { startFlight(world, true); } },
        { label: 'Change world', onClick: toMenu });
    }, reduced ? 0 : 1100);
  }

  // ── disegno ──
  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    view.W = window.innerWidth; view.H = window.innerHeight;
    canvas.width = Math.round(view.W * dpr);
    canvas.height = Math.round(view.H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  function layout() {
    var W = view.W, H = view.H;
    var alt = ship ? ship.y - groundAt(ship.x) : 400;
    var k = 1 - clamp((alt - 30) / 260, 0, 1);
    var base = Math.min(W / 720, H / 780);
    view.s = base * (1 + k * 1.3);
    view.camX = ship ? ship.x : WW / 2;
    view.camY = lerp(430, ship ? ship.y - 20 : 430, k);
    if (ship) {
      // il suolo sotto la navicella deve restare visibile sopra il
      // carburante, e la navicella sotto l'HUD: limita lo zoom
      var gnd = groundAt(ship.x);
      if (view.camY > gnd) view.s = Math.min(view.s, (H * 0.44 - 66) / (view.camY - gnd));
      if (ship.y > view.camY + 40) view.s = Math.min(view.s, Math.max(0.2, (H * 0.56 - (W <= 640 ? 318 : 118)) / (ship.y - view.camY)));
    }
  }
  function sx(x) { return view.W / 2 + (x - view.camX) * view.s; }
  function sy(y) { return view.H * 0.56 - (y - view.camY) * view.s; }

  function drawLander(x, y, s, a, fl) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s);
    if (fl > 0.05 && ship.alive) {
      var len = 18 + fl * 22 + (reduced ? 0 : Math.random() * 8);
      var g = ctx.createLinearGradient(0, 10, 0, 10 + len);
      g.addColorStop(0, 'rgba(255,255,220,.95)');
      g.addColorStop(0.4, 'rgba(255,170,60,.8)');
      g.addColorStop(1, 'rgba(255,60,30,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(-6, 10); ctx.quadraticCurveTo(0, 10 + len * 1.1, 6, 10); ctx.fill();
    }
    ctx.strokeStyle = '#c8ccd4'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-8, 4); ctx.lineTo(-15, 14); ctx.moveTo(8, 4); ctx.lineTo(15, 14);
    ctx.moveTo(-18, 14); ctx.lineTo(-12, 14); ctx.moveTo(12, 14); ctx.lineTo(18, 14);
    ctx.stroke();
    var g2 = ctx.createLinearGradient(-12, 0, 12, 0);
    g2.addColorStop(0, '#8a6a1a'); g2.addColorStop(0.5, '#f2cf6a'); g2.addColorStop(1, '#8a6a1a');
    ctx.fillStyle = g2;
    ctx.beginPath(); ctx.moveTo(-12, -2); ctx.lineTo(12, -2); ctx.lineTo(10, 8); ctx.lineTo(-10, 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3a3a40'; ctx.fillRect(-4, 8, 8, 3);
    var g3 = ctx.createLinearGradient(-10, -16, 10, -2);
    g3.addColorStop(0, '#f0f2f6'); g3.addColorStop(1, '#8a92a0');
    ctx.fillStyle = g3;
    ctx.beginPath(); ctx.moveTo(-10, -2); ctx.lineTo(-8, -14); ctx.lineTo(0, -18); ctx.lineTo(8, -14); ctx.lineTo(10, -2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#1e2a3a';
    ctx.beginPath(); ctx.moveTo(-5, -12); ctx.lineTo(0, -15); ctx.lineTo(5, -12); ctx.lineTo(4, -7); ctx.lineTo(-4, -7); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(160,220,255,.6)'; ctx.fillRect(-3, -12, 2, 3);
    ctx.strokeStyle = 'rgba(122,84,10,.55)'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-11, 0); ctx.lineTo(11, 0); ctx.moveTo(-10.4, 3.4); ctx.lineTo(10.4, 3.4);
    ctx.moveTo(-5, -2); ctx.lineTo(-4.4, 8); ctx.moveTo(5, -2); ctx.lineTo(4.4, 8);
    ctx.stroke();
    ctx.strokeStyle = '#c8ccd4'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(6, -16); ctx.lineTo(9, -22); ctx.stroke();
    ctx.fillStyle = '#ffcf4a';
    ctx.beginPath(); ctx.arc(9.6, -22.6, 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function draw() {
    var W = view.W, H = view.H;
    if (!W) return;
    var Wd = WORLDS[world], light = theme() === 'light';
    var skyCols = light ? Wd.skyLight : Wd.skyDark;
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, skyCols[0]); sky.addColorStop(1, skyCols[1]);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    if (!terrain.length) { world = clamp(store.get('world', 0), 0, 2); buildTerrain(); ship = { x: WW / 2, y: 700, vx: 0, vy: 0, a: 0, alive: true }; }
    layout();
    ctx.save();
    if (shake > 0) { ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= 0.86; if (shake < 0.3) shake = 0; }
    if (!stars) { var r = rng(12345); stars = Array.from({ length: 160 }, function () { return [r(), r(), r()]; }); }
    stars.forEach(function (st) {
      ctx.fillStyle = light ? 'rgba(40,60,90,' + (0.12 + st[2] * 0.2) + ')'
        : 'rgba(255,255,255,' + ((world === 1 ? 0.25 : 0.5) * (0.4 + st[2])) + ')';
      var sz = st[2] > 0.85 ? 2 : 1;
      ctx.fillRect(st[0] * W, st[1] * H * 0.8, sz, sz);
    });
    // pianeta sullo sfondo: Terra (Luna), sole polveroso (Marte),
    // gigante gassoso (luna di ghiaccio), con alone morbido
    var ex = W * 0.84, ey = H * 0.2, er = Math.min(W, H) * 0.062;
    var halo = ctx.createRadialGradient(ex, ey, er * 0.4, ex, ey, er * 2.6);
    halo.addColorStop(0, light ? 'rgba(255,255,255,.35)' : 'rgba(140,180,255,.28)');
    halo.addColorStop(1, 'rgba(140,180,255,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(ex, ey, er * 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = Wd.planet; ctx.fillRect(ex - er, ey - er, er * 2, er * 2);
    if (world === 0) { // continenti e nuvole
      ctx.fillStyle = '#4a9a5a';
      ctx.beginPath(); ctx.ellipse(ex - er * .4, ey - er * .32, er * .3, er * .22, .5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(ex - er * .12, ey - er * .05, er * .22, er * .16, -.3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(ex + er * .28, ey + er * .34, er * .28, er * .2, -.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.beginPath(); ctx.ellipse(ex - er * .14, ey - er * .52, er * .42, er * .12, .15, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(ex + er * .24, ey + er * .02, er * .38, er * .11, -.1, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(ex - er * .3, ey + er * .42, er * .3, er * .1, .1, 0, Math.PI * 2); ctx.fill();
    } else if (world === 2) { // bande del gigante
      ctx.fillStyle = 'rgba(255,240,214,.75)';
      ctx.fillRect(ex - er, ey - er * .55, er * 2, er * .3);
      ctx.fillRect(ex - er, ey + er * .12, er * 2, er * .34);
      ctx.fillStyle = 'rgba(190,110,60,.8)';
      ctx.beginPath(); ctx.ellipse(ex + er * .25, ey + er * .3, er * .3, er * .16, 0, 0, Math.PI * 2); ctx.fill();
    } else { // sole marziano velato di polvere
      ctx.fillStyle = 'rgba(255,236,200,.9)';
      ctx.beginPath(); ctx.arc(ex, ey, er * .62, 0, Math.PI * 2); ctx.fill();
    }
    var shade = ctx.createLinearGradient(ex - er, ey, ex + er, ey);
    shade.addColorStop(0, 'rgba(0,0,20,0)'); shade.addColorStop(1, 'rgba(0,0,20,.38)');
    ctx.fillStyle = shade; ctx.fillRect(ex - er, ey - er, er * 2, er * 2);
    ctx.restore();

    // guida di traiettoria (senza motore) + vettore velocità
    if (guideOn && state === 'playing' && ship && ship.alive) {
      var gx = ship.x, gy = ship.y, gvx = ship.vx, gvy = ship.vy;
      ctx.fillStyle = light ? 'rgba(20,40,80,.55)' : 'rgba(255,255,255,.55)';
      for (var t = 0; t < 30; t++) {
        var dt = 0.09;
        gvx += wind * 0.1 * dt * 10;
        gvy += -Wd.g * dt * 10;
        gx += gvx * dt; gy += gvy * dt;
        if (gy - 14 <= groundAt(gx)) break;
        if (t % 2 === 0) { ctx.beginPath(); ctx.arc(sx(gx), sy(gy), 2.2, 0, Math.PI * 2); ctx.fill(); }
      }
      ctx.strokeStyle = Math.abs(ship.vy) >= 10 || Math.abs(ship.vx) >= 6 ? '#ff7a6a' : '#7cf0a4';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(sx(ship.x), sy(ship.y));
      ctx.lineTo(sx(ship.x + ship.vx * 1.6), sy(ship.y + ship.vy * 1.6));
      ctx.stroke();
    }

    // montagne lontane in parallasse (deterministiche, dietro il terreno)
    (function () {
      var mr = rng(913 + world * 37), pts = [];
      for (var i = 0; i <= 14; i++) pts.push([i / 14, 0.2 + mr() * 0.24]);
      ctx.fillStyle = light ? 'rgba(70,90,130,.28)'
        : world === 1 ? 'rgba(90,40,24,.55)' : world === 2 ? 'rgba(46,74,108,.38)' : 'rgba(40,48,80,.65)';
      ctx.beginPath(); ctx.moveTo(-10, H + 10);
      pts.forEach(function (pt) {
        var px = pt[0] * (W + 240) - 120 - ((view.camX * view.s * 0.12) % 90);
        ctx.lineTo(px, H * (1 - pt[1] * 0.55));
      });
      ctx.lineTo(W + 10, H + 10); ctx.closePath(); ctx.fill();
    })();

    // terreno (tre volte, mondo che si richiude)
    [-WW, 0, WW].forEach(function (off) {
      ctx.beginPath();
      ctx.moveTo(sx(terrain[0][0] + off), H + 10);
      terrain.forEach(function (p) { ctx.lineTo(sx(p[0] + off), sy(p[1])); });
      ctx.lineTo(sx(terrain[terrain.length - 1][0] + off), H + 10);
      ctx.closePath();
      var gg = ctx.createLinearGradient(0, H * 0.35, 0, H);
      gg.addColorStop(0, light ? Wd.groundLight : Wd.ground);
      gg.addColorStop(1, light ? Wd.ground : '#2c2a26');
      ctx.fillStyle = gg; ctx.fill();
      // crateri deterministici
      ctx.save(); ctx.clip();
      var cr = rng(71 + world);
      ctx.fillStyle = 'rgba(0,0,0,.16)';
      for (var i = 0; i < 46; i++) {
        var cx = cr() * WW + off, cy = groundAt(cx - off) - cr() * 60, rad = 6 + cr() * 20;
        ctx.beginPath(); ctx.ellipse(sx(cx), sy(cy), rad * view.s, rad * 0.32 * view.s, 0, 0, Math.PI * 2); ctx.fill();
      }
      // sassi e granelli sulla superficie
      var sr = rng(401 + world);
      for (var si = 0; si < 90; si++) {
        var sxp = sr() * WW + off, syp = groundAt(sxp - off) - sr() * 46;
        ctx.fillStyle = sr() > 0.5 ? 'rgba(255,255,255,.2)' : 'rgba(0,0,0,.22)';
        ctx.beginPath();
        ctx.ellipse(sx(sxp), sy(syp), (1.4 + sr() * 3.4) * view.s, (1 + sr() * 1.8) * view.s, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (world === 2) { // scintillii sul ghiaccio
        ctx.fillStyle = 'rgba(255,255,255,.85)';
        var ir = rng(77);
        for (var ii = 0; ii < 26; ii++) {
          var ixp = ir() * WW + off, iyp = groundAt(ixp - off) - ir() * 30;
          ctx.fillRect(sx(ixp), sy(iyp), 2, 2);
        }
      }
      ctx.restore();
      ctx.strokeStyle = light ? 'rgba(40,40,50,.45)' : 'rgba(255,255,255,.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      terrain.forEach(function (p, i) { if (i) ctx.lineTo(sx(p[0] + off), sy(p[1])); else ctx.moveTo(sx(p[0] + off), sy(p[1])); });
      ctx.stroke();
      pads.forEach(function (p) {
        var x0 = sx(p.x0 + off), x1 = sx(p.x1 + off), y = sy(p.y);
        if (x1 < -60 || x0 > W + 60) return;
        ctx.strokeStyle = 'rgba(30,32,40,.65)'; ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(x0 + 4, y + 2); ctx.lineTo(x0 - 2, y + 9);
        ctx.moveTo(x1 - 4, y + 2); ctx.lineTo(x1 + 2, y + 9);
        ctx.moveTo((x0 + x1) / 2, y + 2); ctx.lineTo((x0 + x1) / 2, y + 8);
        ctx.stroke();
        ctx.fillStyle = light ? '#f4f4ee' : '#d8d8d0';
        ctx.fillRect(x0, y - 3, x1 - x0, 5);
        ctx.fillStyle = '#3a3a40';
        for (var k = 0; k < 5; k++) ctx.fillRect(lerp(x0, x1, k / 4) - 1.5, y - 3, 3, 5);
        for (k = 0; k < 6; k++) {
          var on = reduced || Math.sin(performance.now() / 280 + k) > 0;
          if (on) {
            ctx.fillStyle = 'rgba(255,207,74,.3)';
            ctx.beginPath(); ctx.arc(lerp(x0, x1, k / 5), y - 6, 5.5, 0, Math.PI * 2); ctx.fill();
          }
          ctx.fillStyle = on ? '#ffcf4a' : '#8a6a1a';
          ctx.beginPath(); ctx.arc(lerp(x0, x1, k / 5), y - 6, 2.2, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = light ? '#7a5600' : '#ffcf4a';
        ctx.font = '900 13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('×' + p.mult, (x0 + x1) / 2, y + 17);
        // frecce verso la piazzola
        ctx.beginPath();
        ctx.moveTo((x0 + x1) / 2 - 6, y - 22); ctx.lineTo((x0 + x1) / 2 + 6, y - 22); ctx.lineTo((x0 + x1) / 2, y - 14);
        ctx.closePath(); ctx.fill();
      });
    });

    if (ship && ship.alive) drawLander(sx(ship.x), sy(ship.y), Math.max(0.85, view.s * 1.65), ship.a, flame);
    // particelle
    particles = particles.filter(function (p) { return p.life > 0; });
    particles.forEach(function (p) {
      p.life -= 1 / 60; p.x += p.vx / 60; p.y += p.vy / 60; p.vy -= 160 / 60;
      ctx.globalAlpha = clamp(p.life, 0, 1);
      ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), p.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // ── HUD / messaggi ──
  function announce(text) { srEl.textContent = text; }
  var msgTimer = 0;
  function showMsg(text, kind) {
    msgEl.textContent = text;
    msgEl.className = kind || '';
    clearTimeout(msgTimer);
    msgTimer = setTimeout(hideMsg, 2600);
  }
  function hideMsg() { msgEl.classList.add('hidden'); }
  function inst(rowId, valId, text, warn) {
    $(valId).textContent = text;
    var row = $(rowId);
    row.classList.toggle('warn', !!warn);
    row.classList.toggle('ok', !warn);
  }
  function updateHud() {
    if (!ship) return;
    var alt = Math.max(0, Math.round(ship.y - 14 - groundAt(ship.x)));
    $('hud-score').textContent = score;
    $('hud-round').textContent = WORLDS[world].mark + ' ' + WORLDS[world].label;
    $('hud-landing').textContent = 'Landing ' + round + ' · ' + landings + (landings === 1 ? ' touchdown' : ' touchdowns');
    $('hud-alt').textContent = alt;
    inst('inst-h', 'hud-h', Math.round(ship.vx) + (Math.abs(ship.vx) >= 6 ? ' ⚠' : ' ✓'), Math.abs(ship.vx) >= 6);
    inst('inst-v', 'hud-v', Math.round(ship.vy) + (Math.abs(ship.vy) >= 10 ? ' ⚠' : ' ✓'), Math.abs(ship.vy) >= 10);
    var tilt = Math.round(Math.abs(ship.a) * 180 / Math.PI);
    inst('inst-tilt', 'hud-tilt', tilt + '°' + (Math.abs(ship.a) >= 0.22 ? ' ⚠' : ' ✓'), Math.abs(ship.a) >= 0.22);
    $('inst-wind').classList.toggle('hidden', world !== 1);
    if (world === 1) {
      $('hud-wind').textContent = (wind < -0.05 ? '← ' : wind > 0.05 ? '→ ' : '') + Math.abs(wind).toFixed(1);
    }
    var f = Math.max(0, Math.round(fuel));
    $('fuel-label').textContent = (f < 200 ? '⚠ Fuel ' : 'Fuel ') + f;
    $('fuel-label').classList.toggle('low', f < 200);
    var fill = $('fuelfill');
    fill.style.width = (f / 10) + '%';
    fill.classList.toggle('low', f < 200);
    $('fuelbar').setAttribute('aria-valuenow', f);
  }

  // ── pannelli ──
  function showOverlay(kind, eyebrow, title, text, primary, secondary) {
    overlayKind = kind;
    $('ov-title').textContent = eyebrow;
    $('ov-name').textContent = title;
    $('ov-text').textContent = text;
    var p = $('ov-primary'), s = $('ov-secondary');
    p.textContent = primary.label; p.onclick = primary.onClick;
    if (secondary) {
      s.classList.remove('hidden');
      s.textContent = secondary.label; s.onclick = secondary.onClick;
    } else { s.classList.add('hidden'); s.onclick = null; }
    overlayEl.classList.remove('hidden');
    p.focus();
  }
  function pause() {
    if (state !== 'playing' && state !== 'landed' && state !== 'crashed') return;
    var was = state;
    state = 'paused';
    save();
    showOverlay('pause', 'Paused', 'Moon Lander',
      WORLDS[world].label + ' · landing ' + round + ' · ' + score + ' points · fuel ' + Math.round(fuel) +
      '. Safe touchdown: V under 10, H under 6, tilt under 13°.',
      { label: 'Resume', onClick: function () { resume(was); } },
      { label: 'Restart flight', onClick: function () { startFlight(world, false); } });
  }
  function resume(was) {
    if (state !== 'paused') return;
    state = (typeof was === 'string' && was !== 'paused') ? was : 'playing';
    overlayEl.classList.add('hidden');
    overlayKind = '';
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }
  function toMenu() {
    if (state === 'playing' || state === 'paused' || state === 'landed' || state === 'crashed') save();
    state = 'menu';
    overlayEl.classList.add('hidden');
    overlayKind = '';
    hudEl.classList.add('hidden');
    scoreEl.classList.add('hidden');
    pauseBtn.classList.add('hidden');
    fuelWrap.classList.add('hidden');
    touchEl.classList.add('hidden');
    keysHint.classList.add('hidden');
    hideMsg();
    startEl.classList.remove('hidden');
    refreshStart();
  }
  function refreshStart() {
    var sv = loadSave();
    var btn = $('btn-continue');
    if (sv) {
      btn.classList.remove('hidden');
      btn.textContent = 'Continue on ' + WORLDS[sv.world].label + ' — landing ' + (sv.round || 1) +
        ', ' + (sv.score || 0) + ' pts, fuel ' + Math.round(sv.fuel);
    } else btn.classList.add('hidden');
    WORLDS.forEach(function (w, i) {
      $('btn-world-' + i).textContent = 'Fly ' + w.label +
        (store.get('best-' + i, 0) ? ' · best ' + store.get('best-' + i, 0) : '');
    });
    $('record').textContent = 'Best — ' + WORLDS.map(function (w, i) {
      return w.mark + ' ' + store.get('best-' + i, 0);
    }).join(' · ') + ' · ' + store.get('played', 0) + ' flights';
  }

  // ── input ──
  [0, 1, 2].forEach(function (i) {
    $('btn-world-' + i).addEventListener('click', function () { startFlight(i, true); });
  });
  $('btn-continue').addEventListener('click', continueFlight);
  $('btn-pause').addEventListener('click', pause);
  $('ov-menu').addEventListener('click', toMenu);
  var soundBtn = $('btn-sound');
  function syncSound() {
    soundBtn.setAttribute('aria-pressed', muted ? 'false' : 'true');
    soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }
  function toggleMute() {
    muted = !muted; store.set('muted', muted); syncSound();
    if (!muted) tone(660, 0.08, 'sine', 0.06);
  }
  soundBtn.addEventListener('click', toggleMute);
  syncSound();

  // joystick TILT flottante: compare dove appoggia il dito nella
  // metà sinistra in basso, trascinare inclina in proporzione.
  var tiltZone = $('tilt-zone'), tiltStick = $('tilt-stick'), tiltKnob = $('tilt-knob');
  var tiltPointer = null, tiltHome = null;
  function tiltReset() {
    tiltPointer = null; touch.tilt = 0;
    tiltStick.classList.remove('active');
    tiltStick.style.left = ''; tiltStick.style.top = ''; tiltStick.style.bottom = '';
    tiltKnob.style.transform = 'translate(-50%,-50%)';
  }
  tiltZone.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    if (tiltPointer !== null) return;
    tiltPointer = e.pointerId;
    tiltHome = { x: e.clientX, y: e.clientY };
    tiltStick.style.left = e.clientX + 'px';
    tiltStick.style.top = e.clientY + 'px';
    tiltStick.style.bottom = 'auto';
    tiltStick.classList.add('active');
    try { tiltZone.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
  });
  tiltZone.addEventListener('pointermove', function (e) {
    if (e.pointerId !== tiltPointer || !tiltHome) return;
    var dx = Math.max(-42, Math.min(42, e.clientX - tiltHome.x));
    touch.tilt = Math.abs(dx) < 5 ? 0 : dx / 42;
    tiltKnob.style.transform = 'translate(calc(-50% + ' + dx + 'px),-50%)';
  });
  ['pointerup', 'pointercancel'].forEach(function (ev) {
    tiltZone.addEventListener(ev, function (e) { if (e.pointerId === tiltPointer) tiltReset(); });
  });
  tiltZone.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  var thrustBtn = $('btn-thrust'), thrustPointer = null;
  thrustBtn.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    thrustPointer = e.pointerId; touch.t = true;
    thrustBtn.classList.add('on');
    try { thrustBtn.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
  });
  ['pointerup', 'pointercancel'].forEach(function (ev) {
    thrustBtn.addEventListener(ev, function (e) {
      if (e.pointerId !== thrustPointer) return;
      thrustPointer = null; touch.t = false;
      thrustBtn.classList.remove('on');
    });
  });
  thrustBtn.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // ── fullscreen: pulsante rosso dentro il gioco, anche in menu ──
  // Safari iPhone non ha il fullscreen degli elementi: pulsante nascosto.
  // Se la richiesta viene rifiutata (iframe senza allowfullscreen) si nasconde.
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    btnFs.blur();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  [btnFs, pauseBtn, soundBtn].forEach(function (b) {
    b.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
  });

  document.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'KeyM') { toggleMute(); return; }
    if (e.code === 'KeyG' && (state === 'playing' || state === 'paused')) {
      guideOn = !guideOn; store.set('guide', guideOn);
      showMsg(guideOn ? 'Guide on (G)' : 'Guide off (G)', '');
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (e.code === 'Escape' && fsElement()) return; // Esc esce dal fullscreen, niente pausa
      if (state === 'paused' && overlayKind === 'pause') { e.preventDefault(); $('ov-primary').click(); }
      else if (state === 'playing' || state === 'landed' || state === 'crashed') { e.preventDefault(); pause(); }
      return;
    }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'Space'].indexOf(e.code) >= 0 &&
        (state === 'playing' || state === 'landed' || state === 'crashed')) e.preventDefault();
    keys[e.code] = true;
  });
  document.addEventListener('keyup', function (e) { keys[e.code] = false; });
  window.addEventListener('blur', function () {
    keys = {}; touch.t = false; tiltReset();
    thrustBtn.classList.remove('on');
    if (state === 'playing') pause();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state === 'playing') pause();
  });

  // ── loop a passo fisso 120/s ──
  var last = performance.now(), acc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (state === 'playing' || state === 'landed' || state === 'crashed') {
      acc += dt;
      var h = 1 / 120, guard = 0;
      while (acc >= h && guard < 40) { step(h); acc -= h; guard++; }
      if (guard >= 40) acc = 0;
      updateHud();
    }
    draw();
  }

  // ── avvio ──
  world = clamp(store.get('world', 0) | 0, 0, 2);
  resize();
  refreshStart();
  requestAnimationFrame(frame);

  // gancio per screenshot e prove headless (non salva, non conta voli)
  function arrange(n) {
    suppressSave = true;
    world = [0, 1, 2, 0][n] || 0;
    score = [640, 420, 980, 1810][n] || 0;
    round = [3, 2, 4, 6][n] || 1;
    landings = round - 1;
    fuel = [760, 540, 610, 880][n] || 760;
    buildTerrain();
    var pad = pads[1] || pads[0];
    ship = { x: (pad.x0 + pad.x1) / 2 + [90, -120, 26, 0][n], y: pad.y + [215, 250, 130, 14][n],
      vx: [-8, 12, -3, 0][n], vy: [-13, -18, -7, 0][n], a: [0.24, -0.3, 0.08, 0][n], alive: true };
    wind = world === 1 ? 2.6 : 0;
    flame = n === 3 ? 0 : 0.9;
    state = n === 3 ? 'landed' : 'playing';
    phaseTimer = 99;
    auto = false;
    enterGame();
    if (n === 3) showMsg('✓ Perfect landing! +450 (×3 pad, +120 fuel)', 'good');
    updateHud();
    suppressSave = false;
  }
  window.__moon = {
    arrange: arrange,
    state: function () {
      return {
        state: state, world: world, score: score, round: round, landings: landings,
        fuel: Math.round(fuel), wind: wind,
        ship: ship ? { x: ship.x, y: ship.y, vx: ship.vx, vy: ship.vy, a: ship.a, alive: ship.alive } : null,
        pads: pads.map(function (p) { return { x0: p.x0, x1: p.x1, y: p.y, mult: p.mult }; }),
        alt: ship ? Math.round(ship.y - 14 - groundAt(ship.x)) : 0
      };
    },
    // avanza la fisica in sincrono (prove di bilanciamento)
    fast: function (seconds, useAuto) {
      var wasAuto = auto;
      if (useAuto) auto = true;
      var steps = Math.round(seconds * 120);
      for (var i = 0; i < steps; i++) {
        if (state !== 'playing' && state !== 'landed' && state !== 'crashed') break;
        step(1 / 120);
      }
      auto = wasAuto;
      updateHud();
      return window.__moon.state();
    },
    setShip: function (patch) { Object.assign(ship, patch); updateHud(); },
    setFuel: function (f) { fuel = f; updateHud(); }
  };
})();
