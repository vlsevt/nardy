(() => {
  const $ = (id) => document.getElementById(id);
  const SVG = 'http://www.w3.org/2000/svg';
  const NAMES = { w: 'белые', b: 'чёрные' };
  const NAMES_ACC = { w: 'белых', b: 'чёрных' };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Наборы фишек. base — материал ободка и шашек в лотке; sound — свой звук хода (иначе стук);
  // roll — свой звук броска кубиков (вместо стука); win — звук победы; flag — флаг на экране при победе; doubles — 6 звуков для дублей 1-1 … 6-6 (играют при выпадении дубля и на каждый прыжок в этот ход)
  const SKINS = {
    white: { name: 'Белые', base: 'w' },
    black: { name: 'Чёрные', base: 'b' },
    putin: {
      name: 'Путин', base: 'b', img: '/skins/putin.png', sound: '/skins/putin.mp3',
      roll: '/skins/putin/roll.mp3', // свой звук любого броска кубиков вместо стука
      doubles: [1, 2, 3, 4, 5, 6].map((n) => `/skins/putin/d${n}.mp3`),
      win: '/skins/putin/win.mp3', flag: 'ru',
    },
    trump: {
      name: 'Трамп', base: 'w', img: '/skins/trump.png', sound: '/skins/trump.mp3',
      roll: '/skins/trump/roll.mp3',
      doubles: [1, 2, 3, 4, 5, 6].map((n) => `/skins/trump/d${n}.mp3`),
      win: '/skins/trump/win.mp3', flag: 'us',
    },
    ldpr: {
      name: 'Жириновский', base: 'b', img: '/skins/ldpr.png', sound: '/skins/ldpr.mp3',
      roll: '/skins/ldpr/roll.mp3',
      doubles: [1, 2, 3, 4, 5, 6].map((n) => `/skins/ldpr/d${n}.mp3`),
      win: '/skins/ldpr/win.mp3', flag: '/skins/ldpr/flag.jpg', // флаг — картинка
    },
    new1: {
      name: 'Адольф', base: 'b', img: '/skins/new1.png', sound: '/skins/new1.mp3',
      roll: '/skins/new1/roll.mp3',
      // d5.mp3 и d6.mp3 — свои файлы владельца; dN.mp3 играет на дубле N-N
      doubles: [1, 2, 3, 4, 5, 6].map((n) => `/skins/new1/d${n}.mp3`),
      win: '/skins/new1/win.mp3', winStream: true, // длинная музыка — играет потоком и стихает с новой партией
      // слот для флага при победе: положите картинку в public/skins/new1/flag.webp
      // (пока файла нет, при победе анимации флага не будет)
      flag: '/skins/new1/flag.webp',
    },
    luka: {
      name: 'Лукашенко', base: 'w', img: '/skins/luka.png', sound: '/skins/luka.mp3',
      roll: '/skins/luka/roll.mp3',
      doubles: [1, 2, 3, 4, 5, 6].map((n) => `/skins/luka/d${n}.mp3`),
      win: '/skins/luka/win.mp3', winStream: true,
      flag: '/skins/luka/flag.jpg',
    },
  };

  const params = new URLSearchParams(location.search);
  const code = (params.get('room') || '').toUpperCase();
  let myColor = null;
  let state = null;
  let selected = null; // индекс пункта, откуда ходим
  let socket = null;

  // ---------- Установка на устройство (PWA) ----------
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ua = navigator.userAgent;
  const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(ua);
  const isTouch = navigator.maxTouchPoints > 0;
  let installEvent = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; });
  window.addEventListener('appinstalled', () => document.querySelectorAll('.installBtn').forEach((b) => b.classList.add('hidden')));
  document.querySelectorAll('.installBtn').forEach((b) => {
    if (standalone) b.classList.add('hidden');
    b.onclick = async () => {
      if (installEvent) {
        installEvent.prompt();
        await installEvent.userChoice;
        installEvent = null;
        return;
      }
      let html;
      if (isIOS) {
        html = '<ol><li>Откройте этот сайт в <b>Safari</b>.</li><li>Нажмите кнопку <b>«Поделиться»</b> (квадрат со стрелкой вверх) внизу экрана.</li><li>Прокрутите и выберите <b>«На экран „Домой“»</b>.</li><li>Нажмите <b>«Добавить»</b>.</li></ol><p class="muted">Иконка «Нарды» появится на главном экране. Из неё игра открывается на весь экран — особенно удобно горизонтально.</p>';
      } else if (isAndroid) {
        html = '<ol><li>Откройте сайт в <b>Chrome</b>.</li><li>Нажмите меню <b>⋮</b> справа вверху.</li><li>Выберите <b>«Установить приложение»</b> или <b>«Добавить на главный экран»</b>.</li></ol>';
      } else {
        html = '<ol><li>Откройте сайт в <b>Chrome</b> или <b>Edge</b>.</li><li>Нажмите значок установки <b>⊕</b> справа в адресной строке (или меню <b>⋮</b> → «Установить»).</li></ol><p class="muted">На телефоне откройте ту же ссылку и нажмите эту кнопку там — покажу инструкцию для вашего телефона.</p>';
      }
      $('installText').innerHTML = html;
      $('installModal').classList.remove('hidden');
    };
  });
  $('installClose').onclick = () => $('installModal').classList.add('hidden');

  // ---------- Звук: стук шашки и кубиков по деревянной доске ----------
  let muted = localStorage.getItem('nardy-mute') === '1';
  let actx = null;
  function audio() {
    if (muted) return null;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      return actx;
    } catch { return null; }
  }
  // iOS разрешает звук только после первого касания
  const unlock = () => { const c = audio(); if (c) { setTimeout(loadMoveSounds, 0); const b = c.createBuffer(1, 1, 22050); const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('touchend', unlock, { once: true });

  let noiseCache = null;
  function noise(ctx) {
    if (!noiseCache) {
      noiseCache = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.3), ctx.sampleRate);
      const d = noiseCache.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseCache;
  }

  // Короткий «тук»: щелчок поверхности + отклик шашки + гул деревянной доски
  function knock(when = 0, opt = {}) {
    const ctx = audio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.005 + when;
    const vol = (opt.vol || 1) * (0.85 + Math.random() * 0.3);
    const pitch = (opt.pitch || 1) * (0.93 + Math.random() * 0.14);
    const out = ctx.createGain();
    out.gain.value = 0.8 * vol;
    out.connect(ctx.destination);

    const click = ctx.createBufferSource();
    click.buffer = noise(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 2600 * pitch; bp.Q.value = 0.9;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.9, t);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.022);
    click.connect(bp).connect(cg).connect(out);
    click.start(t, Math.random() * 0.2, 0.04);

    const body = ctx.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(520 * pitch, t);
    body.frequency.exponentialRampToValueAtTime(260 * pitch, t + 0.05);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.exponentialRampToValueAtTime(0.45, t + 0.003);
    bg.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    body.connect(bg).connect(out);
    body.start(t); body.stop(t + 0.1);

    const res = ctx.createBufferSource();
    res.buffer = noise(ctx);
    const rf = ctx.createBiquadFilter();
    rf.type = 'bandpass'; rf.frequency.value = 170 * pitch; rf.Q.value = 7;
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(1.6, t);
    rg.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    res.connect(rf).connect(rg).connect(out);
    res.start(t, Math.random() * 0.1, 0.16);
  }

  // Звук хода зависит от набора фишек: у наборов с картинками свой звук, у обычных — стук
  const skinSounds = {};
  function loadSkinSound(url) {
    const ctx = audio();
    if (!ctx || skinSounds[url]) return;
    skinSounds[url] = 'loading';
    fetch(url).then((r) => { if (!r.ok) throw new Error('missing'); return r.arrayBuffer(); })
      .then((ab) => new Promise((res, rej) => ctx.decodeAudioData(ab, res, rej)))
      .then((buf) => { skinSounds[url] = buf; })
      .catch((e) => { if (e && e.message === 'missing') skinSounds[url] = 'missing'; else delete skinSounds[url]; });
  }
  function loadMoveSounds() {
    for (const k in SKINS) {
      if (SKINS[k].sound) loadSkinSound(SKINS[k].sound);
      if (SKINS[k].roll) loadSkinSound(SKINS[k].roll);
      if (SKINS[k].win && !SKINS[k].winStream) loadSkinSound(SKINS[k].win);
      for (const u of SKINS[k].doubles || []) if (u) loadSkinSound(u);
    }
  }
  function playUrl(url) {
    const ctx = audio();
    if (!ctx) return false;
    loadSkinSound(url);
    const buf = skinSounds[url];
    if (!buf || buf === 'loading' || buf === 'missing') return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = 0.9;
    src.connect(g).connect(ctx.destination);
    src.start(ctx.currentTime + 0.01);
    return true;
  }
  // Звук дубля для набора фишек цвета color, если в этот ход выпал дубль и для него есть звук
  function doubleSoundUrl(color) {
    const g = state && state.game;
    const sk = SKINS[skinOf(color)];
    if (!g || !sk.doubles || g.dice.length !== 2 || g.dice[0] !== g.dice[1]) return null;
    return sk.doubles[g.dice[0] - 1] || null;
  }
  function moveSound(color) {
    if (!audio()) return;
    const url = doubleSoundUrl(color) || SKINS[skinOf(color)].sound;
    if (!url || !playUrl(url)) knock();
  }

  // Звук броска: у набора может быть свой, иначе — стук кубиков
  function rollSound(color) {
    const url = SKINS[skinOf(color)].roll;
    if (!url || !playUrl(url)) rattle();
  }

  // Кубики: серия лёгких стуков
  function rattle() {
    for (let i = 0; i < 7; i++) knock(i * 0.07 + Math.random() * 0.03, { vol: 0.35 + Math.random() * 0.25, pitch: 1.5 + Math.random() * 0.4 });
  }

  function updateSoundBtn() { $('soundBtn').textContent = muted ? '🔇 Звук' : '🔊 Звук'; }
  $('soundBtn').onclick = () => {
    muted = !muted;
    localStorage.setItem('nardy-mute', muted ? '1' : '0');
    updateSoundBtn();
    if (muted) stopWinMusic();
    if (!muted) knock();
  };
  updateSoundBtn();

  // ---------- Лобби ----------
  $('nameInput').value = localStorage.getItem('nardy-name') || '';

  function saveName() {
    const n = $('nameInput').value.trim();
    if (!n) { toast('Введите имя'); return null; }
    localStorage.setItem('nardy-name', n);
    return n;
  }
  function randomCode() {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 5; i++) s += abc[Math.floor(Math.random() * abc.length)];
    return s;
  }
  function goRoom(c) { location.search = '?room=' + encodeURIComponent(c); }

  $('createBtn').onclick = () => { if (saveName()) goRoom(randomCode()); };
  $('joinBtn').onclick = () => {
    const c = $('codeInput').value.trim().toUpperCase();
    if (!c) return toast('Введите код комнаты');
    if (saveName()) goRoom(c);
  };

  if (!code || !localStorage.getItem('nardy-name')) {
    $('lobby').classList.remove('hidden');
    if (code) {
      $('codeInput').value = code;
      $('createBtn').classList.add('hidden');
      document.querySelector('.or').classList.add('hidden');
    }
    return;
  }

  // ---------- Подключение ----------
  document.body.classList.add('in-game');
  $('gameView').classList.remove('hidden');
  $('shareInput').value = location.origin + '/?room=' + code;
  $('copyBtn').onclick = () => {
    navigator.clipboard?.writeText($('shareInput').value).then(() => toast('Скопировано', true), () => $('shareInput').select());
  };
  $('menuBtn').onclick = () => { location.href = '/'; };
  $('moreBtn').onclick = () => $('panel').classList.toggle('more');
  if (navigator.share) {
    $('shareBtn').classList.remove('hidden');
    $('shareBtn').onclick = () => navigator.share({ title: 'Длинные нарды', text: 'Сыграем в нарды?', url: $('shareInput').value }).catch(() => {});
  }
  const portraitPhone = () => isTouch && matchMedia('(orientation: portrait) and (max-width: 600px)').matches;
  if (portraitPhone() && localStorage.getItem('nardy-rotate-hint') !== '0') $('rotateHint').classList.remove('hidden');
  $('rotateClose').onclick = () => { $('rotateHint').classList.add('hidden'); localStorage.setItem('nardy-rotate-hint', '0'); };

  socket = io();
  socket.on('disconnect', () => $('offline').classList.remove('hidden'));
  const tokenKey = 'nardy-token-' + code;
  socket.on('connect', () => {
    $('offline').classList.add('hidden');
    socket.emit('join', { code, token: localStorage.getItem(tokenKey), name: localStorage.getItem('nardy-name') });
  });
  socket.on('joined', (d) => {
    myColor = d.color;
    localStorage.setItem(tokenKey, d.token);
    $('chatLog').textContent = '';
    d.chat.forEach(addChat);
    drawStatic();
  });
  socket.on('state', onState);
  socket.on('seat', (d) => { myColor = d.color; drawStatic(); });
  socket.on('fail', (m) => toast(m));
  socket.on('chat', addChat);

  const roll = () => { unlock(); socket.emit('roll'); };
  $('rollBtn').onclick = roll;
  $('undoBtn').onclick = () => socket.emit('undo');
  $('rematchBtn').onclick = () => socket.emit('rematch');
  $('chatForm').onsubmit = (e) => {
    e.preventDefault();
    const t = $('chatInput').value.trim();
    if (t) socket.emit('chat', t);
    $('chatInput').value = '';
  };

  function addChat(m) {
    const div = document.createElement('div');
    const b = document.createElement('b');
    b.textContent = m.name + ': ';
    div.append(b, document.createTextNode(m.text));
    $('chatLog').append(div);
    $('chatLog').scrollTop = 1e9;
  }

  let toastTimer;
  function toast(msg, ok) {
    const t = $('toast');
    t.textContent = msg;
    t.style.background = ok ? '#2f6b45' : '#8a2f2f';
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ---------- Геометрия доски ----------
  const view = () => myColor || 'w';
  const posOf = (color, idx) => (color === 'w' ? idx + 1 : ((idx + 12) % 24) + 1);
  // Поворот доски на 180°: белые и чёрные меняются местами. Направление хода не меняется.
  let flipped = localStorage.getItem('nardy-rot') === '1';
  const W = 736, H = 520, BW = 670;
  const boardX = () => (flipped ? 66 : 0);
  const trayX = () => (flipped ? 0 : 680);
  const colX = (c) => boardX() + 20 + c * 50 + (c >= 6 ? 30 : 0);
  const diceCenter = () => boardX() + (flipped ? 185 : 485);
  const colorIdxOf = (c) => (flipped ? 11 - c : c);

  $('flipBtn').onclick = () => {
    flipped = !flipped;
    localStorage.setItem('nardy-rot', flipped ? '1' : '0');
    drawStatic();
    if (state && !busy) render();
  };

  function slot(idx) {
    const q = posOf(view(), idx);
    const s = q <= 12 ? { top: true, c: 12 - q } : { top: false, c: q - 13 };
    if (flipped) { s.top = !s.top; s.c = 11 - s.c; }
    return s;
  }
  // Центр k-й шашки из n на пункте. Больше пяти — стопка сжимается, видны все шашки.
  function checkerXY(idx, k, n) {
    const { top, c } = slot(idx);
    const sp = n <= 5 ? 44 : 176 / (n - 1);
    return { x: colX(c) + 25, y: top ? 37 + k * sp : 483 - k * sp };
  }
  function trayXY(color, k) {
    const top = (color !== view()) !== flipped;
    return { x: trayX() + 28, y: top ? 20 + k * 15 : 500 - k * 15 };
  }

  function el(tag, attrs, parent) {
    const e = document.createElementNS(SVG, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.append(e);
    return e;
  }

  function myTurn() { return state && myColor && state.game.turn === myColor; }
  // Какими фишками играет цвет (пока не выбрали — обычные белые/чёрные)
  const skinOf = (color) => (state && state.game.skins && state.game.skins[color]) || (color === 'w' ? 'white' : 'black');

  // ---------- Реалистичная доска: текстура дерева рисуется один раз в canvas ----------
  function hash(x, y) {
    let h = (x * 374761393 + y * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }
  function vnoise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y) {
    let s = 0, a = 0.5, f = 1;
    for (let o = 0; o < 4; o++) { s += a * vnoise(x * f, y * f); f *= 2; a *= 0.5; }
    return s;
  }
  // ---------- Оформление доски (у каждого игрока своё, хранится в браузере) ----------
  const THEMES = {
    classic: {
      name: 'Классика',
      frame: { type: 'wood', light: [92, 52, 28], dark: [38, 18, 8], seed: 11, stretch: 1.2 },
      field: { type: 'wood', light: [226, 190, 140], dark: [176, 128, 78], seed: 97, stretch: 1.6 },
      base: '#3a2112',
      ptA: ['rgba(110,22,14,0.95)', 'rgba(160,52,32,0.9)'], ptB: ['rgba(22,28,22,0.95)', 'rgba(52,66,52,0.9)'],
      grain: true, inlay: 'rgba(255,225,170,0.35)',
      hinge: ['#5c4419', '#f0d38a', '#b8913f', '#4a3512'], well: ['#120a05', '#2a170c'],
    },
    casino: {
      name: 'Казино',
      frame: { type: 'wood', light: [128, 44, 26], dark: [52, 12, 8], seed: 31, stretch: 1.4 },
      field: { type: 'felt', base: [26, 104, 62], seed: 5 },
      base: '#3e0f08',
      ptA: ['rgba(238,226,196,0.96)', 'rgba(212,194,152,0.92)'], ptB: ['rgba(120,14,28,0.96)', 'rgba(170,34,52,0.92)'],
      inlay: 'rgba(240,200,100,0.75)', inlayW: 1.5,
      hinge: ['#6b4e12', '#ffe39a', '#d4a63c', '#5a3f0c'], well: ['#0b2a18', '#14432a'],
    },
    marble: {
      name: 'Мрамор',
      frame: { type: 'marble', base: [38, 40, 46], vein: [170, 170, 182], seed: 7, k: 1 },
      field: { type: 'marble', base: [238, 236, 230], vein: [150, 150, 162], seed: 42, k: 0.7 },
      base: '#202228',
      ptA: ['rgba(18,34,78,0.95)', 'rgba(44,72,128,0.9)'], ptB: ['rgba(150,112,40,0.95)', 'rgba(214,176,90,0.9)'],
      inlay: 'rgba(255,255,255,0.55)',
      hinge: ['#4a4d55', '#f2f4f8', '#a9adb7', '#3b3e45'], well: ['#15161a', '#2a2c33'],
    },
    neon: {
      name: 'Неон',
      frame: { type: 'metal', base: [26, 28, 36], seed: 3 },
      field: { type: 'felt', base: [16, 20, 42], seed: 9, amp: 6 },
      base: '#14161c',
      ptA: ['rgba(0,229,255,0.38)', 'rgba(0,229,255,0.06)'], ptB: ['rgba(255,43,214,0.38)', 'rgba(255,43,214,0.06)'],
      glow: ['#00e5ff', '#ff2bd6'], inlay: null,
      hinge: ['#2a2d36', '#8a90a0', '#4c5160', '#1c1e25'], well: ['#07080e', '#141a30'],
    },
    ebony: {
      name: 'Эбен',
      frame: { type: 'wood', light: [44, 28, 22], dark: [10, 5, 4], seed: 57, stretch: 1.1 },
      field: { type: 'wood', light: [132, 88, 54], dark: [78, 46, 24], seed: 23, stretch: 1.5 },
      base: '#120806',
      ptA: ['rgba(236,224,196,0.95)', 'rgba(206,188,150,0.9)'], ptB: ['rgba(26,16,12,0.95)', 'rgba(58,36,26,0.9)'],
      grain: true, inlay: 'rgba(230,190,90,0.7)', inlayW: 1.4,
      hinge: ['#6b4e12', '#ffe39a', '#d4a63c', '#5a3f0c'], well: ['#060302', '#1c0f08'],
    },
    sakura: {
      name: 'Сакура',
      frame: { type: 'wood', light: [214, 176, 132], dark: [162, 114, 72], seed: 71, stretch: 2 },
      field: { type: 'felt', base: [246, 234, 222], seed: 13, amp: 5 },
      base: '#9a6a40',
      ptA: ['rgba(232,120,150,0.92)', 'rgba(248,170,190,0.85)'], ptB: ['rgba(70,34,58,0.92)', 'rgba(110,60,92,0.85)'],
      inlay: 'rgba(120,70,50,0.45)',
      hinge: ['#5c4419', '#f0d38a', '#b8913f', '#4a3512'], well: ['#5e3c22', '#8a5c38'],
    },
  };
  let themeId = THEMES[localStorage.getItem('nardy-theme')] ? localStorage.getItem('nardy-theme') : 'classic';

  // Генераторы текстур. r — разрешение (для превью рисуем мельче, выглядит так же)
  function texCanvas(w, h, r, pix) {
    const cw = Math.max(1, Math.round(w * r)), ch = Math.max(1, Math.round(h * r));
    const cv = document.createElement('canvas');
    cv.width = cw; cv.height = ch;
    const cx = cv.getContext('2d');
    const img = cx.createImageData(cw, ch);
    const d = img.data;
    for (let py = 0; py < ch; py++) {
      for (let px = 0; px < cw; px++) {
        const c = pix(px / r, py / r);
        const i = (py * cw + px) * 4;
        d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
      }
    }
    cx.putImageData(img, 0, 0);
    return cv;
  }
  function makeTex(sp, r) {
    const s = sp.seed || 0;
    if (sp.type === 'wood') {
      const { light, dark, stretch = 1 } = sp;
      return texCanvas(W, H, r, (x, y) => {
        x = Math.floor(x); y = Math.floor(y);
        const n = fbm((x + s) * 0.006 / stretch, (y + s) * 0.05);
        let t = (Math.sin(y * 0.16 + n * 16 + Math.sin(x * 0.004 + s) * 2) + 1) / 2;
        t = Math.pow(t, 2.2) * 0.55 + n * 0.45;
        const f = (hash(x + s, y) - 0.5) * 10;
        return [0, 1, 2].map((k) => light[k] + (dark[k] - light[k]) * t + f);
      });
    }
    if (sp.type === 'felt') {
      const { base, amp = 10 } = sp;
      return texCanvas(W, H, r, (x, y) => {
        x = Math.floor(x); y = Math.floor(y);
        const n = (fbm((x + s) * 0.02, (y + s) * 0.02) - 0.5) * amp * 2;
        const f = (hash(x + s, y * 7) - 0.5) * amp * 1.6;
        return [base[0] + n + f, base[1] + n + f, base[2] + n + f];
      });
    }
    if (sp.type === 'marble') {
      const { base, vein, k = 1 } = sp;
      return texCanvas(W, H, r, (x, y) => {
        const n = fbm((x + s * 50) * 0.0035, (y + s * 30) * 0.0035);
        const n2 = fbm((x - s * 20) * 0.02, (y + s * 10) * 0.02);
        const v = Math.abs(Math.sin((x * 0.009 + y * 0.006) * k + n * 7 + n2 * 0.6));
        const v2 = Math.abs(Math.sin((x * 0.004 - y * 0.011) * k + n * 5 + s));
        const vv = Math.pow(1 - v, 18) * 0.7 + Math.pow(1 - v, 4) * 0.12 + Math.pow(1 - v2, 26) * 0.4;
        const cloud = (fbm((x + s) * 0.005, (y - s) * 0.005) - 0.5) * 22 + (hash(Math.floor(x), Math.floor(y)) - 0.5) * 4;
        return [0, 1, 2].map((i) => base[i] + cloud + (vein[i] - base[i]) * vv);
      });
    }
    // metal: шлифованный тёмный металл
    const { base } = sp;
    return texCanvas(W, H, r, (x, y) => {
      y = Math.floor(y);
      const n = (fbm(x * 0.002 + s, y * 0.9) - 0.5) * 22 + (hash(Math.floor(x), y) - 0.5) * 6;
      return [base[0] + n, base[1] + n, base[2] + n * 1.2];
    });
  }
  const texCache = {};
  function getTextures(th, r) {
    const key = th + '@' + r;
    if (!texCache[key]) texCache[key] = { frame: makeTex(THEMES[th].frame, r), field: makeTex(THEMES[th].field, r) };
    return texCache[key];
  }

  function roundRect(cx, x, y, w, h, r) {
    cx.beginPath();
    cx.moveTo(x + r, y);
    cx.arcTo(x + w, y, x + w, y + h, r);
    cx.arcTo(x + w, y + h, x, y + h, r);
    cx.arcTo(x, y + h, x, y, r);
    cx.arcTo(x, y, x + w, y, r);
    cx.closePath();
  }

  // Рисует всю доску темы в canvas. S — масштаб (2 — для игры, 0.3 — для превью)
  function drawBoardCanvas(th, S, r) {
    const T = THEMES[th];
    const cv = document.createElement('canvas');
    cv.width = Math.round(W * S); cv.height = Math.round(H * S);
    const cx = cv.getContext('2d');
    cx.scale(S, S);
    const t = getTextures(th, r);
    const bx = boardX(), tx = trayX();
    const blit = (img) => cx.drawImage(img, 0, 0, W, H);

    // Рама
    cx.save();
    cx.shadowColor = 'rgba(0,0,0,0.55)'; cx.shadowBlur = 18; cx.shadowOffsetY = 6;
    roundRect(cx, bx + 2, 2, BW - 4, H - 4, 16); cx.fillStyle = T.base; cx.fill();
    cx.restore();
    cx.save(); roundRect(cx, bx + 2, 2, BW - 4, H - 4, 16); cx.clip(); blit(t.frame);
    const bev = cx.createLinearGradient(bx, 0, bx + BW, H);
    bev.addColorStop(0, 'rgba(255,230,190,0.18)'); bev.addColorStop(0.5, 'rgba(0,0,0,0)'); bev.addColorStop(1, 'rgba(0,0,0,0.35)');
    cx.fillStyle = bev; cx.fillRect(bx, 0, BW, H);
    if (T.glow) { // неоновая подсветка по краю рамы
      roundRect(cx, bx + 6, 6, BW - 12, H - 12, 13);
      cx.shadowColor = T.glow[0]; cx.shadowBlur = 10; cx.strokeStyle = T.glow[0]; cx.lineWidth = 1.6; cx.stroke();
    }
    cx.restore();

    // Игровое поле (две половины)
    for (const [x0, w0] of [[bx + 14, 306], [bx + 350, 306]]) {
      cx.save();
      roundRect(cx, x0, 14, w0, 492, 4); cx.clip();
      blit(t.field);
      for (let c = 0; c < 12; c++) {
        const x = colX(c);
        if (x < x0 || x >= x0 + w0) continue;
        const a = colorIdxOf(c) % 2 === 0;
        const cols = a ? T.ptA : T.ptB;
        for (const top of [true, false]) {
          const base = top ? 14 : 506, tip = top ? 228 : 292;
          const tri = () => { cx.beginPath(); cx.moveTo(x + 3, base); cx.lineTo(x + 47, base); cx.lineTo(x + 25, tip); cx.closePath(); };
          const g = cx.createLinearGradient(0, base, 0, tip);
          g.addColorStop(0, cols[0]); g.addColorStop(1, cols[1]);
          tri(); cx.fillStyle = g; cx.fill();
          if (T.grain) { cx.save(); cx.clip(); cx.globalAlpha = 0.18; cx.globalCompositeOperation = 'overlay'; blit(t.frame); cx.restore(); }
          if (T.glow) {
            cx.save(); tri();
            const gc = T.glow[a ? 0 : 1];
            cx.shadowColor = gc; cx.shadowBlur = 9; cx.strokeStyle = gc; cx.lineWidth = 1.8; cx.lineJoin = 'round'; cx.stroke();
            cx.restore();
          } else if (T.inlay) {
            tri(); cx.strokeStyle = T.inlay; cx.lineWidth = T.inlayW || 1; cx.stroke();
          }
        }
      }
      // внутренняя тень от рамы
      const sh = 12;
      const sides = [
        [x0, 14, w0, sh, 0, 14, 0, 14 + sh],
        [x0, 506 - sh, w0, sh, 0, 506, 0, 506 - sh],
        [x0, 14, sh, 492, x0, 0, x0 + sh, 0],
        [x0 + w0 - sh, 14, sh, 492, x0 + w0, 0, x0 + w0 - sh, 0],
      ];
      for (const [rx, ry, rw, rh, gx0, gy0, gx1, gy1] of sides) {
        const g = cx.createLinearGradient(gx0, gy0, gx1, gy1);
        g.addColorStop(0, 'rgba(0,0,0,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        cx.fillStyle = g; cx.fillRect(rx, ry, rw, rh);
      }
      // лак / блик
      const gl = cx.createLinearGradient(x0, 14, x0 + w0, 506);
      gl.addColorStop(0, 'rgba(255,255,255,0.08)'); gl.addColorStop(0.45, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(0,0,0,0.12)');
      cx.fillStyle = gl; cx.fillRect(x0, 14, w0, 492);
      cx.restore();
    }

    // Петли на перегородке
    const hg = T.hinge;
    for (const hy of [70, 386]) {
      const g = cx.createLinearGradient(bx + 324, 0, bx + 346, 0);
      g.addColorStop(0, hg[0]); g.addColorStop(0.3, hg[1]); g.addColorStop(0.55, hg[2]); g.addColorStop(1, hg[3]);
      roundRect(cx, bx + 325, hy, 20, 64, 3); cx.fillStyle = g; cx.fill();
      cx.strokeStyle = 'rgba(0,0,0,0.45)'; cx.lineWidth = 1; cx.stroke();
      cx.strokeStyle = 'rgba(0,0,0,0.45)';
      for (const ly of [hy + 21, hy + 43]) { cx.beginPath(); cx.moveTo(bx + 325, ly); cx.lineTo(bx + 345, ly); cx.stroke(); }
      for (const sy of [hy + 10, hy + 32, hy + 54]) {
        cx.beginPath(); cx.arc(bx + 335, sy, 2.4, 0, Math.PI * 2); cx.fillStyle = 'rgba(0,0,0,0.55)'; cx.fill();
        cx.beginPath(); cx.moveTo(bx + 333.3, sy); cx.lineTo(bx + 336.7, sy); cx.strokeStyle = hg[2]; cx.stroke();
      }
    }

    // Лоток для выброшенных шашек
    cx.save();
    cx.shadowColor = 'rgba(0,0,0,0.5)'; cx.shadowBlur = 14; cx.shadowOffsetY = 5;
    roundRect(cx, tx + 2, 2, 52, H - 4, 12); cx.fillStyle = T.base; cx.fill();
    cx.restore();
    cx.save(); roundRect(cx, tx + 2, 2, 52, H - 4, 12); cx.clip(); blit(t.frame);
    roundRect(cx, tx + 8, 10, 40, H - 20, 7);
    const well = cx.createLinearGradient(tx + 8, 0, tx + 48, 0);
    well.addColorStop(0, T.well[0]); well.addColorStop(0.5, T.well[1]); well.addColorStop(1, T.well[0]);
    cx.fillStyle = well; cx.fill();
    if (T.glow) { cx.shadowColor = T.glow[1]; cx.shadowBlur = 8; cx.strokeStyle = T.glow[1]; cx.lineWidth = 1.4; cx.stroke(); }
    cx.restore();
    return cv;
  }

  function drawStatic() {
    const cv = drawBoardCanvas(themeId, 2, 1);
    // PNG с прозрачностью (JPEG дал бы чёрный фон вокруг рамы)
    cv.toBlob((blob) => {
      if (!blob) return;
      const img = $('boardImage');
      const old = img.getAttribute('href');
      img.setAttribute('href', URL.createObjectURL(blob));
      if (old && old.startsWith('blob:')) URL.revokeObjectURL(old);
    }, 'image/png');
    document.body.dataset.theme = themeId;
  }

  // Общие градиенты для шашек и кубиков
  function initDefs() {
    const svg = $('board');
    const defs = document.createElementNS(SVG, 'defs');
    svg.insertBefore(defs, svg.firstChild);
    const mk = (tag, id, stops, attrs = {}) => {
      const g = el(tag, { id, ...attrs }, defs);
      for (const [o, c, op] of stops) el('stop', { offset: o, 'stop-color': c, 'stop-opacity': op ?? 1 }, g);
    };
    const rg = (id, stops, attrs) => mk('radialGradient', id, stops, attrs);
    const lg = (id, stops, attrs) => mk('linearGradient', id, stops, attrs);
    rg('ivory', [[0, '#fffdf7'], [0.55, '#f0e4cb'], [0.9, '#cdb993'], [1, '#a8936c']], { cx: '38%', cy: '32%', r: '70%' });
    rg('ebony', [[0, '#6d5548'], [0.45, '#2e211a'], [0.9, '#120b07'], [1, '#050302']], { cx: '38%', cy: '32%', r: '70%' });
    rg('cshadow', [[0, '#000', 0.55], [0.7, '#000', 0.25], [1, '#000', 0]]);
    rg('gloss', [[0, '#fff', 0.85], [1, '#fff', 0]]);
    lg('dieW', [[0, '#fffefa'], [0.6, '#f1e9d8'], [1, '#d4c7aa']], { x1: 0, y1: 0, x2: 1, y2: 1 });
    lg('dieB', [[0, '#5a463b'], [0.6, '#2b1f19'], [1, '#100a07']], { x1: 0, y1: 0, x2: 1, y2: 1 });
    rg('pipW', [[0, '#3a2416'], [1, '#0d0603']], { cx: '40%', cy: '35%' });
    rg('pipB', [[0, '#ffffff'], [1, '#d8ccb4']], { cx: '40%', cy: '35%' });
    lg('offW', [[0, '#a8936c'], [0.3, '#fffaf0'], [0.7, '#e6d6b6'], [1, '#9c875f']], { x1: 0, y1: 0, x2: 0, y2: 1 });
    lg('offB', [[0, '#050302'], [0.3, '#5a463b'], [0.7, '#2a1d16'], [1, '#050302']], { x1: 0, y1: 0, x2: 0, y2: 1 });
    rg('glowG', [[0, '#9dffb5', 0.55], [0.7, '#6fe08a', 0.25], [1, '#6fe08a', 0]]);
    lg('btnG', [[0, '#f3d48a'], [0.5, '#c9973f'], [1, '#8f6624']], { x1: 0, y1: 0, x2: 0, y2: 1 });
    // Картинки на шашках из наборов фишек (public/skins/*.png)
    for (const k in SKINS) {
      if (!SKINS[k].img) continue;
      const pat = el('pattern', { id: 'face-' + k, width: 1, height: 1, patternContentUnits: 'objectBoundingBox' }, defs);
      el('image', { href: SKINS[k].img, x: 0, y: 0, width: 1, height: 1, preserveAspectRatio: 'xMidYMid slice' }, pat);
    }
  }

  // Ободок зависит от стороны (белые — светлый, чёрные — тёмный), чтобы соперников всегда
  // можно было различить; середина шашки — от выбранного набора
  function drawChecker(parent, cx, cy, color, attrs = {}) {
    const g = el('g', attrs, parent);
    const sk = SKINS[skinOf(color)];
    const side = color === 'w';
    el('circle', { cx: cx + 2.5, cy: cy + 4, r: 23, fill: 'url(#cshadow)' }, g);
    el('circle', { cx, cy, r: 21.5, fill: `url(#${side ? 'ivory' : 'ebony'})`, stroke: side ? '#8f7a55' : '#000', 'stroke-width': 1 }, g);
    if (sk.img) {
      el('circle', { cx, cy, r: 18.5, fill: `url(#face-${skinOf(color)})` }, g);
      el('circle', { cx, cy, r: 18.5, fill: 'none', stroke: side ? 'rgba(90,70,40,0.6)' : 'rgba(0,0,0,0.85)', 'stroke-width': 1.2 }, g);
      el('ellipse', { cx: cx - 7, cy: cy - 9, rx: 8, ry: 4.5, transform: `rotate(-30 ${cx - 7} ${cy - 9})`, fill: 'url(#gloss)', opacity: 0.35 }, g);
      return g;
    }
    // классика: середина из кости или эбена (по набору) с выточенными кольцами
    const w = sk.base === 'w';
    el('circle', { cx, cy, r: 18.5, fill: `url(#${w ? 'ivory' : 'ebony'})`, stroke: side ? 'rgba(90,70,40,0.6)' : 'rgba(0,0,0,0.85)', 'stroke-width': 1.2 }, g);
    el('circle', { cx, cy, r: 14.5, fill: 'none', stroke: w ? 'rgba(110,85,50,0.35)' : 'rgba(0,0,0,0.6)', 'stroke-width': 1.3 }, g);
    el('circle', { cx: cx - 0.4, cy: cy - 0.6, r: 13.4, fill: 'none', stroke: w ? 'rgba(255,255,255,0.6)' : 'rgba(255,220,190,0.14)', 'stroke-width': 0.9 }, g);
    el('circle', { cx, cy, r: 6, fill: 'none', stroke: w ? 'rgba(110,85,50,0.25)' : 'rgba(0,0,0,0.5)', 'stroke-width': 1 }, g);
    el('ellipse', { cx: cx - 7, cy: cy - 9, rx: 8, ry: 4.5, transform: `rotate(-30 ${cx - 7} ${cy - 9})`, fill: 'url(#gloss)', opacity: w ? 0.75 : 0.28 }, g);
    return g;
  }

  // Кружок-превью набора фишек для панели и меню выбора
  function skinPreviewCss(k) {
    const sk = SKINS[k];
    if (sk.img) return `center / cover no-repeat url(${sk.img})`;
    return sk.base === 'w'
      ? 'radial-gradient(circle at 38% 32%, #fffdf7, #f0e4cb 55%, #b9a37c)'
      : 'radial-gradient(circle at 38% 32%, #6d5548, #2e211a 50%, #0a0604)';
  }

  // ---------- Очередь обновлений и анимации ----------
  let chain = Promise.resolve();
  let busy = false;
  let shown = null; // нарисованная позиция { points, off }
  let seenMove = null, seenRoll = null, seenOpen = null;

  function onState(s) {
    chain = chain.then(() => handle(s)).catch((e) => { console.error(e); busy = false; render(); });
  }

  async function handle(s) {
    const newGame = state && state.game.gameId !== s.game.gameId;
    const prevShown = newGame ? null : shown;
    const prevPhase = state && !newGame ? state.game.phase : null;
    state = s;
    selected = null;
    const g = s.game;
    if (newGame) stopWinMusic();
    if (seenMove === null || newGame) {
      // первая загрузка или новая партия: начинаем отсчёт заново
      shownLost = null;
      seenMove = g.moveSeq; seenRoll = g.rollSeq; seenOpen = g.openSeq;
      render();
      return;
    }
    busy = true;
    if (g.openSeq > seenOpen) {
      seenOpen = g.openSeq;
      await animateOpening(g);
    }
    const steps = g.lastMove.filter((m) => m.seq > seenMove);
    seenMove = Math.max(seenMove, g.moveSeq);
    if (steps.length && prevShown) await animateSteps(prevShown, steps, g.rolledBy);
    if (g.rollSeq > seenRoll) {
      seenRoll = g.rollSeq;
      await animateRoll(g);
    }
    busy = false;
    render();
    if (g.phase === 'over' && prevPhase && prevPhase !== 'over') celebrate(g.winner);
    const lostKey = g.rollSeq + ':' + g.lostDice.join(',');
    if (g.phase === 'roll' && g.lostDice.length && lostKey !== shownLost) {
      shownLost = lostKey;
      noMovesBanner(g);
    }
  }
  let shownLost = null;

  // Надпись по центру доски: больше нет доступных ходов
  function noMovesBanner(g) {
    const mine = g.rolledBy === myColor;
    const name = state.seats[g.rolledBy] ? state.seats[g.rolledBy].name : NAMES[g.rolledBy];
    const title = g.passed
      ? (mine ? 'У вас нет доступных ходов' : `${name}: нет доступных ходов`)
      : (mine ? 'Больше нет доступных ходов' : `${name}: больше нет ходов`);
    const sub = `${g.lostDice.length === 1 ? 'Сгорел кубик' : 'Сгорели кубики'}: ${g.lostDice.join(', ')} — ход переходит`;
    const cx = boardX() + 335;
    const grp = el('g', { 'pointer-events': 'none' }, $('layerFx'));
    el('rect', { x: cx - 230, y: 205, width: 460, height: 110, rx: 18, fill: '#1a120c', opacity: 0.92, stroke: '#c9973f', 'stroke-width': 3 }, grp);
    const t1 = el('text', { x: cx, y: 252, 'text-anchor': 'middle', 'font-size': 26, 'font-weight': 700, fill: '#f6ecd8' }, grp);
    t1.textContent = '🚫 ' + title;
    const t2 = el('text', { x: cx, y: 290, 'text-anchor': 'middle', 'font-size': 18, fill: '#e2b866' }, grp);
    t2.textContent = sub;
    grp.style.transition = 'opacity .5s';
    setTimeout(() => { grp.style.opacity = '0'; }, 3200);
    setTimeout(() => grp.remove(), 3800);
  }

  // ---------- Победа: звук набора и развевающийся флаг ----------
  // Флаги-картинки загружаем заранее, чтобы в момент победы они уже были готовы
  const flagImages = {};
  for (const k in SKINS) {
    const f = SKINS[k].flag;
    if (f && f.startsWith('/')) { const im = new Image(); im.src = f; flagImages[f] = im; }
  }
  function drawFlag(kind, w) {
    const img = flagImages[kind];
    const h = img ? Math.round(w * (img.naturalHeight || 2) / (img.naturalWidth || 3))
      : kind === 'us' ? Math.round(w * 10 / 19) : Math.round(w * 2 / 3);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const c = cv.getContext('2d');
    if (img) {
      c.fillStyle = '#1268aa'; c.fillRect(0, 0, w, h);
      if (img.complete && img.naturalWidth) c.drawImage(img, 0, 0, w, h);
    } else if (kind === 'ru') {
      ['#ffffff', '#0039a6', '#d52b1e'].forEach((col, i) => { c.fillStyle = col; c.fillRect(0, (i * h) / 3, w, h / 3 + 1); });
    } else {
      const sh = h / 13;
      for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? '#ffffff' : '#b22234'; c.fillRect(0, i * sh, w, sh + 1); }
      const cw = w * 0.4, ch = sh * 7;
      c.fillStyle = '#3c3b6e'; c.fillRect(0, 0, cw, ch);
      const star = (x, y, r) => {
        c.beginPath();
        for (let k = 0; k < 10; k++) {
          const rr = k % 2 ? r * 0.4 : r, a = -Math.PI / 2 + (k * Math.PI) / 5;
          c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        c.closePath(); c.fill();
      };
      c.fillStyle = '#ffffff';
      for (let row = 0; row < 9; row++) {
        const n = row % 2 ? 5 : 6;
        for (let k = 0; k < n; k++) {
          const x = (cw / 12) * (row % 2 ? 2 + k * 2 : 1 + k * 2);
          const y = (ch / 10) * (row + 1);
          star(x, y, ch * 0.035);
        }
      }
    }
    return cv;
  }

  // Длинная музыка победы: обычный <audio> (не грузится целиком в память), гасится в новой партии
  const winAudio = new Audio();
  winAudio.preload = 'none';
  let winAudioUnlocked = false;
  function unlockWinAudio() {
    // iOS разрешает запуск звука только после касания — «разогреваем» элемент
    if (winAudioUnlocked) return;
    winAudioUnlocked = true;
    winAudio.muted = true;
    winAudio.src = '/silence.mp3';
    winAudio.play().then(() => { winAudio.pause(); winAudio.muted = false; }).catch(() => { winAudio.muted = false; });
  }
  window.addEventListener('pointerdown', unlockWinAudio, { once: true });
  function stopWinMusic() { try { winAudio.pause(); winAudio.currentTime = 0; } catch {} }

  function celebrate(winner) {
    const sk = SKINS[skinOf(winner)];
    if (sk.win && sk.winStream) {
      if (!muted) { winAudio.src = sk.win; winAudio.volume = 0.9; winAudio.play().catch(() => {}); }
    } else if (sk.win) { loadSkinSound(sk.win); playUrl(sk.win) || setTimeout(() => playUrl(sk.win), 400); }
    if (!sk.flag) return;
    const fimg = flagImages[sk.flag];
    if (fimg && !(fimg.complete && fimg.naturalWidth)) return; // картинки флага нет — без анимации
    const ov = document.createElement('div');
    ov.className = 'win-overlay';
    const cv = document.createElement('canvas');
    const label = document.createElement('div');
    label.className = 'win-label';
    label.textContent = `🏆 Победа: ${who(winner)}`;
    ov.append(cv, label);
    document.body.append(ov);
    const close = () => { ov.classList.add('hide'); setTimeout(() => ov.remove(), 600); };
    ov.onclick = close;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const fw = Math.min(window.innerWidth * 0.8, 900);
    const flag = drawFlag(sk.flag, Math.round(fw * dpr));
    const fh = flag.height / dpr;
    const amp = fw * 0.035;
    cv.width = Math.round((fw + 40) * dpr); cv.height = Math.round((fh + amp * 2 + 40) * dpr);
    cv.style.width = fw + 40 + 'px'; cv.style.height = fh + amp * 2 + 40 + 'px';
    const ctx = cv.getContext('2d');
    const slice = Math.max(2, Math.round(3 * dpr));
    const t0 = performance.now();
    function frame(now) {
      if (!ov.isConnected) return;
      const t = (now - t0) / 1000;
      ctx.clearRect(0, 0, cv.width, cv.height);
      // древко
      ctx.fillStyle = '#6b4a2a';
      ctx.fillRect(2 * dpr, 4 * dpr, 10 * dpr, cv.height - 8 * dpr);
      for (let x = 0; x < flag.width; x += slice) {
        const k = x / flag.width; // у древка колышется меньше
        const phase = k * 9 - t * 6;
        const dy = Math.sin(phase) * amp * dpr * (0.25 + k);
        const shade = Math.cos(phase) * 0.22 * (0.3 + k);
        const dx = 14 * dpr + x;
        ctx.drawImage(flag, x, 0, slice, flag.height, dx, (amp + 20) * dpr + dy, slice + 1, flag.height);
        ctx.fillStyle = shade > 0 ? `rgba(255,255,255,${shade * 0.6})` : `rgba(0,0,0,${-shade})`;
        ctx.fillRect(dx, (amp + 20) * dpr + dy, slice + 1, flag.height);
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    setTimeout(close, 6000);
  }

  // ---------- Розыгрыш первого хода ----------
  const who = (c) => (state && state.seats[c] ? state.seats[c].name : NAMES[c]);
  const openX = (c) => (c === view() ? diceCenter() : boardX() + (flipped ? 485 : 185));

  function banner(title, sub, ms = 3200) {
    const cx = boardX() + 335;
    const grp = el('g', { 'pointer-events': 'none' }, $('layerFx'));
    el('rect', { x: cx - 230, y: 120, width: 460, height: 92, rx: 18, fill: '#1a120c', opacity: 0.92, stroke: '#c9973f', 'stroke-width': 3 }, grp);
    const t1 = el('text', { x: cx, y: 160, 'text-anchor': 'middle', 'font-size': 26, 'font-weight': 700, fill: '#f6ecd8' }, grp);
    t1.textContent = title;
    const t2 = el('text', { x: cx, y: 194, 'text-anchor': 'middle', 'font-size': 18, fill: '#e2b866' }, grp);
    t2.textContent = sub;
    grp.style.transition = 'opacity .5s';
    setTimeout(() => { grp.style.opacity = '0'; }, ms);
    setTimeout(() => grp.remove(), ms + 600);
  }

  function openingLabel(parent, c, y = 312) {
    const label = who(c) + (c === myColor ? ' (вы)' : '');
    const w = Math.max(70, label.length * 9.5 + 24);
    el('rect', { x: openX(c) - w / 2, y: y - 19, width: w, height: 28, rx: 14, fill: '#1a120c', opacity: 0.82, stroke: '#c9973f', 'stroke-opacity': 0.5 }, parent);
    const t = el('text', { x: openX(c), y, 'text-anchor': 'middle', 'font-size': 15, 'font-weight': 700, fill: '#f6ecd8' }, parent);
    t.textContent = label;
  }

  async function animateOpening(g) {
    const L = g.openLast;
    if (!L) return;
    const other = L.color === 'w' ? 'b' : 'w';
    // значение кубика соперника: ещё в розыгрыше, в ничьей или в итоге
    const duelDone = g.duelResult && g.duelResult.seq === g.openSeq;
    const otherVal = duelDone ? g.duelResult[other]
      : (g.phase === 'opening' || g.duel)
        ? (g.openingTie ? g.openingTie[other] : g.opening[other])
        : (g.startRoll ? g.startRoll[other] : null);
    render({ points: g.points, off: g.off, noDice: true });
    const layer = $('layerFly');
    rollSound(L.color);
    const t0 = performance.now(), dur = 750;
    let face = 1, last = 0;
    const spin = (Math.random() < 0.5 ? -1 : 1) * (540 + Math.random() * 360);
    const drawFrame = (t) => {
      layer.textContent = '';
      for (const c of ['w', 'b']) openingLabel(layer, c);
      if (otherVal) drawDie(layer, otherVal, openX(other), 260, 44, other, 0, false);
      const e = 1 - Math.pow(1 - t, 3);
      const bounce = Math.abs(Math.sin(t * Math.PI * 3)) * 26 * (1 - t);
      drawDie(layer, t >= 0.85 ? L.value : face, openX(L.color), 260 - bounce, 44, L.color, spin * (1 - e), false, bounce);
    };
    await new Promise((resolve) => {
      function frame(now) {
        const t = Math.min(1, (now - t0) / dur);
        if (now - last > 70) { face = 1 + Math.floor(Math.random() * 6); last = now; }
        drawFrame(t);
        if (t < 1) requestAnimationFrame(frame); else resolve();
      }
      requestAnimationFrame(frame);
    });
    // итог розыгрыша: подержать кубики на экране и показать надпись
    if (duelDone) {
      const r = g.duelResult;
      banner(r.winner === myColor ? `«${SKINS[r.skin].name}» — ваши!` : `«${SKINS[r.skin].name}» достаются: ${who(r.winner)}`, `${who('w')}: ${r.w}  ·  ${who('b')}: ${r.b}`, 2400);
      await sleep(1800);
    } else if ((g.phase === 'opening' || g.duel) && g.openingTie && g.opening.w === null && g.opening.b === null) {
      banner(`Ничья: ${g.openingTie.w} и ${g.openingTie.b}`, 'Бросайте кубики ещё раз', 1600);
      await sleep(1700);
    } else if (g.phase !== 'opening' && g.startRoll) {
      const first = g.turn;
      banner(first === myColor ? 'Вы ходите первым!' : `Первым ходит ${who(first)}`, `${who('w')}: ${g.startRoll.w}  ·  ${who('b')}: ${g.startRoll.b}`, 2400);
      await sleep(1800);
    }
    layer.textContent = '';
  }

  async function animateSteps(from, steps, color) {
    const pts = from.points.map((p) => ({ ...p }));
    const off = { ...from.off };
    for (const st of steps) {
      const src = pts[st.from];
      if (!src || src.color !== color || src.count === 0) break;
      const a = checkerXY(st.from, src.count - 1, src.count);
      src.count--; if (!src.count) src.color = null;
      const b = st.to === 'off' ? trayXY(color, off[color]) : checkerXY(st.to, pts[st.to].count, pts[st.to].count + 1);
      render({ points: pts, off });
      await fly(color, a, b);
      if (st.to === 'off') off[color]++;
      else { pts[st.to].color = color; pts[st.to].count++; }
      render({ points: pts, off });
      moveSound(color);
      landFx(b.x, b.y);
      await sleep(120);
    }
  }

  function fly(color, a, b) {
    return new Promise((resolve) => {
      const g = el('g', {}, $('layerFly'));
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const dur = Math.min(480, 200 + dist * 0.55);
      const lift = Math.min(60, dist * 0.15);
      const t0 = performance.now();
      function frame(now) {
        const t = Math.min(1, (now - t0) / dur);
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const x = a.x + (b.x - a.x) * e;
        const y = a.y + (b.y - a.y) * e - Math.sin(Math.PI * e) * lift;
        g.textContent = '';
        // при подъёме тень отходит, а шашка чуть «приближается»
        const h = Math.sin(Math.PI * e);
        el('circle', { cx: x + 3 + h * 10, cy: y + 5 + h * 14, r: 22 + h * 3, fill: 'url(#cshadow)', opacity: 1 - h * 0.4 }, g);
        const s = 1 + h * 0.08;
        drawChecker(g, x, y, color, { transform: `translate(${x} ${y}) scale(${s}) translate(${-x} ${-y})` });
        if (t < 1) requestAnimationFrame(frame);
        else { g.remove(); resolve(); }
      }
      requestAnimationFrame(frame);
    });
  }

  // ---------- Эффекты при приземлении шашки (у каждого свой) ----------
  // Общий цикл анимации: fn(t, e) на каждый кадр, t — 0..1, e — плавное замедление
  function anim(g, dur, fn) {
    const t0 = performance.now();
    function frame(now) {
      const t = Math.min(1, (now - t0) / dur);
      fn(t, 1 - Math.pow(1 - t, 3));
      if (t < 1) requestAnimationFrame(frame);
      else g.remove();
    }
    requestAnimationFrame(frame);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  const STAR = (r) => {
    let d = '';
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 ? r * 0.42 : r, a = -Math.PI / 2 + (i * Math.PI) / 5;
      d += (i ? 'L' : 'M') + (Math.cos(a) * rr).toFixed(2) + ' ' + (Math.sin(a) * rr).toFixed(2);
    }
    return d + 'Z';
  };
  const HEART = 'M0 3.5C-1-1-7-1.5-7 3c0 3 4 5.5 7 8.5 3-3 7-5.5 7-8.5 0-4.5-6-4-7 .5Z';

  const FX = {
    boom: { name: 'Взрыв', run(L, x, y) {
      const g = el('g', { 'pointer-events': 'none' }, L);
      const ring = el('circle', { cx: x, cy: y, r: 22, fill: 'none', stroke: '#ff9f1c', 'stroke-width': 5 }, g);
      const flash = el('circle', { cx: x, cy: y, r: 26, fill: '#ffd35a', opacity: 0.7 }, g);
      const colors = ['#ffb703', '#fb8500', '#e63946', '#ffd35a', '#8d6e63'];
      const sparks = [];
      for (let i = 0; i < 12; i++) {
        const ang = (Math.PI * 2 * i) / 12 + Math.random() * 0.4;
        sparks.push({ sp: el('circle', { r: 3 + Math.random() * 3, fill: colors[i % colors.length] }, g), ang, dist: 34 + Math.random() * 26 });
      }
      const puffs = [];
      for (let i = 0; i < 5; i++) puffs.push({ p: el('circle', { fill: '#a89a6a', opacity: 0.55 }, g), ang: Math.PI * 2 * Math.random(), d: 18 + Math.random() * 12 });
      anim(g, 520, (t, e) => {
        ring.setAttribute('r', 22 + e * 28); ring.setAttribute('opacity', 1 - t); ring.setAttribute('stroke-width', 5 * (1 - t) + 0.5);
        flash.setAttribute('r', 26 + e * 10); flash.setAttribute('opacity', 0.7 * (1 - Math.min(1, t * 2.5)));
        for (const s of sparks) {
          const d = 22 + e * s.dist;
          s.sp.setAttribute('cx', x + Math.cos(s.ang) * d); s.sp.setAttribute('cy', y + Math.sin(s.ang) * d); s.sp.setAttribute('opacity', 1 - t);
        }
        for (const p of puffs) {
          const d = 16 + e * p.d;
          p.p.setAttribute('cx', x + Math.cos(p.ang) * d); p.p.setAttribute('cy', y + Math.sin(p.ang) * d);
          p.p.setAttribute('r', 6 + e * 9); p.p.setAttribute('opacity', 0.55 * (1 - t));
        }
      });
    } },

    dust: { name: 'Пыль', run(L, x, y) {
      const g = el('g', { 'pointer-events': 'none' }, L);
      const puffs = [];
      for (let i = 0; i < 9; i++) {
        const ang = (Math.PI * 2 * i) / 9 + rnd(-0.3, 0.3);
        puffs.push({ p: el('circle', { fill: i % 2 ? '#cbb994' : '#a8977a' }, g), ang, d: rnd(20, 34), r: rnd(5, 9) });
      }
      const grit = [];
      for (let i = 0; i < 10; i++) grit.push({ p: el('circle', { r: rnd(1, 2.2), fill: '#7d6b50' }, g), ang: rnd(0, 6.28), d: rnd(26, 46) });
      anim(g, 700, (t, e) => {
        for (const p of puffs) {
          const d = 14 + e * p.d;
          p.p.setAttribute('cx', x + Math.cos(p.ang) * d); p.p.setAttribute('cy', y + Math.sin(p.ang) * d * 0.75 - e * 6);
          p.p.setAttribute('r', p.r + e * 10); p.p.setAttribute('opacity', 0.5 * (1 - t));
        }
        for (const s of grit) {
          const d = 18 + e * s.d;
          s.p.setAttribute('cx', x + Math.cos(s.ang) * d); s.p.setAttribute('cy', y + Math.sin(s.ang) * d + t * t * 10);
          s.p.setAttribute('opacity', 1 - t);
        }
      });
    } },

    stars: { name: 'Звёзды', run(L, x, y) {
      const g = el('g', { 'pointer-events': 'none' }, L);
      const glow = el('circle', { cx: x, cy: y, r: 24, fill: '#fff6c8', opacity: 0.6 }, g);
      const st = [];
      const cols = ['#ffd700', '#fff3a0', '#ffe066', '#ffffff', '#ffc94d'];
      for (let i = 0; i < 8; i++) {
        const ang = (Math.PI * 2 * i) / 8 + rnd(-0.2, 0.2);
        st.push({ p: el('path', { d: STAR(rnd(5, 8)), fill: cols[i % 5], stroke: '#b8860b', 'stroke-width': 0.6 }, g), ang, d: rnd(30, 50), spin: rnd(-400, 400) });
      }
      anim(g, 750, (t, e) => {
        glow.setAttribute('r', 24 + e * 14); glow.setAttribute('opacity', 0.6 * (1 - Math.min(1, t * 2)));
        for (const s of st) {
          const d = 16 + e * s.d;
          const tw = 0.75 + 0.25 * Math.sin(t * 30 + s.ang * 5);
          s.p.setAttribute('transform', `translate(${x + Math.cos(s.ang) * d} ${y + Math.sin(s.ang) * d}) rotate(${s.spin * t}) scale(${(1 - t * 0.5) * tw})`);
          s.p.setAttribute('opacity', t < 0.6 ? 1 : (1 - t) / 0.4);
        }
      });
    } },

    ripple: { name: 'Круги на воде', run(L, x, y) {
      const g = el('g', { 'pointer-events': 'none' }, L);
      const rings = [0, 1, 2].map((i) => ({ c: el('ellipse', { cx: x, cy: y, fill: 'none', stroke: i === 1 ? '#bfe9ff' : '#5ec8ff', 'stroke-width': 3 }, g), delay: i * 0.18 }));
      const drops = [];
      for (let i = 0; i < 6; i++) drops.push({ p: el('circle', { r: rnd(1.5, 2.6), fill: '#9fdcff' }, g), ang: rnd(Math.PI * 1.1, Math.PI * 1.9), v: rnd(28, 44) });
      anim(g, 900, (t) => {
        for (const r of rings) {
          const k = Math.max(0, Math.min(1, (t - r.delay) / (1 - 0.36)));
          const e = 1 - Math.pow(1 - k, 2);
          r.c.setAttribute('rx', 20 + e * 40); r.c.setAttribute('ry', (20 + e * 40) * 0.8);
          r.c.setAttribute('opacity', k > 0 ? 0.9 * (1 - k) : 0); r.c.setAttribute('stroke-width', 3.2 * (1 - k) + 0.4);
        }
        for (const d of drops) {
          const tt = Math.min(1, t * 1.6);
          d.p.setAttribute('cx', x + Math.cos(d.ang) * d.v * tt);
          d.p.setAttribute('cy', y + Math.sin(d.ang) * d.v * tt + 60 * tt * tt);
          d.p.setAttribute('opacity', tt < 1 ? 1 - tt * 0.6 : 0);
        }
      });
    } },

    confetti: { name: 'Конфетти', run(L, x, y) {
      const g = el('g', { 'pointer-events': 'none' }, L);
      const cols = ['#e63946', '#f4a261', '#2a9d8f', '#4361ee', '#ffd60a', '#ff5ccd', '#80ed99'];
      const ps = [];
      for (let i = 0; i < 18; i++) {
        ps.push({
          p: el('rect', { x: -3, y: -1.6, width: rnd(5, 7), height: rnd(2.6, 3.6), fill: cols[i % cols.length] }, g),
          vx: rnd(-70, 70), vy: rnd(-120, -60), rot: rnd(0, 360), vr: rnd(-720, 720), flip: rnd(8, 16),
        });
      }
      anim(g, 1000, (t) => {
        for (const p of ps) {
          const px = x + p.vx * t, py = y + p.vy * t + 170 * t * t;
          p.p.setAttribute('transform', `translate(${px} ${py}) rotate(${p.rot + p.vr * t}) scale(1 ${Math.cos(t * p.flip).toFixed(2)})`);
          p.p.setAttribute('opacity', t < 0.7 ? 1 : (1 - t) / 0.3);
        }
      });
    } },

    lightning: { name: 'Молния', run(L, x, y) {
      const g = el('g', { 'pointer-events': 'none' }, L);
      const bolt = (x0, y0, x1, y1, n) => {
        let d = `M${x0} ${y0}`;
        for (let i = 1; i < n; i++) {
          const k = i / n;
          d += `L${(x0 + (x1 - x0) * k + rnd(-9, 9)).toFixed(1)} ${(y0 + (y1 - y0) * k + rnd(-3, 3)).toFixed(1)}`;
        }
        return d + `L${x1} ${y1}`;
      };
      const flash = el('circle', { cx: x, cy: y, r: 30, fill: '#cfe8ff', opacity: 0.8 }, g);
      const bolts = [];
      const sx = x + rnd(-20, 20);
      const main = bolt(sx, y - 110, x, y - 4, 9);
      bolts.push(el('path', { d: main, fill: 'none', stroke: '#8ec5ff', 'stroke-width': 9, opacity: 0.6, 'stroke-linejoin': 'round' }, g));
      bolts.push(el('path', { d: main, fill: 'none', stroke: '#ffffff', 'stroke-width': 3.2, 'stroke-linejoin': 'round' }, g));
      for (let i = 0; i < 4; i++) {
        const a = rnd(0, Math.PI * 2);
        bolts.push(el('path', { d: bolt(x, y, x + Math.cos(a) * rnd(26, 40), y + Math.sin(a) * rnd(26, 40), 4), fill: 'none', stroke: '#bfe0ff', 'stroke-width': 1.6 }, g));
      }
      anim(g, 560, (t) => {
        const on = t < 0.12 || (t > 0.2 && t < 0.34) || (t > 0.42 && t < 0.5);
        const fade = 1 - t;
        for (const b of bolts) b.setAttribute('opacity', on ? fade : fade * 0.15);
        flash.setAttribute('opacity', on ? 0.7 * fade : 0.1 * fade);
        flash.setAttribute('r', 26 + t * 18);
      });
    } },

    hearts: { name: 'Сердечки', run(L, x, y) {
      const g = el('g', { 'pointer-events': 'none' }, L);
      const cols = ['#ff4d6d', '#ff8fa3', '#c9184a', '#ffb3c1'];
      const hs = [];
      for (let i = 0; i < 7; i++) hs.push({ p: el('path', { d: HEART, fill: cols[i % 4], stroke: '#fff', 'stroke-width': 0.6 }, g), dx: rnd(-34, 34), up: rnd(40, 70), s: rnd(0.8, 1.4), ph: rnd(0, 6) });
      anim(g, 1000, (t, e) => {
        for (const h of hs) {
          const px = x + h.dx * e + Math.sin(t * 9 + h.ph) * 4, py = y - 6 - h.up * e;
          const pop = t < 0.15 ? t / 0.15 : 1;
          h.p.setAttribute('transform', `translate(${px} ${py}) scale(${h.s * pop})`);
          h.p.setAttribute('opacity', t < 0.6 ? 1 : (1 - t) / 0.4);
        }
      });
    } },

    petals: { name: 'Лепестки', run(L, x, y) {
      const g = el('g', { 'pointer-events': 'none' }, L);
      const ps = [];
      for (let i = 0; i < 10; i++) {
        const ang = (Math.PI * 2 * i) / 10 + rnd(-0.3, 0.3);
        ps.push({ p: el('ellipse', { rx: rnd(3.5, 5), ry: rnd(2, 2.8), fill: i % 2 ? '#ffc8dd' : '#ffafcc', stroke: '#f78fb3', 'stroke-width': 0.5 }, g), ang, d: rnd(26, 48), rot: rnd(0, 360), vr: rnd(-300, 300), sw: rnd(4, 8) });
      }
      anim(g, 1100, (t, e) => {
        for (const p of ps) {
          const px = x + Math.cos(p.ang) * (12 + e * p.d) + Math.sin(t * 8 + p.ang) * p.sw;
          const py = y + Math.sin(p.ang) * (12 + e * p.d) * 0.7 + t * t * 30;
          p.p.setAttribute('transform', `translate(${px} ${py}) rotate(${p.rot + p.vr * t})`);
          p.p.setAttribute('opacity', t < 0.6 ? 1 : (1 - t) / 0.4);
        }
      });
    } },

    none: { name: 'Без эффекта', run() {} },
  };
  let fxId = FX[localStorage.getItem('nardy-fx')] ? localStorage.getItem('nardy-fx') : 'boom';
  const landFx = (x, y) => FX[fxId].run($('layerFx'), x, y);

  // ---------- Окно «Оформление» с превью ----------
  const thumbCache = {};
  let fxTimer = null;
  function themeThumb(th, img) {
    const key = th + (flipped ? '-r' : '');
    if (thumbCache[key]) { img.src = thumbCache[key]; return; }
    setTimeout(() => { // по одной, чтобы окно открылось сразу
      thumbCache[key] = drawBoardCanvas(th, 0.42, 0.3).toDataURL('image/png');
      img.src = thumbCache[key];
    }, 0);
  }
  function fxPreview(id) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 160 120');
    svg.setAttribute('class', 'fxprev');
    el('ellipse', { cx: 81, cy: 69, rx: 21, ry: 20, fill: 'rgba(0,0,0,0.35)' }, svg);
    el('circle', { cx: 80, cy: 66, r: 21, fill: '#f1e7d2', stroke: '#b59a68', 'stroke-width': 2 }, svg);
    el('circle', { cx: 80, cy: 66, r: 13, fill: 'none', stroke: '#d6c6a2', 'stroke-width': 1.5 }, svg);
    el('g', { class: 'fxl' }, svg);
    return svg;
  }
  function buildStyleModal() {
    const tl = $('themeList'); tl.textContent = '';
    for (const th in THEMES) {
      const b = document.createElement('button');
      b.className = 'pick' + (th === themeId ? ' sel' : '');
      const img = document.createElement('img'); img.alt = THEMES[th].name;
      const sp = document.createElement('span'); sp.textContent = THEMES[th].name;
      b.append(img, sp); tl.append(b);
      themeThumb(th, img);
      b.onclick = () => {
        themeId = th; localStorage.setItem('nardy-theme', th);
        tl.querySelectorAll('.pick').forEach((x) => x.classList.toggle('sel', x === b));
        drawStatic();
      };
    }
    const fl = $('fxList'); fl.textContent = '';
    for (const id in FX) {
      const b = document.createElement('button');
      b.className = 'pick' + (id === fxId ? ' sel' : '');
      b.dataset.fx = id;
      const sp = document.createElement('span'); sp.textContent = FX[id].name;
      b.append(fxPreview(id), sp); fl.append(b);
      b.onclick = () => {
        fxId = id; localStorage.setItem('nardy-fx', id);
        fl.querySelectorAll('.pick').forEach((x) => x.classList.toggle('sel', x === b));
        FX[id].run(b.querySelector('.fxl'), 80, 66);
      };
    }
    const loop = () => fl.querySelectorAll('.pick').forEach((b) => FX[b.dataset.fx].run(b.querySelector('.fxl'), 80, 66));
    clearInterval(fxTimer);
    loop(); fxTimer = setInterval(loop, 1400);
  }
  $('styleBtn').onclick = () => { buildStyleModal(); $('styleModal').classList.remove('hidden'); };
  const closeStyle = () => { $('styleModal').classList.add('hidden'); clearInterval(fxTimer); fxTimer = null; };
  $('styleClose').onclick = closeStyle;
  $('styleModal').addEventListener('click', (e) => { if (e.target === $('styleModal')) closeStyle(); });

  // Кубики крутятся и подпрыгивают, потом показывают выпавшее
  async function animateRoll(g) {
    render({ points: g.points, off: g.off, noDice: true });
    const color = g.rolledBy;
    rollSound(color);
    const layer = $('layerFly');
    const n = g.dice[0] === g.dice[1] ? 4 : 2;
    const t0 = performance.now(), dur = 750;
    let lastSwap = 0;
    let faces = Array.from({ length: n }, () => 1 + Math.floor(Math.random() * 6));
    const spins = Array.from({ length: n }, () => (Math.random() < 0.5 ? -1 : 1) * (540 + Math.random() * 360));
    await new Promise((resolve) => {
      function frame(now) {
        const t = Math.min(1, (now - t0) / dur);
        if (now - lastSwap > 70 && t < 0.85) { faces = faces.map(() => 1 + Math.floor(Math.random() * 6)); lastSwap = now; }
        if (t >= 0.85) faces = n === 4 ? [g.dice[0], g.dice[0], g.dice[0], g.dice[0]] : [...g.dice];
        layer.textContent = '';
        const e = 1 - Math.pow(1 - t, 3);
        faces.forEach((v, i) => {
          const size = n === 4 ? 34 : 42;
          const cx = diceCenter() - (n * (size + 12)) / 2 + i * (size + 12) + size / 2;
          const bounce = Math.abs(Math.sin(t * Math.PI * 3)) * 26 * (1 - t);
          drawDie(layer, v, cx, 260 - bounce, size, color, spins[i] * (1 - e) + (i % 2 ? 6 : -5) * e, false, bounce);
        });
        if (t < 1) requestAnimationFrame(frame);
        else { layer.textContent = ''; resolve(); }
      }
      requestAnimationFrame(frame);
    });
    const dbl = doubleSoundUrl(color);
    if (dbl) playUrl(dbl);
  }

  const PIPS = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]] };
  function drawDie(parent, v, cx, cy, size, color, angle, used, lift = 0) {
    const w = color !== 'b';
    // тень на доске
    el('rect', { x: cx - size / 2 + 3 + lift * 0.3, y: cy - size / 2 + 5 + lift * 0.9, width: size, height: size, rx: size * 0.2, fill: '#000', opacity: used ? 0.12 : 0.35, transform: `rotate(${angle} ${cx} ${cy + lift})` }, parent);
    const grp = el('g', { transform: `rotate(${angle} ${cx} ${cy})`, opacity: used ? 0.38 : 1 }, parent);
    const x = cx - size / 2, y = cy - size / 2;
    el('rect', { x, y, width: size, height: size, rx: size * 0.2, fill: `url(#${w ? 'dieW' : 'dieB'})`, stroke: w ? '#a99a7a' : '#000', 'stroke-width': 1 }, grp);
    // фаска
    el('rect', { x: x + 2.5, y: y + 2.5, width: size - 5, height: size - 5, rx: size * 0.16, fill: 'none', stroke: w ? 'rgba(255,255,255,0.8)' : 'rgba(255,230,200,0.15)', 'stroke-width': 1.2 }, grp);
    for (const [a, b] of PIPS[v]) {
      const px = x + size * (0.25 + a * 0.25), py = y + size * (0.25 + b * 0.25), r = size * 0.085;
      el('circle', { cx: px, cy: py + 0.6, r, fill: w ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.5)' }, grp);
      el('circle', { cx: px, cy: py, r, fill: `url(#${w ? 'pipW' : 'pipB'})` }, grp);
    }
  }

  // ---------- Отрисовка ----------
  function render(override) {
    const g = state.game;
    const points = override ? override.points : g.points;
    const offs = override ? override.off : g.off;
    if (!override) shown = { points: g.points.map((p) => ({ ...p })), off: { ...g.off } };
    const interactive = !override && myTurn() && g.phase === 'move';
    const targetsAll = interactive ? g.targets : [];
    const sources = new Set(targetsAll.map((m) => m.from));
    // Без выбранной шашки — отмечены все клетки, куда вообще можно пойти; с выбранной — только её
    const allTargets = new Set(targetsAll.map((m) => m.to));
    const tmap = new Map(selected !== null ? targetsAll.filter((m) => m.from === selected).map((m) => [m.to, m]) : []);
    const last = new Set(g.lastMove.flatMap((m) => [m.from, m.to]));

    const svg = $('layerBoard');
    svg.textContent = '';
    const tx = trayX();

    for (let idx = 0; idx < 24; idx++) {
      const { top, c } = slot(idx);
      const x = colX(c);
      const grp = el('g', { class: 'pt', 'data-idx': idx }, svg);
      el('rect', { x, y: top ? 14 : 260, width: 50, height: 246, fill: 'transparent' }, grp);
      const tip = top ? 228 : 292;
      const base = top ? 14 : 506;
      const tri = `${x + 3},${base} ${x + 47},${base} ${x + 25},${tip}`;
      const tgt = tmap.get(idx);
      if (tgt) {
        el('polygon', { points: tri, fill: '#7dffa0', opacity: 0.42 }, grp);
      } else if (last.has(idx) && !interactive) {
        el('polygon', { points: tri, fill: '#ffe08a', opacity: 0.16 }, grp);
      }
      if (!tgt && selected === null && allTargets.has(idx)) {
        el('polygon', { points: tri, fill: '#7dffa0', opacity: 0.16 }, grp);
        el('circle', { cx: x + 25, cy: top ? tip + 14 : tip - 14, r: 7, fill: '#7dffa0', stroke: '#14301c', 'stroke-width': 2, 'pointer-events': 'none' }, grp);
      }
      const p = points[idx];
      // если сюда можно пойти — стопка сжимается, освобождая место для «призрака» новой шашки
      const n = tgt ? p.count + 1 : p.count;
      for (let k = 0; k < p.count; k++) {
        const { x: cx, y: cy } = checkerXY(idx, k, n);
        const isTop = k === p.count - 1;
        const ch = drawChecker(grp, cx, cy, p.color, { 'data-chk': '1' });
        if (isTop && (selected === idx || sources.has(idx))) {
          const ring = el('circle', { cx, cy, r: 23, fill: 'none', stroke: selected === idx ? '#ffd35a' : '#7dffa0', 'stroke-width': 3.5 }, ch);
          if (selected === null) ring.classList.add('src');
        }
        if (isTop && p.count > 5) {
          el('circle', { cx: cx + 13, cy: cy - 13, r: 10, fill: '#1a120c', stroke: '#c9973f', 'stroke-width': 1.5, 'pointer-events': 'none' }, ch);
          const t = el('text', { x: cx + 13, y: cy - 8.5, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, 'pointer-events': 'none', fill: '#f6ecd8' }, ch);
          t.textContent = p.count;
        }
      }
      // «Призрак» — куда встанет шашка. Его всегда видно и можно нажать, даже на занятом пункте.
      if (tgt) {
        const { x: gx, y: gy } = checkerXY(idx, p.count, n);
        const gh = el('g', { 'data-target': '1', class: 'src' }, grp);
        el('circle', { cx: gx, cy: gy, r: 26, fill: 'url(#glowG)' }, gh);
        el('circle', { cx: gx, cy: gy, r: 20, fill: '#7dffa0', 'fill-opacity': 0.3, stroke: '#7dffa0', 'stroke-width': 3, 'stroke-dasharray': '6 4' }, gh);
        if (tgt.dice.length > 1) {
          const t = el('text', { x: gx, y: gy + 5, 'text-anchor': 'middle', 'font-size': 13, 'font-weight': 800, fill: '#0f2a17', 'pointer-events': 'none' }, gh);
          t.textContent = tgt.dice.join('+');
        }
      }
    }

    const me = view(), opp = me === 'w' ? 'b' : 'w';
    for (const color of [opp, me]) {
      for (let k = 0; k < offs[color]; k++) {
        const { y } = trayXY(color, k);
        el('rect', { x: tx + 9, y: y - 6, width: 38, height: 12, rx: 4, fill: `url(#${color === 'w' ? 'offW' : 'offB'})`, stroke: '#000', 'stroke-opacity': 0.5, 'stroke-width': 0.8 }, svg);
      }
    }
    const offT = tmap.get('off');
    if (offT || (selected === null && allTargets.has('off'))) {
      const meTop = flipped;
      const hit = el('g', { class: 'pt', 'data-idx': 'off' }, svg);
      if (offT) hit.setAttribute('data-target', '1');
      el('rect', { x: tx + 4, y: meTop ? 6 : 262, width: 48, height: 252, rx: 10, fill: '#7dffa0', opacity: offT ? 0.45 : 0.18, class: offT ? 'src' : '' }, hit);
      if (offT && offT.dice.length > 1) {
        const t = el('text', { x: tx + 28, y: meTop ? 136 : 392, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, fill: '#0f2a17', 'pointer-events': 'none' }, hit);
        t.textContent = offT.dice.join('+');
      }
    }

    const showRollBtn = !override && myTurn() && g.phase === 'roll';
    if (!override && (g.phase === 'opening' || (g.phase === 'skins' && g.duel))) drawOpening(svg, g);
    else if (showRollBtn) drawRollButton(svg);
    else if (!(override && override.noDice)) drawDice(svg, g);
    if (!override) renderPanel(g);
  }

  function drawOpening(svg, g) {
    if (g.duel) {
      const cx = boardX() + 335;
      el('rect', { x: cx - 250, y: 130, width: 500, height: 62, rx: 16, fill: '#1a120c', opacity: 0.88, stroke: '#c9973f', 'stroke-width': 2 }, svg);
      const t = el('text', { x: cx, y: 158, 'text-anchor': 'middle', 'font-size': 20, 'font-weight': 700, fill: '#f6ecd8' }, svg);
      t.textContent = `Оба выбрали «${SKINS[g.duel.skin].name}»`;
      const t2 = el('text', { x: cx, y: 182, 'text-anchor': 'middle', 'font-size': 15, fill: '#e2b866' }, svg);
      t2.textContent = 'Бросьте кубик — у кого больше, тому и достанутся';
    }
    for (const c of ['w', 'b']) {
      const v = g.opening[c];
      openingLabel(svg, c);
      if (v) drawDie(svg, v, openX(c), 260, 44, c, 0, false);
      else if (c === myColor) drawRollButton(svg, openX(c));
      else {
        const t = el('text', { x: openX(c), y: 266, 'text-anchor': 'middle', 'font-size': 18, 'font-weight': 700, fill: '#2a1a0c', opacity: 0.7 }, svg);
        t.textContent = '🎲 бросает…';
      }
    }
  }

  function drawRollButton(svg, cx = diceCenter()) {
    const grp = el('g', { class: 'roll-btn', 'data-action': 'roll' }, svg);
    el('rect', { x: cx - 85, y: 236, width: 170, height: 56, rx: 28, fill: '#000', opacity: 0.35 }, grp);
    el('rect', { x: cx - 85, y: 232, width: 170, height: 56, rx: 28, fill: 'url(#btnG)', stroke: '#6b4a14', 'stroke-width': 1.5 }, grp);
    el('rect', { x: cx - 80, y: 235, width: 160, height: 22, rx: 11, fill: '#fff', opacity: 0.22 }, grp);
    const t = el('text', { x: cx, y: 268, 'text-anchor': 'middle', 'font-size': 22, 'font-weight': 700, fill: '#2a1a06' }, grp);
    t.textContent = '🎲 Бросить';
  }

  function drawDice(svg, g) {
    if (!g.dice.length) return;
    const doubles = g.dice[0] === g.dice[1];
    const values = doubles ? [g.dice[0], g.dice[0], g.dice[0], g.dice[0]] : g.dice;
    // После завершения хода кубики остаются видны, но бледные
    const left = g.phase === 'move' ? [...g.remaining] : [];
    const used = values.map((v) => {
      const i = left.indexOf(v);
      if (i >= 0) { left.splice(i, 1); return false; }
      return true;
    });
    const size = doubles ? 34 : 42;
    const cx0 = diceCenter() - (values.length * (size + 12)) / 2;
    values.forEach((v, i) => drawDie(svg, v, cx0 + i * (size + 12) + size / 2, 260, size, g.rolledBy || g.turn, (i % 2 ? 6 : -5), used[i]));
  }

  function renderPanel(g) {
    for (const c of ['w', 'b']) {
      const box = $('p' + c);
      const seat = state.seats[c];
      box.querySelector('.pname').textContent = seat ? seat.name + (c === myColor ? ' (вы)' : '') : 'ждём игрока…';
      box.querySelector('.dot').classList.toggle('on', !!(seat && seat.online));
      box.querySelector('.pscore').textContent = state.score[c];
      box.classList.toggle('active', g.turn === c && g.phase !== 'over');
    }

    const mine = myTurn();
    const show = (id, on) => $(id).classList.toggle('hidden', !on);
    const diceStage = g.phase === 'opening' || (g.phase === 'skins' && g.duel);
    show('rollBtn', (mine && g.phase === 'roll') || (diceStage && !!myColor && g.opening[myColor] === null));
    for (const c of ['w', 'b']) {
      const chip = $('p' + c).querySelector('.chip');
      chip.style.background = skinPreviewCss(skinOf(c));
      chip.style.border = c === 'w' ? '3px solid #efe3c8' : '3px solid #1a120c';
    }
    renderSkinPicker(g);
    show('undoBtn', mine && g.phase === 'move');
    show('rematchBtn', !!myColor && g.phase === 'over');
    $('undoBtn').disabled = !g.canUndo;
    $('rematchBtn').disabled = !!(myColor && state.rematch[myColor]);

    let text;
    if (g.phase === 'start') {
      text = 'Ждём второго игрока. Отправьте ему ссылку.';
    } else if (g.phase === 'over') {
      text = `🏆 Победил(а) ${who(g.winner)}${g.mars ? ' — марс! (2 очка)' : ' (1 очко)'}.`;
      if (myColor) text += state.rematch[myColor] ? ' Ждём соперника…' : ' Сыграем ещё?';
    } else if (g.phase === 'skins') {
      const name = (k) => `«${SKINS[k].name}»`;
      if (!myColor) text = 'Игроки выбирают фишки.';
      else if (g.duel) text = g.opening[myColor] === null
        ? `Оба выбрали ${name(g.duel.skin)} — бросьте кубик: у кого больше, тому и достанутся.`
        : `У вас ${g.opening[myColor]}. Ждём броска соперника…`;
      else if (g.skins[myColor]) text = `Ваши фишки: ${name(g.skins[myColor])}. Ждём, пока соперник выберет свои…`;
      else if (g.banned[myColor].length) text = `${name(g.banned[myColor][g.banned[myColor].length - 1])} достались сопернику — выберите другие фишки.`;
      else if (g.skinPick[myColor]) text = `Вы выбрали ${name(g.skinPick[myColor])}. Можно передумать, пока соперник не выбрал.`;
      else text = 'Выберите фишки для игры.';
    } else if (g.phase === 'opening') {
      const tie = g.openingTie ? `Ничья (${g.openingTie.w} и ${g.openingTie.b}) — перебрасываем. ` : '';
      if (!myColor) text = 'Розыгрыш первого хода.';
      else if (g.opening[myColor] === null) text = tie + 'Бросьте кубик: у кого выпадет больше, тот ходит первым.';
      else text = `У вас ${g.opening[myColor]}. Ждём броска соперника…`;
    } else if (!myColor) {
      text = `Вы зритель. Ходят ${NAMES[g.turn]} (${who(g.turn)}).`;
    } else if (!mine) {
      text = `Ход соперника (${who(g.turn)})…`;
    } else if (g.phase === 'roll') {
      text = 'Ваш ход — бросайте кости.';
    } else {
      text = selected === null
        ? 'Выберите шашку. Зелёным отмечено, куда можно пойти.'
        : 'Нажмите на зелёный кружок, куда поставить шашку. Нажатие на другую свою шашку выберет её.';
      if (g.canUndo) text += ' Шаг можно отменить.';
    }
    if (g.phase === 'roll' && g.lostDice && g.lostDice.length && g.rolledBy && g.rolledBy !== g.turn) {
      const whom = g.rolledBy === myColor ? 'Вам' : who(g.rolledBy) + ':';
      text = `${whom} некуда было сыграть ${g.lostDice.join(', ')} — ${g.lostDice.length === 1 ? 'кубик сгорел' : 'кубики сгорели'}. ` + text;
    }
    if (g.startRoll && !g.dice.length && g.phase === 'roll') {
      text = `Розыгрыш: ${who('w')} ${g.startRoll.w}, ${who('b')} ${g.startRoll.b} — первым ходит ${who(g.turn)}. ` + text;
    }
    if (myColor) text = `Вы за ${NAMES_ACC[myColor]}. ` + text;
    $('status').textContent = text;
  }

  // ---------- Меню выбора фишек ----------
  function renderSkinPicker(g) {
    const box = $('skinPicker');
    const visible = g.phase === 'skins' && !g.duel && !!myColor;
    box.classList.toggle('hidden', !visible);
    if (!visible) return;
    const o = myColor === 'w' ? 'b' : 'w';
    const myFinal = g.skins[myColor];
    $('skinTitle').textContent = myFinal ? 'Ждём соперника…' : 'Выберите фишки';
    const list = $('skinList');
    list.textContent = '';
    for (const k of Object.keys(SKINS)) {
      const b = document.createElement('button');
      b.className = 'skin';
      const chip = document.createElement('span');
      chip.className = 'skin-chip';
      chip.style.background = skinPreviewCss(k);
      const nm = document.createElement('span');
      nm.className = 'skin-name';
      nm.textContent = SKINS[k].name + (SKINS[k].sound ? ' 🔊' : '');
      const note = document.createElement('span');
      note.className = 'skin-note';
      const mine = (myFinal || g.skinPick[myColor]) === k;
      const theirs = (g.skins[o] || g.skinPick[o]) === k;
      const banned = g.banned[myColor].includes(k) || (g.skins[o] === k);
      if (mine) { b.classList.add('mine'); note.textContent = myFinal ? 'ваши' : 'ваш выбор'; }
      if (theirs) { b.classList.add('theirs'); note.textContent = (note.textContent ? note.textContent + ' · ' : '') + (g.skins[o] ? 'у соперника' : 'выбрал соперник — решат кости'); }
      if (banned && !mine) { b.disabled = true; note.textContent = 'у соперника'; }
      if (myFinal && !mine) b.disabled = true;
      b.append(chip, nm, note);
      b.onclick = () => { unlock(); socket.emit('skin', k); };
      list.append(b);
    }
  }

  // ---------- Клики по доске ----------
  $('board').addEventListener('click', (e) => {
    if (busy || !state) return;
    if (e.target.closest('[data-action="roll"]')) return roll();
    const grp = e.target.closest('[data-idx]');
    if (!grp || !myTurn() || state.game.phase !== 'move') return;
    const raw = grp.getAttribute('data-idx');
    const idx = raw === 'off' ? 'off' : Number(raw);
    const targets = state.game.targets;
    const isSource = idx !== 'off' && targets.some((m) => m.from === idx);
    const isTarget = selected !== null && targets.some((m) => m.from === selected && m.to === idx);
    const onChecker = !!e.target.closest('[data-chk]');
    const onGhost = !!e.target.closest('[data-target]');
    // Нажали на свою шашку, которой можно ходить, — выбираем её (а не ходим выбранной).
    // Ход — по зелёному кружку-«призраку», по пустой части пункта или по шашке, которой ходить нельзя.
    if (isTarget && (onGhost || !onChecker || !isSource)) {
      socket.emit('move', { from: selected, to: idx });
      selected = null;
      return;
    }
    if (isSource) selected = selected === idx ? null : idx;
    else selected = null;
    render();
  });

  initDefs();
  drawStatic();
})();
