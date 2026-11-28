const test = require('node:test');
const assert = require('node:assert');
const g = require('../game');

function count(s, c) {
  return s.points.reduce((n, p) => n + (p.color === c ? p.count : 0), 0) + s.off[c];
}

test('начальная расстановка', () => {
  const s = g.newGame();
  assert.equal(s.points[0].color, 'w');
  assert.equal(s.points[12].color, 'b');
  assert.equal(count(s, 'w'), 15);
  assert.equal(count(s, 'b'), 15);
});

test('с головы — одна шашка за ход', () => {
  const s = g.newGame();
  s.turn = 'w'; s.phase = 'roll';
  g.roll(s, 'w', [5, 2]);
  assert.equal(g.move(s, 'w', 0, 5), null);
  // вторая шашка с головы нельзя, только продолжать первой
  assert.ok(g.legalSteps(s).every((st) => st.from !== 0));
  assert.equal(g.move(s, 'w', 5, 7), null);
});

test('первый ход 6-6: две шашки с головы', () => {
  const s = g.newGame();
  s.turn = 'w'; s.phase = 'roll';
  g.roll(s, 'w', [6, 6]);
  assert.equal(g.move(s, 'w', 0, 6), null);
  assert.equal(g.move(s, 'w', 0, 6), null);
  assert.equal(s.points[6].count, 2);
  assert.deepEqual(g.legalSteps(s), []); // 12-й пункт занят головой чёрных
  assert.equal(g.endTurn(s, 'w'), null);
});

test('нельзя вставать на шашку соперника', () => {
  const s = g.newGame();
  s.turn = 'w'; s.phase = 'roll';
  g.roll(s, 'w', [6, 6]);
  g.move(s, 'w', 0, 6);
  assert.notEqual(g.move(s, 'w', 6, 12), null);
});

test('случайные партии доигрываются без нарушений', () => {
  for (let game = 0; game < 200; game++) {
    const s = g.newGame();
    g.startGame(s);
    let turns = 0;
    while (s.phase !== 'over' && turns < 2000) {
      const c = s.turn;
      g.roll(s, c);
      let legal;
      while (s.phase === 'move' && (legal = g.legalSteps(s)).length) {
        const st = legal[Math.floor(Math.random() * legal.length)];
        assert.equal(g.move(s, c, st.from, st.to), null);
        for (const p of s.points) assert.ok(p.count >= 0 && (p.count === 0) === (p.color === null));
        assert.equal(count(s, 'w'), 15);
        assert.equal(count(s, 'b'), 15);
        assert.ok(g.blockIsLegal(s, c));
      }
      if (s.phase === 'move') assert.equal(g.endTurn(s, c), null);
      turns++;
    }
    assert.equal(s.phase, 'over', 'партия должна закончиться');
    assert.equal(s.off[s.winner], 15);
  }
});

test('3 и 5: одной шашкой сразу на 8', () => {
  const s = g.newGame();
  s.turn = 'w'; s.phase = 'roll';
  g.roll(s, 'w', [3, 5]);
  const t = g.legalTargets(s).find((x) => x.from === 0 && x.to === 8);
  assert.ok(t, 'цель 8 должна быть доступна');
  assert.equal(g.moveTo(s, 'w', 0, 8), null);
  assert.equal(s.points[8].count, 1);
  assert.equal(s.remaining.length, 0);
});

test('дубль 2-2: шашка может пройти 2, 4, 6, 8', () => {
  const s = g.newGame();
  s.turn = 'w'; s.phase = 'roll';
  g.roll(s, 'w', [2, 2]);
  const tos = g.legalTargets(s).filter((x) => x.from === 0).map((x) => x.to).sort((a, b) => a - b);
  assert.deepEqual(tos, [2, 4, 6, 8]);
});

test('цепочка не проходит через занятый соперником пункт', () => {
  const s = g.newGame();
  // чёрная шашка на пункте 3 (индекс), белые с головы: 3 занят, значит 3+... только через 5
  s.points[12].count = 14; s.points[3] = { color: 'b', count: 1 };
  s.turn = 'w'; s.phase = 'roll'; s.firstTurn.w = false;
  g.roll(s, 'w', [3, 5]);
  const t = g.legalTargets(s).find((x) => x.from === 0 && x.to === 8);
  assert.ok(t);
  assert.deepEqual(t.path.map((p) => p.to), [5, 8]);
});

test('производительность подсказок на дублях', () => {
  for (let i = 0; i < 30; i++) {
    const s = g.newGame(); g.startGame(s);
    // немного поиграть случайно, потом замерить
    for (let k = 0; k < 20 && s.phase !== 'over'; k++) {
      const c = s.turn; g.roll(s, c); let l;
      while (s.phase === 'move' && (l = g.legalSteps(s)).length) { const st = l[Math.floor(Math.random() * l.length)]; g.move(s, c, st.from, st.to); }
      if (s.phase === 'move') g.endTurn(s, c);
    }
    if (s.phase !== 'roll') continue;
    g.roll(s, s.turn, [1, 1]);
    const t0 = Date.now(); g.legalTargets(s); assert.ok(Date.now() - t0 < 1500, 'слишком медленно: ' + (Date.now() - t0));
  }
});

test('после 5 и 3 ход завершается сам, до этого можно отменить шаг', () => {
  const s = g.newGame();
  s.turn = 'w'; s.phase = 'roll';
  g.roll(s, 'w', [5, 3]);
  assert.equal(g.moveTo(s, 'w', 0, 5), null);
  assert.equal(s.phase, 'move');
  assert.equal(g.undo(s, 'w'), null);
  assert.equal(s.points[0].count, 15);
  assert.equal(s.remaining.length, 2);
  assert.equal(g.moveTo(s, 'w', 0, 5), null);
  assert.equal(g.moveTo(s, 'w', 5, 8), null);
  assert.equal(s.turn, 'b');
  assert.equal(s.phase, 'roll');
  assert.notEqual(g.undo(s, 'w'), null, 'после завершения отменять нельзя');
});

test('ход на сумму отменяется целиком', () => {
  const s = g.newGame();
  s.turn = 'w'; s.phase = 'roll';
  g.roll(s, 'w', [2, 2]);
  assert.equal(g.moveTo(s, 'w', 0, 4), null);
  assert.equal(s.lastMove.length, 2);
  assert.equal(g.undo(s, 'w'), null);
  assert.equal(s.points[0].count, 15);
  assert.equal(s.remaining.length, 4);
});

test('сгоревшие кубики запоминаются (первый ход 6-6)', () => {
  const s = g.newGame();
  s.turn = 'w'; s.phase = 'roll';
  g.roll(s, 'w', [6, 6]);
  g.moveTo(s, 'w', 0, 6);
  g.moveTo(s, 'w', 0, 6);
  assert.equal(s.turn, 'b');
  assert.deepEqual(s.lostDice, [6, 6]);
  g.roll(s, 'b', [1, 2]);
  assert.deepEqual(s.lostDice, []);
});

test('розыгрыш первого хода: каждый бросает свой кубик', () => {
  const s = g.newGame();
  g.startOpening(s);
  assert.equal(s.phase, 'opening');
  assert.equal(g.roll(s, 'w', [3]), null);
  assert.notEqual(g.roll(s, 'w', [4]), null, 'второй раз бросать нельзя');
  assert.equal(g.roll(s, 'b', [3]), null); // ничья
  assert.deepEqual(s.openingTie, { w: 3, b: 3 });
  assert.equal(s.phase, 'opening');
  assert.deepEqual(s.opening, { w: null, b: null });
  g.roll(s, 'b', [6]); g.roll(s, 'w', [2]);
  assert.equal(s.phase, 'roll');
  assert.equal(s.turn, 'b');
  assert.deepEqual(s.startRoll, { w: 2, b: 6 });
});

test('выбор фишек: разные — сразу к розыгрышу', () => {
  const s = g.newGame(); g.startSkins(s);
  assert.equal(g.pickSkin(s, 'w', 'putin'), null);
  assert.equal(g.pickSkin(s, 'w', 'trump'), null, 'пока соперник не выбрал, можно передумать');
  assert.equal(g.pickSkin(s, 'b', 'white'), null);
  assert.deepEqual(s.skins, { w: 'trump', b: 'white' });
  assert.equal(s.phase, 'opening');
});

test('выбор фишек: одинаковые — спор костями, проигравший выбирает другие', () => {
  const s = g.newGame(); g.startSkins(s);
  g.pickSkin(s, 'w', 'putin');
  g.pickSkin(s, 'b', 'putin');
  assert.deepEqual(s.duel, { skin: 'putin' });
  assert.notEqual(g.pickSkin(s, 'b', 'trump'), null, 'во время спора менять нельзя');
  g.roll(s, 'w', [2]); g.roll(s, 'b', [2]); // ничья — перебросить
  assert.ok(s.duel);
  g.roll(s, 'w', [3]); g.roll(s, 'b', [5]);
  assert.equal(s.duel, null);
  assert.equal(s.skins.b, 'putin');
  assert.equal(s.duelResult.winner, 'b');
  assert.notEqual(g.pickSkin(s, 'w', 'putin'), null, 'проигравшему эти фишки недоступны');
  assert.equal(g.pickSkin(s, 'w', 'black'), null);
  assert.deepEqual(s.skins, { w: 'black', b: 'putin' });
  assert.equal(s.phase, 'opening');
});

test('забор через старт соперника разрешён, если у соперника есть шашки впереди', () => {
  // позиция из реальной партии: белые 8–12, ход 1-1, шашкой с пункта 9 на 13 (1+1+1+1)
  const s = g.newGame(); s.phase = 'roll'; s.turn = 'w'; s.firstTurn = { w: false, b: false };
  s.points = s.points.map(() => ({ color: null, count: 0 }));
  const set = (i, c, n) => { s.points[i] = { color: c, count: n }; };
  set(5, 'b', 3); set(6, 'b', 2); set(7, 'b', 1); set(8, 'w', 3); set(9, 'w', 3); set(10, 'w', 2); set(11, 'w', 2); set(12, 'w', 4);
  [15, 16, 17, 18, 20, 22, 23].forEach((i) => set(i, 'b', 1)); set(19, 'b', 2); set(21, 'w', 1);
  g.roll(s, 'w', [1, 1]);
  assert.ok(g.legalTargets(s).some((t) => t.from === 9 && t.to === 13), 'должен быть ход на 1+1+1+1');
});

test('обычный забор из 6 без шашек соперника впереди запрещён', () => {
  const s = g.newGame(); s.phase = 'roll'; s.turn = 'w'; s.firstTurn = { w: false, b: false };
  s.points = s.points.map(() => ({ color: null, count: 0 }));
  const set = (i, c, n) => { s.points[i] = { color: c, count: n }; };
  set(0, 'w', 10); [1, 2, 3, 4, 5].forEach((i) => set(i, 'w', 1)); // белые на пунктах 2–6
  set(12, 'b', 15); // все чёрные на голове — позади будущего забора
  g.roll(s, 'w', [6, 5]);
  assert.ok(!g.legalSteps(s).some((st) => st.from === 0 && st.to === 6), 'нельзя закрыть шестой пункт подряд');
  s.points[12].count = 14; s.points[8] = { color: 'b', count: 1 }; // одна чёрная шашка впереди забора
  assert.ok(g.legalSteps(s).some((st) => st.from === 0 && st.to === 6), 'с шашкой соперника впереди — можно');
});

test('шанс дубля: обычно 1/6, после серии без дублей слегка растёт', () => {
  assert.equal(g.doubleChance(0), 1 / 6);
  assert.equal(g.doubleChance(4), 1 / 6);
  assert.ok(g.doubleChance(5) > 1 / 6 && g.doubleChance(5) < 0.21);
  assert.equal(g.doubleChance(30), 0.35);
  // распределение: при обычном шансе дубли ~1/6, все пары встречаются
  let dbl = 0; const N = 60000; const seen = new Set();
  for (let i = 0; i < N; i++) { const [a, b] = g.rollPair(0); seen.add(a + '' + b); if (a === b) dbl++; }
  assert.ok(Math.abs(dbl / N - 1 / 6) < 0.01, 'доля дублей ' + dbl / N);
  assert.equal(seen.size, 36);
  // сброс счётчика после дубля
  const s = g.newGame(); s.phase = 'roll'; s.turn = 'w';
  g.roll(s, 'w', [3, 4]); assert.equal(s.noDouble.w, 1);
});
