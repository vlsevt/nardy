(() => {
  const $ = (id) => document.getElementById(id);
  const SVG = 'http://www.w3.org/2000/svg';
  const NAMES = { w: 'белые', b: 'чёрные' };
  const NAMES_ACC = { w: 'белых', b: 'чёрных' };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const params = new URLSearchParams(location.search);
  let code = (params.get('room') || '').toUpperCase();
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

  // ---------- Звук (синтез прямо в браузере, без файлов) ----------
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
  const unlock = () => { const c = audio(); loadFart(); if (c) { const b = c.createBuffer(1, 1, 22050); const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('touchend', unlock, { once: true });

  function noiseBuffer(ctx, dur) {
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // Пук: последовательность неровных «хлопков» (как вибрация), окрашенная фильтрами.
  // Каждый раз немного другой: короткий «пырк», длинное «пррр» или с «дребезгом» в конце.
  function fartBuffer(ctx) {
    const sr = ctx.sampleRate;
    const kind = Math.random();
    const dur = kind < 0.35 ? 0.18 + Math.random() * 0.15 : 0.4 + Math.random() * 0.6;
    const n = Math.floor(sr * dur);
    const buf = ctx.createBuffer(1, n, sr);
    const d = buf.getChannelData(0);
    const f0 = 70 + Math.random() * 90; // основной тон хлопков
    const wobRate = 2 + Math.random() * 5, wobPhase = Math.random() * 6.28;
    const wet = Math.random() * 0.5; // «влажность»
    let i = 0, walk = 1;
    while (i < n) {
      const tt = i / n;
      walk = Math.min(1.35, Math.max(0.7, walk + (Math.random() - 0.5) * 0.08));
      // к концу тон падает и хлопки становятся реже и неровнее
      const tail = tt > 0.65 ? (tt - 0.65) / 0.35 : 0;
      const f = f0 * walk * (1 + 0.18 * Math.sin(wobRate * 6.28 * tt + wobPhase)) * (1 - 0.45 * tail);
      const period = Math.max(20, Math.floor((sr / f) * (1 + (Math.random() - 0.5) * (0.25 + tail * 0.6))));
      const skip = Math.random() < 0.04 + tail * 0.25; // пропуск хлопка — «сбой»
      const env = Math.min(1, tt / 0.03) * (tt > 0.8 ? Math.pow((1 - tt) / 0.2, 1.5) : 1);
      const amp = skip ? 0 : env * (0.75 + Math.random() * 0.25);
      const open = 0.35 + Math.random() * 0.2; // доля «открытой» фазы
      for (let k = 0; k < period && i < n; k++, i++) {
        const x = k / period;
        let v = 0;
        if (x < open) {
          const s = Math.sin((Math.PI * x) / open);
          v = s * s * s;
        }
        d[i] = amp * (v - 0.12) + amp * v * wet * (Math.random() * 2 - 1);
      }
    }
    let peak = 0;
    for (let k = 0; k < n; k++) peak = Math.max(peak, Math.abs(d[k]));
    if (peak > 0) for (let k = 0; k < n; k++) d[k] /= peak;
    return buf;
  }

  // Записанный звук пука (public/fart.mp3); пока не загрузился — синтез
  let fartSample = null, fartLoading = false;
  function loadFart() {
    const ctx = audio();
    if (!ctx || fartSample || fartLoading) return;
    fartLoading = true;
    fetch('/fart.mp3').then((r) => r.arrayBuffer())
      .then((ab) => new Promise((res, rej) => ctx.decodeAudioData(ab, res, rej)))
      .then((buf) => { fartSample = buf; })
      .catch(() => { fartLoading = false; });
  }

  // rate — высота: 1 = как в записи, больше — выше
  function fart(rate = 1) {
    const ctx = audio();
    if (!ctx) return;
    loadFart();
    if (fartSample) {
      const src = ctx.createBufferSource();
      src.buffer = fartSample;
      src.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.value = 0.9;
      src.connect(g).connect(ctx.destination);
      src.start(ctx.currentTime + 0.01);
      return;
    }
    const t = ctx.currentTime + 0.01;
    const src = ctx.createBufferSource();
    src.buffer = fartBuffer(ctx);
    src.playbackRate.value = (0.9 + Math.random() * 0.25) * rate;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 45;
    const body = ctx.createBiquadFilter(); // «резонанс тела»
    body.type = 'peaking'; body.frequency.value = 160 + Math.random() * 120; body.Q.value = 1.2; body.gain.value = 8;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 650 + Math.random() * 600; lp.Q.value = 1.6;
    const g = ctx.createGain();
    g.gain.value = 0.9;
    src.connect(hp).connect(body).connect(lp).connect(g).connect(ctx.destination);
    src.start(t);
  }

  // Стук кубиков
  function rattle() {
    const ctx = audio();
    if (!ctx) return;
    for (let i = 0; i < 6; i++) {
      const t = ctx.currentTime + i * 0.08 + Math.random() * 0.03;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx, 0.04);
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1800 + Math.random() * 1500;
      f.Q.value = 3;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.5, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
      src.connect(f).connect(g).connect(ctx.destination);
      src.start(t);
    }
  }

  function updateSoundBtn() { $('soundBtn').textContent = muted ? '🔇 Звук' : '🔊 Звук'; }
  $('soundBtn').onclick = () => {
    muted = !muted;
    localStorage.setItem('nardy-mute', muted ? '1' : '0');
    updateSoundBtn();
    if (!muted) fart();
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
  // Подсказка повернуть телефон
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
  });
  socket.on('state', onState);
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
  // Поворот доски на 180°: белые и чёрные меняются местами (как пересесть на другую
  // сторону стола). Направление хода при этом не меняется.
  let flipped = localStorage.getItem('nardy-rot') === '1';
  const BW = 670;
  const boardX = () => (flipped ? 66 : 0);
  const trayX = () => (flipped ? 0 : 680);
  const colX = (c) => boardX() + 20 + c * 50 + (c >= 6 ? 30 : 0);
  const diceCenter = () => boardX() + (flipped ? 185 : 485);

  $('flipBtn').onclick = () => {
    flipped = !flipped;
    localStorage.setItem('nardy-rot', flipped ? '1' : '0');
    if (state && !busy) render();
  };

  function slot(idx) {
    const q = posOf(view(), idx);
    const s = q <= 12 ? { top: true, c: 12 - q } : { top: false, c: q - 13 };
    if (flipped) { s.top = !s.top; s.c = 11 - s.c; }
    return s;
  }
  function checkerXY(idx, k) {
    const { top, c } = slot(idx);
    const kk = Math.min(k, 4);
    return { x: colX(c) + 25, y: top ? 14 + 23 + kk * 44 : 506 - 23 - kk * 44 };
  }
  function trayXY(color, k) {
    const top = (color !== view()) !== flipped;
    return { x: trayX() + 28, y: top ? 14 + k * 15 + 6 : 506 - 12 - k * 15 + 6 };
  }

  function el(tag, attrs, parent) {
    const e = document.createElementNS(SVG, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.append(e);
    return e;
  }

  function myTurn() { return state && myColor && state.game.turn === myColor; }

  // ---------- Очередь обновлений и анимации ----------
  let chain = Promise.resolve();
  let busy = false;
  let shown = null; // нарисованная позиция { points, off }
  let seenMove = null, seenRoll = null;

  function onState(s) {
    chain = chain.then(() => handle(s)).catch((e) => { console.error(e); busy = false; render(); });
  }

  async function handle(s) {
    const prevShown = shown;
    state = s;
    selected = null;
    const g = s.game;
    if (seenMove === null) {
      seenMove = g.moveSeq; seenRoll = g.rollSeq;
      render();
      return;
    }
    busy = true;
    const steps = g.lastMove.filter((m) => m.seq > seenMove);
    seenMove = Math.max(seenMove, g.moveSeq);
    if (steps.length && prevShown) await animateSteps(prevShown, steps, g.rolledBy, g.lastMove);
    if (g.rollSeq > seenRoll) {
      seenRoll = g.rollSeq;
      await animateRoll(g);
    }
    busy = false;
    render();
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
    const layer = $('layerFx');
    const grp = el('g', { 'pointer-events': 'none' }, layer);
    el('rect', { x: 105, y: 205, width: 460, height: 110, rx: 18, fill: '#1d2722', opacity: 0.93, stroke: '#c9973f', 'stroke-width': 3 }, grp);
    const t1 = el('text', { x: 335, y: 252, 'text-anchor': 'middle', 'font-size': 26, 'font-weight': 700, fill: '#f1ece2' }, grp);
    t1.textContent = '🚫 ' + title;
    const t2 = el('text', { x: 335, y: 290, 'text-anchor': 'middle', 'font-size': 18, fill: '#dcaa52' }, grp);
    t2.textContent = sub;
    grp.style.transition = 'opacity .5s';
    setTimeout(() => { grp.style.opacity = '0'; }, 3200);
    setTimeout(() => grp.remove(), 3800);
  }

  // Высота звука: длиннее прыжок — выше, и каждый следующий прыжок за ход ещё выше
  // (дубль 6-6: четыре прыжка звучат всё выше и выше)
  function hopPitch(st, color, turnMoves) {
    const a = posOf(color, st.from);
    const len = st.to === 'off' ? Math.min(6, 25 - a) : posOf(color, st.to) - a;
    const hop = Math.max(0, turnMoves.findIndex((m) => m.seq === st.seq));
    return Math.min(2.3, (0.8 + (Math.max(1, len) - 1) * 0.06) * Math.pow(1.15, hop));
  }

  async function animateSteps(from, steps, color, turnMoves) {
    const pts = from.points.map((p) => ({ ...p }));
    const off = { ...from.off };
    for (const st of steps) {
      const src = pts[st.from];
      if (!src || src.color !== color || src.count === 0) break;
      const a = checkerXY(st.from, src.count - 1);
      src.count--; if (!src.count) src.color = null;
      const b = st.to === 'off' ? trayXY(color, off[color]) : checkerXY(st.to, pts[st.to].count);
      render({ points: pts, off });
      await fly(color, a, b);
      if (st.to === 'off') off[color]++;
      else { pts[st.to].color = color; pts[st.to].count++; }
      render({ points: pts, off });
      // Приземление: звук и маленький взрыв под шашкой
      fart(hopPitch(st, color, turnMoves));
      boom(b.x, b.y);
      await sleep(140);
    }
  }

  function fly(color, a, b) {
    return new Promise((resolve) => {
      const g = el('g', {}, $('layerFly'));
      const c = el('circle', { r: 21, fill: color === 'w' ? '#f4efe4' : '#2a2320', stroke: '#ffd35a', 'stroke-width': 3 }, g);
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const dur = Math.min(480, 200 + dist * 0.55);
      const lift = Math.min(60, dist * 0.15);
      const t0 = performance.now();
      function frame(now) {
        const t = Math.min(1, (now - t0) / dur);
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        c.setAttribute('cx', a.x + (b.x - a.x) * e);
        c.setAttribute('cy', a.y + (b.y - a.y) * e - Math.sin(Math.PI * e) * lift);
        if (t < 1) requestAnimationFrame(frame);
        else { g.remove(); resolve(); }
      }
      requestAnimationFrame(frame);
    });
  }

  // Маленький мультяшный взрыв: вспышка, кольцо, искры и облачка
  function boom(x, y) {
    const layer = $('layerFx');
    const g = el('g', { 'pointer-events': 'none' }, layer);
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
    render({ points: g.points, off: g.off, noDice: true, noRollBtn: true });
    rattle();
    const layer = $('layerFly');
    const n = g.dice[0] === g.dice[1] ? 4 : 2;
    const color = g.rolledBy;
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
          const size = n === 4 ? 32 : 40;
          const cx = diceCenter() - (n * (size + 10)) / 2 + i * (size + 10) + size / 2;
          const bounce = Math.abs(Math.sin(t * Math.PI * 3)) * 26 * (1 - t);
          drawDie(layer, v, cx, 260 - bounce, size, color, spins[i] * (1 - e), false);
        });
        if (t < 1) requestAnimationFrame(frame);
        else { layer.textContent = ''; resolve(); }
      }
      requestAnimationFrame(frame);
    });
  }

  const PIPS = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]] };
  function drawDie(parent, v, cx, cy, size, color, angle, used) {
    const grp = el('g', { transform: `rotate(${angle} ${cx} ${cy})`, opacity: used ? 0.3 : 1 }, parent);
    const x = cx - size / 2, y = cy - size / 2;
    el('rect', { x, y, width: size, height: size, rx: 7, fill: color === 'w' ? '#f4efe4' : '#2a2320', stroke: '#000', 'stroke-opacity': 0.35 }, grp);
    for (const [a, b] of PIPS[v]) {
      el('circle', { cx: x + size * (0.25 + a * 0.25), cy: y + size * (0.25 + b * 0.25), r: size * 0.09, fill: color === 'w' ? '#2a2320' : '#f4efe4' }, grp);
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
    // Без выбранной шашки — бледно все клетки, куда вообще можно пойти; с выбранной — только её
    const allTargets = new Set(targetsAll.map((m) => m.to));
    const tmap = new Map(selected !== null ? targetsAll.filter((m) => m.from === selected).map((m) => [m.to, m]) : []);
    const last = new Set(g.lastMove.flatMap((m) => [m.from, m.to]));

    const svg = $('layerBoard');
    svg.textContent = '';
    const bx = boardX(), tx = trayX();
    el('rect', { x: bx, y: 0, width: BW, height: 520, rx: 16, fill: '#5a3a22' }, svg);
    el('rect', { x: bx + 14, y: 14, width: 642, height: 492, rx: 6, fill: '#e3c48f' }, svg);
    el('rect', { x: bx + 320, y: 14, width: 30, height: 492, fill: '#5a3a22' }, svg);
    el('rect', { x: tx, y: 0, width: 56, height: 520, rx: 12, fill: '#4a2f1c' }, svg);

    for (let idx = 0; idx < 24; idx++) {
      const { top, c } = slot(idx);
      const x = colX(c);
      const grp = el('g', { class: 'pt', 'data-idx': idx }, svg);
      el('rect', { x, y: top ? 14 : 260, width: 50, height: 246, fill: 'transparent' }, grp);
      const tip = top ? 230 : 290;
      const base = top ? 14 : 506;
      const tri = `${x + 2},${base} ${x + 48},${base} ${x + 25},${tip}`;
      const colorIdx = flipped ? 11 - c : c;
      el('polygon', { points: tri, fill: colorIdx % 2 === 0 ? '#8c3b2a' : '#2f4a3d', opacity: last.has(idx) ? 1 : 0.9 }, grp);
      const tgt = tmap.get(idx);
      if (tgt) {
        el('polygon', { points: tri, fill: '#6fe08a', opacity: 0.6 }, grp);
        if (tgt.dice.length > 1) {
          const ty = top ? 250 : 278;
          el('rect', { x: x + 3, y: ty - 13, width: 44, height: 18, rx: 9, fill: '#1d2722', opacity: 0.85, 'pointer-events': 'none' }, grp);
          const t = el('text', { x: x + 25, y: ty + 1, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, fill: '#6fe08a', 'pointer-events': 'none' }, grp);
          t.textContent = tgt.dice.join('+');
        }
      } else if (selected === null && allTargets.has(idx)) {
        el('polygon', { points: tri, fill: '#6fe08a', opacity: 0.22 }, grp);
        el('circle', { cx: x + 25, cy: top ? tip + 14 : tip - 14, r: 7, fill: '#6fe08a', stroke: '#1d2722', 'stroke-width': 2, 'pointer-events': 'none' }, grp);
      }
      const p = points[idx];
      const n = Math.min(p.count, 5);
      for (let k = 0; k < n; k++) {
        const { x: cx, y: cy } = checkerXY(idx, k);
        const isTop = k === n - 1;
        const hi = isTop && (selected === idx || sources.has(idx));
        const ring = isTop && selected === idx ? '#ffd35a' : hi ? '#6fe08a' : p.color === 'w' ? '#b9ad95' : '#6a5a50';
        const circ = el('circle', { cx, cy, r: 21, fill: p.color === 'w' ? '#f4efe4' : '#2a2320', stroke: ring, 'stroke-width': hi ? 4 : 2 }, grp);
        if (isTop && sources.has(idx) && selected === null) circ.classList.add('src');
        if (isTop && p.count > 5) {
          const t = el('text', { x: cx, y: cy + 6, 'text-anchor': 'middle', 'font-size': 17, 'font-weight': 700, 'pointer-events': 'none', fill: p.color === 'w' ? '#2a2320' : '#f4efe4' }, grp);
          t.textContent = p.count;
        }
      }
    }

    const me = view(), opp = me === 'w' ? 'b' : 'w';
    for (const color of [opp, me]) {
      for (let k = 0; k < offs[color]; k++) {
        const { y } = trayXY(color, k);
        el('rect', { x: tx + 8, y: y - 6, width: 40, height: 12, rx: 3, fill: color === 'w' ? '#f4efe4' : '#2a2320', stroke: '#000', 'stroke-opacity': 0.3 }, svg);
      }
    }
    const offT = tmap.get('off');
    if (offT || (selected === null && allTargets.has('off'))) {
      const hit = el('g', { class: 'pt', 'data-idx': 'off' }, svg);
      el('rect', { x: tx + 2, y: flipped ? 4 : 262, width: 52, height: 254, rx: 10, fill: '#6fe08a', opacity: offT ? 0.55 : 0.22, class: offT ? 'src' : '' }, hit);
      if (offT && offT.dice.length > 1) {
        const t = el('text', { x: tx + 28, y: flipped ? 134 : 390, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, fill: '#1d2722', 'pointer-events': 'none' }, hit);
        t.textContent = offT.dice.join('+');
      }
    }

    const showRollBtn = !(override && override.noRollBtn) && !override && myTurn() && g.phase === 'roll';
    if (showRollBtn) drawRollButton(svg);
    else if (!(override && override.noDice)) drawDice(svg, g);
    if (!override) renderPanel(g);
  }

  function drawRollButton(svg) {
    const cx = diceCenter();
    const grp = el('g', { class: 'roll-btn', 'data-action': 'roll' }, svg);
    el('rect', { x: cx - 85, y: 232, width: 170, height: 56, rx: 28, fill: '#c9973f', stroke: '#1c140a', 'stroke-opacity': 0.3, 'stroke-width': 2 }, grp);
    const t = el('text', { x: cx, y: 268, 'text-anchor': 'middle', 'font-size': 22, 'font-weight': 700, fill: '#1c140a' }, grp);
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
    const size = doubles ? 32 : 40;
    const cx0 = diceCenter() - (values.length * (size + 10)) / 2;
    values.forEach((v, i) => drawDie(svg, v, cx0 + i * (size + 10) + size / 2, 260, size, g.rolledBy || g.turn, 0, used[i]));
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
    show('rollBtn', mine && g.phase === 'roll');
    show('undoBtn', mine && g.phase === 'move');
    show('rematchBtn', !!myColor && g.phase === 'over');
    $('undoBtn').disabled = !g.canUndo;
    $('rematchBtn').disabled = !!(myColor && state.rematch[myColor]);

    let text;
    const who = (c) => (state.seats[c] ? state.seats[c].name : NAMES[c]);
    if (g.phase === 'start') {
      text = 'Ждём второго игрока. Отправьте ему ссылку.';
    } else if (g.phase === 'over') {
      text = `🏆 Победил(а) ${who(g.winner)}${g.mars ? ' — марс! (2 очка)' : ' (1 очко)'}.`;
      if (myColor) text += state.rematch[myColor] ? ' Ждём соперника…' : ' Сыграем ещё?';
    } else if (!myColor) {
      text = `Вы зритель. Ходят ${NAMES[g.turn]} (${who(g.turn)}).`;
    } else if (!mine) {
      text = `Ход соперника (${who(g.turn)})…`;
    } else if (g.phase === 'roll') {
      text = 'Ваш ход — бросайте кости.';
    } else {
      text = selected === null
        ? 'Выберите шашку. Зелёным подсвечено, куда можно пойти.'
        : 'Куда поставить? Можно сразу на сумму кубиков.';
      if (g.canUndo) text += ' Шаг можно отменить.';
    }
    if (g.phase === 'roll' && g.lostDice && g.lostDice.length && g.rolledBy && g.rolledBy !== g.turn) {
      const whom = g.rolledBy === myColor ? 'Вам' : who(g.rolledBy) + ':';
      text = `${whom} некуда было сыграть ${g.lostDice.join(', ')} — ${g.lostDice.length === 1 ? 'кубик сгорел' : 'кубики сгорели'}. ` + text;
    }
    if (g.startRoll && !g.dice.length && g.phase === 'roll') {
      text = `Розыгрыш: белые ${g.startRoll.w}, чёрные ${g.startRoll.b} — начинают ${NAMES[g.turn]}. ` + text;
    }
    if (myColor) text = `Вы за ${NAMES_ACC[myColor]}. ` + text;
    $('status').textContent = text;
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
    if (selected !== null && targets.some((m) => m.from === selected && m.to === idx)) {
      socket.emit('move', { from: selected, to: idx });
      selected = null;
      return;
    }
    if (idx !== 'off' && targets.some((m) => m.from === idx)) {
      selected = selected === idx ? null : idx;
    } else {
      selected = null;
    }
    render();
  });
})();
