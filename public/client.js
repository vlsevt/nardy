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
      name: 'Новый набор', base: 'b', img: '/skins/new1.png',
      roll: '/skins/new1/roll.mp3',
      // d4 и d5 — слоты: положите свои файлы в public/skins/new1/d4.mp3 и d5.mp3 (пока их нет — обычный звук хода)
      doubles: [null, null, null, '/skins/new1/d4.mp3', '/skins/new1/d5.mp3', '/skins/new1/d6.mp3'],
      win: '/skins/new1/win.mp3', winStream: true, // длинная музыка — играет потоком и стихает с новой партией
      // слот для флага при победе: положите картинку в public/skins/new1/flag.webp
      // (пока файла нет, при победе анимации флага не будет)
      flag: '/skins/new1/flag.webp',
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
  // Текстура древесины: волокна вдоль x, с волнистостью и мелким шумом
  function woodTexture(w, h, light, dark, seed, stretch = 1) {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const cx = cv.getContext('2d');
    const img = cx.createImageData(w, h);
    const d = img.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const n = fbm((x + seed) * 0.006 / stretch, (y + seed) * 0.05);
        let t = (Math.sin(y * 0.16 + n * 16 + Math.sin(x * 0.004 + seed) * 2) + 1) / 2;
        t = Math.pow(t, 2.2) * 0.55 + n * 0.45;
        const fine = (hash(x + seed, y) - 0.5) * 10;
        const i = (y * w + x) * 4;
        d[i] = light[0] + (dark[0] - light[0]) * t + fine;
        d[i + 1] = light[1] + (dark[1] - light[1]) * t + fine;
        d[i + 2] = light[2] + (dark[2] - light[2]) * t + fine;
        d[i + 3] = 255;
      }
    }
    cx.putImageData(img, 0, 0);
    return cv;
  }
  let textures = null;
  function getTextures() {
    if (!textures) {
      textures = {
        frame: woodTexture(W, H, [92, 52, 28], [38, 18, 8], 11, 1.2), // орех
        field: woodTexture(W, H, [226, 190, 140], [176, 128, 78], 97, 1.6), // светлый дуб
      };
    }
    return textures;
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

  function drawStatic() {
    const S = 2; // чёткость
    const cv = document.createElement('canvas');
    cv.width = W * S; cv.height = H * S;
    const cx = cv.getContext('2d');
    cx.scale(S, S);
    const t = getTextures();
    const bx = boardX(), tx = trayX();

    // Рама из ореха
    cx.save();
    cx.shadowColor = 'rgba(0,0,0,0.55)'; cx.shadowBlur = 18; cx.shadowOffsetY = 6;
    roundRect(cx, bx + 2, 2, BW - 4, H - 4, 16); cx.fillStyle = '#3a2112'; cx.fill();
    cx.restore();
    cx.save(); roundRect(cx, bx + 2, 2, BW - 4, H - 4, 16); cx.clip(); cx.drawImage(t.frame, 0, 0);
    const bev = cx.createLinearGradient(bx, 0, bx + BW, H);
    bev.addColorStop(0, 'rgba(255,220,170,0.18)'); bev.addColorStop(0.5, 'rgba(0,0,0,0)'); bev.addColorStop(1, 'rgba(0,0,0,0.35)');
    cx.fillStyle = bev; cx.fillRect(bx, 0, BW, H);
    cx.restore();

    // Игровое поле (две половины) — светлое дерево
    for (const [x0, w0] of [[bx + 14, 306], [bx + 350, 306]]) {
      cx.save();
      roundRect(cx, x0, 14, w0, 492, 4); cx.clip();
      cx.drawImage(t.field, 0, 0);
      // Треугольники (пункты): инкрустация красным деревом и эбеном
      for (let c = 0; c < 12; c++) {
        const x = colX(c);
        if (x < x0 || x >= x0 + w0) continue;
        const red = colorIdxOf(c) % 2 === 0;
        for (const top of [true, false]) {
          const base = top ? 14 : 506, tip = top ? 228 : 292;
          const g = cx.createLinearGradient(0, base, 0, tip);
          if (red) { g.addColorStop(0, 'rgba(110,22,14,0.95)'); g.addColorStop(1, 'rgba(160,52,32,0.9)'); }
          else { g.addColorStop(0, 'rgba(22,28,22,0.95)'); g.addColorStop(1, 'rgba(52,66,52,0.9)'); }
          cx.beginPath(); cx.moveTo(x + 3, base); cx.lineTo(x + 47, base); cx.lineTo(x + 25, tip); cx.closePath();
          cx.fillStyle = g; cx.fill();
          cx.save(); cx.clip(); cx.globalAlpha = 0.18; cx.globalCompositeOperation = 'overlay'; cx.drawImage(t.frame, 0, 0); cx.restore();
          cx.beginPath(); cx.moveTo(x + 3, base); cx.lineTo(x + 47, base); cx.lineTo(x + 25, tip); cx.closePath();
          cx.strokeStyle = 'rgba(255,225,170,0.35)'; cx.lineWidth = 1; cx.stroke();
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
      // лёгкий лак
      const gl = cx.createLinearGradient(x0, 14, x0 + w0, 506);
      gl.addColorStop(0, 'rgba(255,255,255,0.08)'); gl.addColorStop(0.45, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(0,0,0,0.12)');
      cx.fillStyle = gl; cx.fillRect(x0, 14, w0, 492);
      cx.restore();
    }

    // Латунные петли на перегородке
    for (const hy of [70, 386]) {
      const g = cx.createLinearGradient(bx + 324, 0, bx + 346, 0);
      g.addColorStop(0, '#5c4419'); g.addColorStop(0.3, '#f0d38a'); g.addColorStop(0.55, '#b8913f'); g.addColorStop(1, '#4a3512');
      roundRect(cx, bx + 325, hy, 20, 64, 3); cx.fillStyle = g; cx.fill();
      cx.strokeStyle = 'rgba(0,0,0,0.45)'; cx.lineWidth = 1; cx.stroke();
      // сочленения петли
      cx.strokeStyle = 'rgba(60,40,10,0.6)';
      for (const ly of [hy + 21, hy + 43]) { cx.beginPath(); cx.moveTo(bx + 325, ly); cx.lineTo(bx + 345, ly); cx.stroke(); }
      for (const sy of [hy + 10, hy + 32, hy + 54]) {
        cx.beginPath(); cx.arc(bx + 335, sy, 2.4, 0, Math.PI * 2); cx.fillStyle = '#3a2a0e'; cx.fill();
        cx.beginPath(); cx.moveTo(bx + 333.3, sy); cx.lineTo(bx + 336.7, sy); cx.strokeStyle = '#c9a25a'; cx.stroke();
      }
    }

    // Лоток для выброшенных шашек
    cx.save();
    cx.shadowColor = 'rgba(0,0,0,0.5)'; cx.shadowBlur = 14; cx.shadowOffsetY = 5;
    roundRect(cx, tx + 2, 2, 52, H - 4, 12); cx.fillStyle = '#3a2112'; cx.fill();
    cx.restore();
    cx.save(); roundRect(cx, tx + 2, 2, 52, H - 4, 12); cx.clip(); cx.drawImage(t.frame, 0, 0);
    roundRect(cx, tx + 8, 10, 40, H - 20, 7);
    const well = cx.createLinearGradient(tx + 8, 0, tx + 48, 0);
    well.addColorStop(0, '#120a05'); well.addColorStop(0.5, '#2a170c'); well.addColorStop(1, '#120a05');
    cx.fillStyle = well; cx.fill();
    cx.restore();

    // PNG с прозрачностью (JPEG дал бы чёрный фон вокруг рамы)
    cv.toBlob((blob) => {
      if (!blob) return;
      const img = $('boardImage');
      const old = img.getAttribute('href');
      img.setAttribute('href', URL.createObjectURL(blob));
      if (old && old.startsWith('blob:')) URL.revokeObjectURL(old);
    }, 'image/png');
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
      boom(b.x, b.y);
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

  // Маленький взрыв при приземлении
  function boom(x, y) {
    const g = el('g', { 'pointer-events': 'none' }, $('layerFx'));
    const ring = el('circle', { cx: x, cy: y, r: 22, fill: 'none', stroke: '#ff9f1c', 'stroke-width': 5 }, g);
    const flash = el('circle', { cx: x, cy: y, r: 26, fill: '#ffd35a', opacity: 0.7 }, g);
    const colors = ['#ffb703', '#fb8500', '#e63946', '#ffd35a', '#8d6e63'];
    const sparks = [];
    for (let i = 0; i < 12; i++) {
      const ang = (Math.PI * 2 * i) / 12 + Math.random() * 0.4;
      const sp = el('circle', { r: 3 + Math.random() * 3, fill: colors[i % colors.length] }, g);
      sparks.push({ sp, ang, dist: 34 + Math.random() * 26 });
    }
    const puffs = [];
    for (let i = 0; i < 5; i++) {
      const ang = Math.PI * 2 * Math.random();
      const p = el('circle', { fill: '#a89a6a', opacity: 0.55 }, g);
      puffs.push({ p, ang, d: 18 + Math.random() * 12 });
    }
    const t0 = performance.now(), dur = 520;
    function frame(now) {
      const t = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - t, 3);
      ring.setAttribute('r', 22 + e * 28);
      ring.setAttribute('opacity', 1 - t);
      ring.setAttribute('stroke-width', 5 * (1 - t) + 0.5);
      flash.setAttribute('r', 26 + e * 10);
      flash.setAttribute('opacity', 0.7 * (1 - Math.min(1, t * 2.5)));
      for (const s of sparks) {
        const d = 22 + e * s.dist;
        s.sp.setAttribute('cx', x + Math.cos(s.ang) * d);
        s.sp.setAttribute('cy', y + Math.sin(s.ang) * d);
        s.sp.setAttribute('opacity', 1 - t);
      }
      for (const p of puffs) {
        const d = 16 + e * p.d;
        p.p.setAttribute('cx', x + Math.cos(p.ang) * d);
        p.p.setAttribute('cy', y + Math.sin(p.ang) * d);
        p.p.setAttribute('r', 6 + e * 9);
        p.p.setAttribute('opacity', 0.55 * (1 - t));
      }
      if (t < 1) requestAnimationFrame(frame);
      else g.remove();
    }
    requestAnimationFrame(frame);
  }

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
