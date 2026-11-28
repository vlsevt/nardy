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
