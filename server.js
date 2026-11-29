const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const game = require('./game');

const PORT = process.env.PORT || 3000;
const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.send('ok'));

const server = http.createServer(app);
const io = new Server(server);

// Комнаты хранятся в памяти: code → room
const rooms = new Map();

function getRoom(code) {
  let room = rooms.get(code);
  if (!room) {
    room = {
      code,
      seats: { w: null, b: null }, // { token, name, online }
      game: game.newGame(),
      score: { w: 0, b: 0 },
      rematch: { w: false, b: false },
      chat: [],
      touched: Date.now(),
    };
    rooms.set(code, room);
  }
  room.touched = Date.now();
  return room;
}

function seatOf(room, token) {
  if (room.seats.w && room.seats.w.token === token) return 'w';
  if (room.seats.b && room.seats.b.token === token) return 'b';
  return null;
}

function broadcast(room) {
  const seats = {};
  for (const c of ['w', 'b']) {
    const s = room.seats[c];
    seats[c] = s ? { name: s.name, online: s.online } : null;
  }
  io.to(room.code).emit('state', {
    room: room.code,
    seats,
    score: room.score,
    rematch: room.rematch,
    game: game.publicState(room.game),
  });
}

// «Белые» всегда играют белыми, «Чёрные» — чёрными. Если выбор фишек этому противоречит,
// игроки меняются сторонами (до начала розыгрыша первого хода)
function fixSides(room) {
  const g = room.game;
  if (g.phase !== 'opening' || g.sidesFixed) return;
  g.sidesFixed = true;
  if (g.skins.w !== 'black' && g.skins.b !== 'white') return;
  const sw = (o) => { const t = o.w; o.w = o.b; o.b = t; };
  sw(room.seats); sw(g.skins); sw(g.skinPick); sw(g.banned); sw(room.score); sw(room.rematch);
  // сообщаем каждому подключённому его новую сторону
  for (const id of io.sockets.adapter.rooms.get(room.code) || []) {
    const sock = io.sockets.sockets.get(id);
    const t = sock && sock.data.token;
    const color = room.seats.w && room.seats.w.token === t ? 'w' : room.seats.b && room.seats.b.token === t ? 'b' : null;
    if (sock) sock.emit('seat', { color });
  }
}

function clean(str, max) {
  return String(str || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
}

io.on('connection', (socket) => {
  let room = null;
  let token = null;

  socket.on('join', ({ code, token: t, name }) => {
    code = clean(code, 12).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) return socket.emit('fail', 'Неверный код комнаты');
    token = clean(t, 64) || crypto.randomUUID();
    name = clean(name, 20) || 'Игрок';
    socket.data.token = token;
    room = getRoom(code);
    socket.join(code);

    let color = seatOf(room, token);
    if (!color) {
      if (!room.seats.w) color = 'w';
      else if (!room.seats.b) color = 'b';
    }
    if (color) {
      room.seats[color] = { token, name, online: true };
      if (room.seats.w && room.seats.b && room.game.phase === 'start') game.startSkins(room.game);
    }
    socket.emit('joined', { color, token, chat: room.chat });
    broadcast(room);
  });

  function act(fn) {
    if (!room) return;
    const color = seatOf(room, token);
    if (!color) return socket.emit('fail', 'Вы зритель');
    const err = fn(color);
    if (err) socket.emit('fail', err);
    // NARDY_TEST_ENDGAME=1 — только для локальной проверки: партия сразу у финиша
    if (process.env.NARDY_TEST_ENDGAME && room.game.phase === 'roll' && !room.game._endgame) {
      const g = room.game;
      g._endgame = true;
      g.points = g.points.map(() => ({ color: null, count: 0 }));
      g.points[23] = { color: 'w', count: 1 };
      g.points[11] = { color: 'b', count: 1 };
      g.off = { w: 14, b: 14 };
    }
    room.touched = Date.now();
    broadcast(room);
  }

  // NARDY_TEST_DICE=6,6 — только для локальной проверки (на сервере не задаётся)
  const testDice = process.env.NARDY_TEST_DICE ? process.env.NARDY_TEST_DICE.split(',').map(Number) : null;
  socket.on('roll', () => act((c) => game.roll(room.game, c, room.game.phase === 'opening' ? null : testDice)));
  socket.on('skin', (skin) => act((c) => {
    const err = game.pickSkin(room.game, c, String(skin));
    if (!err) fixSides(room);
    return err;
  }));
  socket.on('move', ({ from, to }) => act((c) => game.moveTo(room.game, c, from, to)));
  socket.on('undo', () => act((c) => game.undo(room.game, c)));
  socket.on('endTurn', () => act((c) => game.endTurn(room.game, c)));

  socket.on('rematch', () => act((c) => {
    const g = room.game;
    if (g.phase !== 'over') return 'Партия ещё идёт';
    room.rematch[c] = true;
    if (room.rematch.w && room.rematch.b) {
      room.score[g.winner] += g.mars ? 2 : 1;
      room.game = game.newGame();
      room.rematch = { w: false, b: false };
      game.startSkins(room.game); // в новой партии фишки выбираются заново
    }
    return null;
  }));

  socket.on('chat', (text) => {
    if (!room) return;
    const color = seatOf(room, token);
    const msg = { name: color ? room.seats[color].name : 'Зритель', color, text: clean(text, 300) };
    if (!msg.text) return;
    room.chat.push(msg);
    if (room.chat.length > 50) room.chat.shift();
    io.to(room.code).emit('chat', msg);
  });

  socket.on('disconnect', () => {
    if (!room) return;
    const color = seatOf(room, token);
    if (color) {
      // Онлайн, если у этого игрока остались другие открытые вкладки
      const still = [...(io.sockets.adapter.rooms.get(room.code) || [])]
        .some((id) => id !== socket.id && io.sockets.sockets.get(id)?.data.token === token);
      room.seats[color].online = still;
      broadcast(room);
    }
  });

});

// Удаляем комнаты, где никто не играл 12 часов
setInterval(() => {
  const limit = Date.now() - 12 * 3600 * 1000;
  for (const [code, room] of rooms) if (room.touched < limit) rooms.delete(code);
}, 3600 * 1000);

server.listen(PORT, () => console.log(`Нарды запущены: http://localhost:${PORT}`));
