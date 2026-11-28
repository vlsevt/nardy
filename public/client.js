(() => {
  const $ = (id) => document.getElementById(id);
  const SVG = 'http://www.w3.org/2000/svg';
  const NAMES = { w: 'белые', b: 'чёрные' };
  const NAMES_ACC = { w: 'белых', b: 'чёрных' };

  const params = new URLSearchParams(location.search);
  let code = (params.get('room') || '').toUpperCase();
  let myColor = null;
  let state = null;
  let selected = null; // индекс пункта, откуда ходим
  let socket = null;

  // ---------- Приложение (PWA) ----------
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  let installEvent = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e;
    $('installBtn').classList.remove('hidden');
  });
  $('installBtn').onclick = async () => {
    if (!installEvent) return;
    installEvent.prompt();
    await installEvent.userChoice;
    installEvent = null;
    $('installBtn').classList.add('hidden');
  };
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS && !standalone) $('iosHint').classList.remove('hidden');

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
  if (navigator.share) {
    $('shareBtn').classList.remove('hidden');
    $('shareBtn').onclick = () => navigator.share({ title: 'Длинные нарды', text: 'Сыграем в нарды?', url: $('shareInput').value }).catch(() => {});
  }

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

  $('rollBtn').onclick = () => socket.emit('roll');
  $('undoBtn').onclick = () => socket.emit('undo');
  $('endBtn').onclick = () => socket.emit('endTurn');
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
  let flipped = localStorage.getItem('nardy-flip') === '1';
  const BW = 670; // ширина самой доски, рядом лоток 56px
  const boardX = () => (flipped ? 66 : 0); // доска справа от лотка, если перевёрнута
  const trayX = () => (flipped ? 0 : 680);
  const colX = (c) => boardX() + 20 + c * 50 + (c >= 6 ? 30 : 0);

  $('flipBtn').onclick = () => {
    flipped = !flipped;
    localStorage.setItem('nardy-flip', flipped ? '1' : '0');
    if (state) render();
  };

  // Пункт → место на экране. Свой путь: верх справа налево, затем низ слева направо, дом — справа внизу.
  // В перевёрнутом виде всё зеркально: дом слева внизу.
  function slot(idx) {
    const q = posOf(view(), idx);
    let s = q <= 12 ? { top: true, c: 12 - q } : { top: false, c: q - 13 };
    if (flipped) s.c = 11 - s.c;
    return s;
  }
  // Центр k-й шашки (с нуля) на пункте
  function checkerXY(idx, k) {
    const { top, c } = slot(idx);
    const kk = Math.min(k, 4);
    return { x: colX(c) + 25, y: top ? 14 + 23 + kk * 44 : 506 - 23 - kk * 44 };
  }
  // Место очередной выброшенной шашки в лотке
  function trayXY(color, k) {
    const top = color !== view();
    return { x: trayX() + 28, y: top ? 14 + k * 15 + 6 : 506 - 12 - k * 15 + 6 };
  }

  function el(tag, attrs, parent) {
    const e = document.createElementNS(SVG, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.append(e);
    return e;
  }

  function myTurn() { return state && myColor && state.game.turn === myColor; }

  // ---------- Анимация ----------
  let animating = false;
  let queued = null;
  let shown = null; // что сейчас нарисовано: { points, off }

  function onState(s) {
    const prev = state;
    state = s;
    selected = null;
    if (animating) { queued = true; return; }
    const steps = newSteps(prev, s);
    if (steps.length && shown) animate(steps);
    else { shown = null; render(); }
  }

  // Новые шаги текущего хода, которых ещё не было на экране
  function newSteps(prev, s) {
    if (!prev) return [];
    const a = prev.game.lastMove, b = s.game.lastMove;
    if (prev.game.turn !== s.game.turn || b.length <= a.length) return [];
    for (let i = 0; i < a.length; i++) if (a[i].from !== b[i].from || a[i].to !== b[i].to) return [];
    return b.slice(a.length);
  }

  async function animate(steps) {
    animating = true;
    const color = state.game.turn;
    const pts = shown.points.map((p) => ({ ...p }));
    const off = { ...shown.off };
    for (const st of steps) {
      const src = pts[st.from];
      if (!src || src.color !== color || src.count === 0) break;
      const from = checkerXY(st.from, src.count - 1);
      src.count--; if (!src.count) src.color = null;
      let to;
      if (st.to === 'off') to = trayXY(color, off[color]);
      else to = checkerXY(st.to, pts[st.to].count);
      render({ points: pts, off }, { color, x: from.x, y: from.y });
      await fly(color, from, to);
      if (st.to === 'off') off[color]++;
      else { pts[st.to].color = color; pts[st.to].count++; }
    }
    animating = false;
    queued = null;
    shown = null;
    render();
  }

  function fly(color, from, to) {
    return new Promise((resolve) => {
      const svg = $('board');
      const g = el('g', {}, svg);
      const c = el('circle', { r: 21, fill: color === 'w' ? '#f4efe4' : '#2a2320', stroke: '#ffd35a', 'stroke-width': 3 }, g);
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      const dur = Math.min(520, 220 + dist * 0.6);
      const lift = Math.min(60, dist * 0.15);
      const t0 = performance.now();
      function frame(now) {
        let t = Math.min(1, (now - t0) / dur);
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; // плавный старт и остановка
        const x = from.x + (to.x - from.x) * e;
        const y = from.y + (to.y - from.y) * e - Math.sin(Math.PI * e) * lift;
        c.setAttribute('cx', x); c.setAttribute('cy', y);
        if (t < 1) requestAnimationFrame(frame);
        else { g.remove(); resolve(); }
      }
      requestAnimationFrame(frame);
    });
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
    const tmap = new Map(selected !== null ? targetsAll.filter((m) => m.from === selected).map((m) => [m.to, m]) : []);
    const last = new Set(g.lastMove.flatMap((m) => [m.from, m.to]));

    const svg = $('board');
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
        el('polygon', { points: tri, fill: '#6fe08a', opacity: 0.55 }, grp);
        // Подпись: сколько кубиков уйдёт на ход (например, 3+5)
        if (tgt.dice.length > 1) {
          const ty = top ? 250 : 278;
          el('rect', { x: x + 3, y: ty - 13, width: 44, height: 18, rx: 9, fill: '#1d2722', opacity: 0.85, 'pointer-events': 'none' }, grp);
          const t = el('text', { x: x + 25, y: ty + 1, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, fill: '#6fe08a', 'pointer-events': 'none' }, grp);
          t.textContent = tgt.dice.join('+');
        }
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

    // Выброшенные шашки: свои снизу, соперника сверху
    const me = view(), opp = me === 'w' ? 'b' : 'w';
    for (const color of [opp, me]) {
      for (let k = 0; k < offs[color]; k++) {
        const { y } = trayXY(color, k);
        el('rect', { x: tx + 8, y: y - 6, width: 40, height: 12, rx: 3, fill: color === 'w' ? '#f4efe4' : '#2a2320', stroke: '#000', 'stroke-opacity': 0.3 }, svg);
      }
    }
    const offT = tmap.get('off');
    if (offT) {
      const hit = el('g', { class: 'pt', 'data-idx': 'off' }, svg);
      el('rect', { x: tx + 2, y: 262, width: 52, height: 254, rx: 10, fill: '#6fe08a', opacity: 0.5, class: 'src' }, hit);
      if (offT.dice.length > 1) {
        const t = el('text', { x: tx + 28, y: 390, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, fill: '#1d2722', 'pointer-events': 'none' }, hit);
        t.textContent = offT.dice.join('+');
      }
    }

    drawDice(svg, g);
    if (!override) renderPanel(g, interactive ? g.legal : []);
  }

  function drawDice(svg, g) {
    if (!g.dice.length) return;
    const doubles = g.dice[0] === g.dice[1];
    const values = doubles ? [g.dice[0], g.dice[0], g.dice[0], g.dice[0]] : g.dice;
    const left = [...g.remaining];
    const used = values.map((v) => {
      const i = left.indexOf(v);
      if (i >= 0) { left.splice(i, 1); return false; }
      return true;
    });
    const size = doubles ? 32 : 40;
    const center = boardX() + (flipped ? 185 : 485);
    const cx0 = center - (values.length * (size + 10)) / 2;
    const color = g.turn === 'w' ? '#f4efe4' : '#2a2320';
    const pip = g.turn === 'w' ? '#2a2320' : '#f4efe4';
    const PIPS = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]] };
    values.forEach((v, i) => {
      const x = cx0 + i * (size + 10), y = 260 - size / 2;
      const grp = el('g', { opacity: used[i] ? 0.3 : 1 }, svg);
      el('rect', { x, y, width: size, height: size, rx: 7, fill: color, stroke: '#000', 'stroke-opacity': 0.35 }, grp);
      for (const [a, b] of PIPS[v]) {
        el('circle', { cx: x + size * (0.25 + a * 0.25), cy: y + size * (0.25 + b * 0.25), r: size * 0.09, fill: pip }, grp);
      }
    });
  }

  function renderPanel(g, legal) {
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
    show('endBtn', mine && g.phase === 'move');
    show('rematchBtn', !!myColor && g.phase === 'over');
    $('undoBtn').disabled = !g.canUndo;
    $('endBtn').disabled = legal.length > 0;
    $('rematchBtn').disabled = !!(myColor && state.rematch[myColor]);

    let text;
    const who = (c) => (state.seats[c] ? state.seats[c].name : NAMES[c]);
    if (g.phase === 'start') {
      text = 'Ждём второго игрока. Отправьте ему ссылку ниже.';
    } else if (g.phase === 'over') {
      text = `🏆 Победил(а) ${who(g.winner)}${g.mars ? ' — марс! (2 очка)' : ' (1 очко)'}.`;
      if (myColor) text += state.rematch[myColor] ? ' Ждём соперника…' : ' Сыграем ещё?';
    } else if (!myColor) {
      text = `Вы зритель. Ходят ${NAMES[g.turn]} (${who(g.turn)}).`;
    } else if (!mine) {
      text = `Ход соперника (${who(g.turn)})…`;
    } else if (g.phase === 'roll') {
      text = 'Ваш ход — бросайте кости.';
    } else if (legal.length === 0) {
      text = g.remaining.length ? 'Больше ходов нет. Нажмите «Завершить ход».' : 'Все кубики сыграны. Нажмите «Завершить ход».';
    } else {
      text = selected === null ? 'Выберите шашку (подсвечены зелёным).' : 'Выберите, куда поставить шашку. Можно сразу на сумму кубиков.';
    }
    if (g.startRoll && !g.dice.length && g.phase === 'roll') {
      text = `Розыгрыш: белые ${g.startRoll.w}, чёрные ${g.startRoll.b} — начинают ${NAMES[g.turn]}. ` + text;
    }
    if (myColor) text = `Вы играете за ${NAMES_ACC[myColor]}. ` + text;
    $('status').textContent = text;
  }

  // ---------- Клики по доске ----------
  $('board').addEventListener('click', (e) => {
    const grp = e.target.closest('[data-idx]');
    if (animating || !grp || !state || !myTurn() || state.game.phase !== 'move') return;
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
