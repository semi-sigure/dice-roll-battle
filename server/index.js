// ダイスロール・バトル — 対戦サーバー
// 画面のファイルを配信しつつ、WebSocket(/ws)で部屋と試合を管理する。盤面の判定はすべてサーバーで行う。

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Board, vsRegions, VS_W, VS_D } from '../src/shared/field.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 8080;
const TICK = 1 / 30; // 判定は1秒に30回
const SNAP_EVERY = 2; // 状態の送信は1秒に15回
const WINS_TO_TAKE = 2;
const MAX_PLAYERS = 4;
const COUNTDOWN = 3;
const ROUND_END_WAIT = 4;

// ---------- 画面のファイル配信 ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json' };
const PUBLIC = ['index.html', 'src/'];

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/healthz') { res.writeHead(200); res.end('ok'); return; }
  let rel = url === '/' ? 'index.html' : url.replace(/^\/+/, '');
  if (!PUBLIC.some((p) => rel === p || rel.startsWith(p))) { res.writeHead(404); res.end('not found'); return; }
  const file = path.resolve(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------- 部屋 ----------
const rooms = new Map();
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 紛らわしい I O 0 1 は使わない

function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
}

function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function broadcast(room, msg) { const s = JSON.stringify(msg); for (const m of room.members) if (m.ws.readyState === 1) m.ws.send(s); }

function lobbyInfo(room) {
  return {
    t: 'lobby', code: room.code, phase: room.phase,
    players: room.members.map((m) => ({ id: m.id, name: m.name, slot: m.slot, wins: m.wins, host: m.id === room.hostId })),
  };
}

function cleanName(s, fallback) {
  const n = String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 10);
  return n || fallback;
}

let nextMemberId = 1;

function join(ws, room, name) {
  if (room.members.length >= MAX_PLAYERS) return send(ws, { t: 'error', msg: 'この部屋は満員です(4人まで)' });
  if (room.phase !== 'lobby' && room.phase !== 'matchEnd') return send(ws, { t: 'error', msg: 'この部屋は対戦中です。終わるまで待ってください' });
  const member = { id: nextMemberId++, ws, name: cleanName(name, `プレイヤー${room.members.length + 1}`), slot: room.members.length, wins: 0 };
  room.members.push(member);
  if (!room.hostId) room.hostId = member.id;
  ws.member = member;
  ws.room = room;
  send(ws, { t: 'joined', code: room.code, you: member.id });
  broadcast(room, lobbyInfo(room));
}

function leave(ws) {
  const room = ws.room;
  if (!room) return;
  const m = ws.member;
  room.members = room.members.filter((x) => x !== m);
  ws.room = null;
  if (room.members.length === 0) { stopRoom(room); rooms.delete(room.code); return; }
  if (room.hostId === m.id) room.hostId = room.members[0].id;
  if (room.board && room.phase !== 'lobby' && room.phase !== 'matchEnd') {
    // 対戦中に抜けたら脱落扱い
    const p = room.board.players[m.slot];
    if (p && p.alive) { p.alive = false; room.board.events.push({ type: 'out', player: m.slot, left: true }); }
    room.leftSlots.add(m.slot);
  } else {
    room.members.forEach((x, i) => { x.slot = i; });
  }
  broadcast(room, lobbyInfo(room));
}

function stopRoom(room) { if (room.timer) clearInterval(room.timer); room.timer = null; }

function startMatch(room) {
  for (const m of room.members) m.wins = 0;
  room.members.forEach((m, i) => { m.slot = i; });
  room.round = 0;
  startRound(room);
}

function startRound(room) {
  room.round++;
  room.leftSlots = new Set();
  room.members.forEach((m, i) => { m.slot = i; m.held = null; m.queued = null; });
  room.slotCount = room.members.length;
  room.board = new Board({ seed: (Math.random() * 2 ** 32) >>> 0, width: VS_W * 2, depth: room.slotCount > 2 ? VS_D * 2 : VS_D, regions: vsRegions(room.slotCount), initialDice: 8 });
  room.phase = 'countdown';
  room.countdown = COUNTDOWN;
  room.tickCount = 0;
  broadcast(room, {
    t: 'round', round: room.round,
    players: room.members.map((m) => ({ id: m.id, name: m.name, slot: m.slot, wins: m.wins })),
  });
  broadcast(room, { t: 'snap', s: room.board.snapshot(), countdown: room.countdown });
  stopRoom(room);
  room.timer = setInterval(() => tick(room), TICK * 1000);
}

function tick(room) {
  const b = room.board;
  room.tickCount++;
  if (room.phase === 'countdown') {
    room.countdown -= TICK;
    if (room.countdown <= 0) { room.phase = 'playing'; broadcast(room, { t: 'go' }); }
  } else if (room.phase === 'playing') {
    // 押している方向に動かす(押した瞬間の入力は離しても1回は動く)
    for (const m of room.members) {
      const p = b.players[m.slot];
      if (!p || !p.alive) continue;
      const dir = m.queued || m.held;
      if (dir && b.canAct(m.slot)) { b.move(m.slot, dir); m.queued = null; }
    }
    b.update(TICK);
    const alive = b.players.filter((p) => p.alive);
    if (alive.length <= 1) endRound(room, alive[0]?.idx ?? -1);
  } else if (room.phase === 'roundEnd') {
    room.wait -= TICK;
    b.update(TICK); // 演出の続き
    if (room.wait <= 0) {
      if (room.members.length < 2) { toLobby(room); return; }
      startRound(room);
      return;
    }
  }
  if (b.events.length) { broadcast(room, { t: 'events', list: b.events }); b.events = []; }
  if (room.tickCount % SNAP_EVERY === 0 && room.board === b) broadcast(room, { t: 'snap', s: b.snapshot(), countdown: room.phase === 'countdown' ? room.countdown : 0 });
}

function endRound(room, winnerSlot) {
  const winner = room.members.find((m) => m.slot === winnerSlot && !room.leftSlots.has(m.slot));
  if (winner) winner.wins++;
  const champion = room.members.find((m) => m.wins >= WINS_TO_TAKE);
  const result = {
    t: 'roundEnd', winner: winner ? winner.id : null, round: room.round,
    players: room.members.map((m) => ({ id: m.id, name: m.name, slot: m.slot, wins: m.wins, score: room.board.players[m.slot]?.score ?? 0 })),
  };
  if (champion || room.members.length < 2) {
    room.phase = 'matchEnd';
    stopRoom(room);
    broadcast(room, { ...result, t: 'matchEnd', champion: champion ? champion.id : null });
    room.members.forEach((m, i) => { m.slot = i; });
    broadcast(room, lobbyInfo(room));
  } else {
    room.phase = 'roundEnd';
    room.wait = ROUND_END_WAIT;
    broadcast(room, result);
  }
}

function toLobby(room) {
  stopRoom(room);
  room.phase = 'lobby';
  room.members.forEach((m, i) => { m.slot = i; });
  broadcast(room, lobbyInfo(room));
}

// ---------- 通信 ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const DIRS = new Set(['N', 'S', 'E', 'W']);

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const room = ws.room;
    switch (msg.t) {
      case 'create': {
        if (room) leave(ws);
        const code = newCode();
        const r = { code, members: [], hostId: null, phase: 'lobby', board: null, timer: null, leftSlots: new Set() };
        rooms.set(code, r);
        join(ws, r, msg.name);
        break;
      }
      case 'join': {
        if (room) leave(ws);
        const r = rooms.get(String(msg.code || '').toUpperCase().trim());
        if (!r) return send(ws, { t: 'error', msg: 'その部屋は見つかりません。コードを確かめてください' });
        join(ws, r, msg.name);
        break;
      }
      case 'leave': leave(ws); break;
      case 'start': {
        if (!room || room.hostId !== ws.member.id) return;
        if (room.phase !== 'lobby' && room.phase !== 'matchEnd') return;
        if (room.members.length < 2) return send(ws, { t: 'error', msg: '2人以上そろったら始められます' });
        startMatch(room);
        break;
      }
      case 'hold': {
        if (!room || !ws.member) return;
        const d = DIRS.has(msg.d) ? msg.d : null;
        ws.member.held = d;
        if (d) ws.member.queued = d;
        break;
      }
      case 'ping': send(ws, { t: 'pong', c: msg.c }); break;
      case 'debugOut': {
        // テスト用(環境変数 DEBUG=1 のときだけ): 指定したプレイヤーを脱落させる
        if (process.env.DEBUG !== '1' || !room?.board) return;
        const p = room.board.players[msg.slot];
        if (p) p.alive = false;
        break;
      }
    }
  });
  ws.on('close', () => leave(ws));
});

// 切れた接続の掃除
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 15000);

server.listen(PORT, () => console.log(`ダイスロール・バトル サーバー起動: http://localhost:${PORT}`));
