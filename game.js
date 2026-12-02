// Правила длинных нард (long backgammon).
// Доска: 24 пункта с индексами 0..23. Белые стартуют (голова) с пункта 0,
// чёрные — с пункта 12. Оба игрока ходят в одну сторону (по возрастанию
// своей «позиции» 1..24). Дом — позиции 19..24 своего пути.

const crypto = require('crypto');

const OTHER = { w: 'b', b: 'w' };

// Позиция пункта (1..24) на пути игрока
function posOf(color, idx) {
  return color === 'w' ? idx + 1 : ((idx + 12) % 24) + 1;
}
// Индекс пункта на доске по позиции на пути игрока
function idxOf(color, pos) {
  return color === 'w' ? pos - 1 : (pos - 1 + 12) % 24;
}

function rollDie() {
  return crypto.randomInt(1, 7);
}

function newGame() {
  const points = Array.from({ length: 24 }, () => ({ color: null, count: 0 }));
  points[idxOf('w', 1)] = { color: 'w', count: 15 };
  points[idxOf('b', 1)] = { color: 'b', count: 15 };
  return {
    points,
    off: { w: 0, b: 0 },
    turn: null,
    phase: 'start', // start → roll → move → (roll ...) → over
    dice: [],
    remaining: [],
    headMoves: 0,
    firstTurn: { w: true, b: true },
    startRoll: null, // { w, b } — розыгрыш первого хода
    winner: null,
    mars: false,
    history: [], // снимки перед каждым действием — для отмены по шагам
    lastMove: [],
    moveSeq: 0, // сквозной номер шага (для анимации)
    rollSeq: 0, // номер броска (для анимации кубиков)
    rolledBy: null,
    passed: false, // ход пропущен: не было ни одного возможного хода
    lostDice: [],
    noDouble: { w: 0, b: 0 }, // сколько бросков подряд без дубля
    gameId: crypto.randomUUID(), // новая партия — новый id (клиенты сбрасывают анимации)
    opening: { w: null, b: null }, // розыгрыш первого хода: кубик каждого игрока
    openingTie: null, // последняя ничья при розыгрыше
    openLast: null, // последний бросок розыгрыша { color, value }
    openSeq: 0,
    // выбор фишек (скинов) перед партией
    skins: { w: null, b: null }, // окончательный выбор
    skinPick: { w: null, b: null }, // текущий выбор (можно менять, пока соперник не выбрал)
    banned: { w: [], b: [] }, // скины, проигранные в споре
    duel: null, // { skin } — оба выбрали одно и то же, решают кости
    duelResult: null,
  };
}

function clonePos(s) {
  return {
    points: s.points.map((p) => ({ color: p.color, count: p.count })),
    off: { ...s.off },
    remaining: [...s.remaining],
    headMoves: s.headMoves,
  };
}

function headLimit(s, color) {
  // В первый ход при дублях 3-3, 4-4, 6-6 можно снять с головы две шашки
  if (s.firstTurn[color] && s.dice.length === 2 && s.dice[0] === s.dice[1] && [3, 4, 6].includes(s.dice[0])) {
    return 2;
  }
  return 1;
}

function allHome(pos, color) {
  let count = pos.off[color];
  for (let i = 0; i < 24; i++) {
    const p = pos.points[i];
    if (p.color === color && posOf(color, i) >= 19) count += p.count;
  }
  return count === 15;
}

// Запрещён «забор» из 6 шашек подряд, если впереди него нет ни одной шашки соперника.
// «Впереди» — по направлению хода соперника. Если забор проходит через старт соперника
// (его позиции 21–24 и 1–2), он не может запереть соперника: впереди считается всё,
// что дальше начальной части забора.
function blockIsLegal(pos, color) {
  const opp = OTHER[color];
  let run = 0;
  for (let p = 1; p <= 24; p++) {
    const pt = pos.points[idxOf(color, p)];
    run = pt.color === color ? run + 1 : 0;
    if (run >= 6) {
      const oppPos = [];
      for (let k = p - 5; k <= p; k++) oppPos.push(posOf(opp, idxOf(color, k)));
      const wraps = oppPos.includes(24) && oppPos.includes(1);
      const front = wraps ? Math.max(...oppPos.filter((x) => x <= 12)) : Math.max(...oppPos);
      let ahead = false;
      for (let i = 0; i < 24; i++) {
        const q = pos.points[i];
        if (q.color === opp && posOf(opp, i) > front) { ahead = true; break; }
      }
      if (!ahead) return false;
    }
  }
  return true;
}

// Один шаг: шашка с пункта from на кубик die. Возвращает {from, to, die} или null.
// to = 'off' при выбрасывании.
function tryStep(pos, color, from, die, limit) {
  const pt = pos.points[from];
  if (pt.color !== color || pt.count === 0) return null;
  const p = posOf(color, from);
  if (p === 1 && pos.headMoves >= limit) return null;
  const t = p + die;
  let to;
  if (t <= 24) {
    to = idxOf(color, t);
    const dst = pos.points[to];
    if (dst.color && dst.color !== color) return null;
  } else {
    if (!allHome(pos, color)) return null;
    if (t > 25) {
      // Можно выбросить больше нужного, только если это самая дальняя шашка
      for (let i = 0; i < 24; i++) {
        const q = pos.points[i];
        if (q.color === color && posOf(color, i) < p) return null;
      }
    }
    to = 'off';
  }
  const next = applyStep(pos, color, { from, to, die });
  if (to !== 'off' && !blockIsLegal(next, color)) return null;
  return { from, to, die, next };
}

function applyStep(pos, color, step) {
  const n = clonePos(pos);
  const src = n.points[step.from];
  if (posOf(color, step.from) === 1) n.headMoves++;
  src.count--;
  if (src.count === 0) src.color = null;
  if (step.to === 'off') n.off[color]++;
  else {
    n.points[step.to].color = color;
    n.points[step.to].count++;
  }
  const k = n.remaining.indexOf(step.die);
  n.remaining.splice(k, 1);
  return n;
}

function singleSteps(pos, color, limit) {
  const res = [];
  const dice = [...new Set(pos.remaining)];
  for (const d of dice) {
    for (let i = 0; i < 24; i++) {
      const st = tryStep(pos, color, i, d, limit);
      if (st) res.push(st);
    }
  }
  return res;
}

// Максимальное число кубиков, которое можно использовать из позиции
function maxDepth(pos, color, limit, memo) {
  if (pos.remaining.length === 0) return 0;
  const key = JSON.stringify([pos.points, pos.off, pos.remaining, pos.headMoves]);
  if (memo.has(key)) return memo.get(key);
  let best = 0;
  for (const st of singleSteps(pos, color, limit)) {
    best = Math.max(best, 1 + maxDepth(st.next, color, limit, memo));
    if (best === pos.remaining.length) break;
  }
  memo.set(key, best);
  return best;
}

// Разрешённые сейчас шаги с учётом обязанности использовать максимум кубиков
function legalSteps(s) {
  if (s.phase !== 'move') return [];
  const color = s.turn;
  const limit = headLimit(s, color);
  const pos = clonePos(s);
  const memo = new Map();
  const steps = singleSteps(pos, color, limit);
  if (steps.length === 0) return [];
  const scored = steps.map((st) => ({ st, depth: 1 + maxDepth(st.next, color, limit, memo) }));
  const best = Math.max(...scored.map((x) => x.depth));
  let ok = scored.filter((x) => x.depth === best).map((x) => x.st);
  // Если можно сыграть только один кубик из двух разных — обязан сыграть больший
  if (best === 1 && pos.remaining.length === 2 && pos.remaining[0] !== pos.remaining[1]) {
    const big = Math.max(...pos.remaining);
    if (ok.some((st) => st.die === big)) ok = ok.filter((st) => st.die === big);
  }
  return ok.map(({ from, to, die }) => ({ from, to, die }));
}

// ---- Действия игроков ----

function startGame(s) {
  // Розыгрыш первого хода: у кого больше на одном кубике, тот начинает
  let w, b;
  do { w = rollDie(); b = rollDie(); } while (w === b);
  s.startRoll = { w, b };
  s.turn = w > b ? 'w' : 'b';
  s.phase = 'roll';
}

const SKINS = ['white', 'black', 'putin', 'trump', 'ldpr', 'new1', 'luka'];

// Выбор фишек перед партией
function startSkins(s) {
  s.phase = 'skins';
  s.turn = null;
  s.skins = { w: null, b: null };
  s.skinPick = { w: null, b: null };
  s.banned = { w: [], b: [] };
  s.duel = null;
  s.duelResult = null;
  s.opening = { w: null, b: null };
  s.openingTie = null;
}

function pickSkin(s, color, skin) {
  if (s.phase !== 'skins') return 'Фишки уже выбраны';
  if (!SKINS.includes(skin)) return 'Нет таких фишек';
  if (s.duel) return 'Сначала решите спор броском кубика';
  if (s.skins[color]) return 'Вы уже выбрали фишки';
  if (s.banned[color].includes(skin)) return 'Эти фишки достались сопернику';
  const o = OTHER[color];
  s.skinPick[color] = skin;
  if (s.skins[o]) {
    if (s.skins[o] === skin) return 'Эти фишки уже у соперника';
    s.skins[color] = skin;
  } else if (s.skinPick[o]) {
    if (s.skinPick[o] === skin) {
      // одинаковый выбор — спор решают кости
      s.duel = { skin };
      s.opening = { w: null, b: null };
      s.openingTie = null;
      s.duelResult = null;
      return null;
    }
    s.skins = { w: s.skinPick.w, b: s.skinPick.b };
  }
  if (s.skins.w && s.skins.b) startOpening(s);
  return null;
}

// Розыгрыш первого хода: каждый бросает свой кубик, у кого больше — тот начинает
function startOpening(s) {
  s.phase = 'opening';
  s.turn = null;
  s.opening = { w: null, b: null };
  s.openingTie = null;
}

function openingRoll(s, color, forced) {
  if (s.opening[color] !== null) return 'Вы уже бросили, ждём соперника';
  const v = forced || rollDie();
  s.opening[color] = v;
  s.openLast = { color, value: v };
  s.openSeq++;
  const { w, b } = s.opening;
  if (w !== null && b !== null) {
    if (w === b) {
      s.openingTie = { w, b };
      s.opening = { w: null, b: null };
    } else if (s.phase === 'skins' && s.duel) {
      // спор за фишки решён
      const winner = w > b ? 'w' : 'b', loser = OTHER[winner];
      const skin = s.duel.skin;
      s.skins[winner] = skin;
      s.skinPick[loser] = null;
      s.banned[loser].push(skin);
      s.duelResult = { skin, winner, w, b, seq: s.openSeq };
      s.duel = null;
      s.opening = { w: null, b: null };
      s.openingTie = null;
    } else {
      s.openingTie = null;
      s.startRoll = { w, b };
      s.turn = w > b ? 'w' : 'b';
      s.phase = 'roll';
    }
  }
  return null;
}

// Шанс дубля. Обычно честные 1/6. Если дубля давно не было (5 бросков подряд и больше),
// шанс понемногу растёт: +3,5% за каждый следующий бросок, но не больше 35%.
const DOUBLE_BASE = 1 / 6;
function doubleChance(misses) {
  if (misses < 5) return DOUBLE_BASE;
  return Math.min(0.35, DOUBLE_BASE + 0.035 * (misses - 4));
}
function rollPair(misses) {
  if (crypto.randomInt(0, 1_000_000) / 1_000_000 < doubleChance(misses)) {
    const v = rollDie();
    return [v, v];
  }
  const a = rollDie();
  let b = crypto.randomInt(1, 6); // одно из пяти других значений
  if (b >= a) b++;
  return [a, b];
}

function roll(s, color, forced) {
  if (s.phase === 'opening' || (s.phase === 'skins' && s.duel)) return openingRoll(s, color, forced && forced[0]);
  if (s.phase !== 'roll' || s.turn !== color) return 'Сейчас не ваш бросок';
  if (!s.noDouble) s.noDouble = { w: 0, b: 0 };
  const d = forced || rollPair(s.noDouble[color]);
  s.noDouble[color] = d[0] === d[1] ? 0 : s.noDouble[color] + 1;
  s.dice = d;
  s.remaining = d[0] === d[1] ? [d[0], d[0], d[0], d[0]] : [d[0], d[1]];
  s.headMoves = 0;
  s.phase = 'move';
  s.lastMove = [];
  s.history = [];
  s.rollSeq++;
  s.rolledBy = color;
  s.passed = false;
  s.lostDice = [];
  if (legalSteps(s).length === 0) {
    s.passed = true;
    finishTurn(s, color);
  }
  return null;
}

// Передать ход сопернику (кубики и последний ход остаются на экране)
function finishTurn(s, color) {
  s.lostDice = [...s.remaining]; // кубики, которые некуда было сыграть
  s.firstTurn[color] = false;
  s.turn = OTHER[color];
  s.phase = 'roll';
  s.remaining = [];
  s.history = [];
}

function move(s, color, from, to) {
  if (s.phase !== 'move' || s.turn !== color) return 'Сейчас не ваш ход';
  const candidates = legalSteps(s).filter((st) => st.from === from && st.to === to);
  if (candidates.length === 0) return 'Так ходить нельзя';
  candidates.sort((a, b) => a.die - b.die);
  const n = applyStep(clonePos(s), color, candidates[0]);
  Object.assign(s, n);
  s.moveSeq++;
  s.lastMove.push({ from, to, seq: s.moveSeq });
  if (s.off[color] === 15) {
    s.winner = color;
    s.mars = s.off[OTHER[color]] === 0;
    s.phase = 'over';
  }
  return null;
}

function cloneGame(s) {
  return JSON.parse(JSON.stringify(s));
}

// Все клетки, куда можно дойти одной шашкой за один или несколько кубиков подряд
// (например, при 3 и 5 — сразу на 8). Каждый промежуточный шаг должен быть разрешён.
function legalTargets(s) {
  if (s.phase !== 'move') return [];
  const found = new Map();
  function dfs(state, origin, at, path, dice) {
    for (const st of legalSteps(state)) {
      if (st.from !== at) continue;
      const nextPath = [...path, { from: st.from, to: st.to }];
      const nextDice = [...dice, st.die];
      const key = origin + '|' + st.to;
      const prev = found.get(key);
      if (!prev || prev.path.length > nextPath.length) {
        found.set(key, { from: origin, to: st.to, dice: nextDice, path: nextPath });
      }
      if (st.to === 'off') continue;
      const n = cloneGame(state);
      move(n, n.turn, st.from, st.to);
      if (n.phase === 'move') dfs(n, origin, st.to, nextPath, nextDice);
    }
  }
  const origins = [...new Set(legalSteps(s).map((st) => st.from))];
  for (const o of origins) dfs(s, o, o, [], []);
  return [...found.values()];
}

// Ход с выбором любой доступной клетки: одиночный шаг или цепочка кубиков
function moveTo(s, color, from, to) {
  if (s.phase !== 'move' || s.turn !== color) return 'Сейчас не ваш ход';
  let path;
  if (legalSteps(s).some((st) => st.from === from && st.to === to)) path = [{ from, to }];
  else {
    const t = legalTargets(s).find((x) => x.from === from && x.to === to);
    if (!t) return 'Так ходить нельзя';
    path = t.path;
  }
  s.history.push({ pos: clonePos(s), lastMove: s.lastMove.map((m) => ({ ...m })) });
  for (const step of path) {
    const err = move(s, color, step.from, step.to);
    if (err) return err;
  }
  // Все кубики сыграны (или ходить больше некуда) — ход завершается сам
  if (s.phase === 'move' && legalSteps(s).length === 0) finishTurn(s, color);
  return null;
}

// Отменить последнее действие (пока ход не завершён)
function undo(s, color) {
  if (s.phase !== 'move' || s.turn !== color || !s.history.length) return 'Нечего отменять';
  const h = s.history.pop();
  Object.assign(s, clonePos(h.pos));
  s.lastMove = h.lastMove;
  return null;
}

function endTurn(s, color) {
  if (s.phase !== 'move' || s.turn !== color) return 'Сейчас не ваш ход';
  if (legalSteps(s).length > 0) return 'Нужно сыграть все возможные кубики';
  finishTurn(s, color);
  return null;
}

// Состояние для отправки клиентам
function publicState(s) {
  return {
    points: s.points,
    off: s.off,
    turn: s.turn,
    phase: s.phase,
    dice: s.dice,
    remaining: s.remaining,
    startRoll: s.startRoll,
    winner: s.winner,
    mars: s.mars,
    lastMove: s.lastMove,
    gameId: s.gameId,
    canUndo: s.phase === 'move' && s.history.length > 0,
    moveSeq: s.moveSeq,
    rollSeq: s.rollSeq,
    rolledBy: s.rolledBy,
    passed: s.passed,
    lostDice: s.lostDice,
    opening: s.opening,
    openingTie: s.openingTie,
    openLast: s.openLast,
    openSeq: s.openSeq,
    skins: s.skins,
    skinPick: s.skinPick,
    banned: s.banned,
    duel: s.duel,
    duelResult: s.duelResult,
    legal: legalSteps(s),
    targets: legalTargets(s).map(({ from, to, dice, path }) => ({ from, to, dice, path })),
  };
}

module.exports = {
  OTHER, SKINS, posOf, idxOf, newGame, startGame, startSkins, pickSkin, startOpening, roll, move, moveTo, undo, endTurn,
  legalSteps, legalTargets, publicState, blockIsLegal, doubleChance, rollPair,
};
