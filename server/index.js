// ダイスロール・バトル — 対戦サーバー
// いつもの4人で遊ぶ部屋が1つだけある。画面のファイルを配信しつつ、WebSocket(/ws)で試合を管理する。
// 盤面の判定はすべてサーバーで行う。

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Board, vsRegions, vsSize, TYPES, TYPE_KEYS } from '../src/shared/field.js';
import { MEMBERS, memberById } from '../src/shared/members.js';
import { Cpu, CPU_LEVELS } from '../src/shared/cpu.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 8080;
const TICK = 1 / 30; // 判定は1秒に30回
const SNAP_EVERY = 2; // 状態の送信は1秒に15回
const WINS_TO_TAKE = 2;
const COUNTDOWN = 3;
const ROUND_END_WAIT = 4;

// ---------- 画面のファイル配信 ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json' };
const PUBLIC = ['index.html', 'src/', 'img/'];

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/healthz') { res.writeHead(200); res.end('ok'); return; }
  const rel = url === '/' ? 'index.html' : url.replace(/^\/+/, '');
  if (!PUBLIC.some((p) => rel === p || rel.startsWith(p))) { res.writeHead(404); res.end('not found'); return; }
  const file = path.resolve(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------- 部屋(1つだけ) ----------
const room = {
  phase: 'lobby', // lobby | countdown | playing | roundEnd | matchEnd
  // メンバーごとの状態。ws が null なら未接続
  seats: new Map(MEMBERS.map((m) => [m.id, { id: m.id, ws: null, joined: false, cpu: null, brain: null, wins: 0, slot: -1, held: null, queued: null, act: null, type: 'allround', roundType: 'allround' }])),
  players: [], // この試合の参加者の id
  board: null,
  timer: null,
  round: 0,
  watchers: new Set(), // メンバーを選ぶ前の接続
};

function send(ws, msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function allSockets() {
  const out = new Set(room.watchers);
  for (const s of room.seats.values()) if (s.ws) out.add(s.ws);
  return out;
}
function broadcast(msg) { const str = JSON.stringify(msg); for (const ws of allSockets()) if (ws.readyState === 1) ws.send(str); }

function lobbyInfo() {
  return {
    t: 'lobby', phase: room.phase, round: room.round,
    members: MEMBERS.map((m) => {
      const s = room.seats.get(m.id);
      return { id: m.id, online: !!s.ws, joined: s.joined, cpu: s.cpu, type: s.type, playing: room.players.includes(m.id), wins: s.wins };
    }),
  };
}

function inMatch() { return room.phase === 'countdown' || room.phase === 'playing' || room.phase === 'roundEnd'; }

function pick(ws, id) {
  const s = room.seats.get(id);
  if (!s) return;
  if (s.ws && s.ws !== ws) return send(ws, { t: 'error', msg: `${memberById(id).name} はもう入室しています` });
  if (inMatch() && !room.players.includes(id)) return send(ws, { t: 'error', msg: '対戦中です。終わるまで観戦して待ってください' });
  if (s.cpu && inMatch()) return send(ws, { t: 'error', msg: `${memberById(id).name} は今CPUが操作しています。試合が終わるまで待ってください` });
  s.cpu = null; s.brain = null; // CPUの枠に本人が来たら交代
  if (ws.memberId && ws.memberId !== id) release(ws);
  room.watchers.delete(ws);
  s.ws = ws;
  s.joined = true;
  ws.memberId = id;
  send(ws, { t: 'you', id });
  broadcast(lobbyInfo());
  if (inMatch()) {
    // 再読み込みなどで戻ってきたら、同じ席で続ける
    send(ws, roundInfo());
    send(ws, { t: 'snap', s: room.board.snapshot(), countdown: room.phase === 'countdown' ? room.countdown : 0 });
  }
}

function release(ws) {
  const id = ws.memberId;
  if (!id) { room.watchers.delete(ws); return; }
  const s = room.seats.get(id);
  ws.memberId = null;
  if (s.ws === ws) {
    s.ws = null;
    s.held = null; s.queued = null;
    // 対戦中は席を残す(戻ってこられる)。ロビーなら退出扱い
    if (!inMatch()) s.joined = false;
  }
  // 対戦中に人間が全員いなくなったら、ロビーに戻す
  if (inMatch() && room.players.every((pid) => !room.seats.get(pid).ws)) toLobby();
  broadcast(lobbyInfo());
}

function stop() { if (room.timer) clearInterval(room.timer); room.timer = null; }

function setCpu(id, level) {
  const s = room.seats.get(id);
  if (!s || s.ws) return;
  if (level && CPU_LEVELS[level]) { s.cpu = level; s.joined = true; }
  else { s.cpu = null; s.joined = false; }
  broadcast(lobbyInfo());
}

function startMatch() {
  room.players = MEMBERS.filter((m) => room.seats.get(m.id).joined).map((m) => m.id);
  for (const s of room.seats.values()) s.wins = 0;
  room.round = 0;
  startRound();
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function roundInfo() {
  return {
    t: 'round', round: room.round,
    players: room.players.map((id) => ({ id, slot: room.seats.get(id).slot, wins: room.seats.get(id).wins, type: room.seats.get(id).roundType })),
  };
}

function startRound() {
  room.round++;
  // 席(隣り合う相手)はラウンドごとにランダム
  const order = shuffle([...room.players]);
  for (const s of room.seats.values()) {
    s.slot = -1; s.held = null; s.queued = null; s.act = null;
    s.brain = s.cpu ? new Cpu(s.cpu) : null;
    // CPUのタイプはラウンドごとにランダム
    s.roundType = s.cpu ? TYPE_KEYS[Math.floor(Math.random() * TYPE_KEYS.length)] : s.type;
  }
  order.forEach((id, i) => { room.seats.get(id).slot = i; });
  const n = order.length;
  const types = order.map((id) => room.seats.get(id).roundType);
  room.board = new Board({ seed: (Math.random() * 2 ** 32) >>> 0, ...vsSize(n), regions: vsRegions(n), initialDice: 8, types });
  room.phase = 'countdown';
  room.countdown = COUNTDOWN;
  room.tickCount = 0;
  broadcast(roundInfo());
  broadcast({ t: 'snap', s: room.board.snapshot(), countdown: room.countdown });
  broadcast(lobbyInfo());
  stop();
  room.timer = setInterval(tick, TICK * 1000);
}

function tick() {
  const b = room.board;
  room.tickCount++;
  if (room.phase === 'countdown') {
    room.countdown -= TICK;
    if (room.countdown <= 0) { room.phase = 'playing'; broadcast({ t: 'go' }); }
  } else if (room.phase === 'playing') {
    for (const id of room.players) {
      const s = room.seats.get(id);
      const p = b.players[s.slot];
      if (!p || !p.alive) continue;
      if (s.brain) { const a = s.brain.think(b, s.slot, TICK); if (a) b.doAct(s.slot, a); continue; }
      // ジャンプ・持ち上げ(押した瞬間の1回)
      if (s.act && b.canAct(s.slot)) {
        if (s.act.a === 'jump') b.jump(s.slot, s.act.d, s.act.seq);
        else if (s.act.a === 'lift') b.lift(s.slot);
        s.act = null;
        continue;
      }
      const dir = s.queued || s.held;
      if (dir && (b.canAct(s.slot) || b.canRedirect(s.slot))) { b.move(s.slot, dir); s.queued = null; }
    }
    b.update(TICK);
    const alive = b.players.filter((p) => p.alive);
    if (alive.length <= 1) endRound(alive[0]?.idx ?? -1);
  } else if (room.phase === 'roundEnd') {
    room.wait -= TICK;
    b.update(TICK);
    if (room.wait <= 0) { startRound(); return; }
  }
  if (room.board !== b) return;
  if (b.events.length) { broadcast({ t: 'events', list: b.events }); b.events = []; }
  if (room.tickCount % SNAP_EVERY === 0) broadcast({ t: 'snap', s: b.snapshot(), countdown: room.phase === 'countdown' ? room.countdown : 0 });
}

function endRound(winnerSlot) {
  const winnerId = room.players.find((id) => room.seats.get(id).slot === winnerSlot) ?? null;
  if (winnerId) room.seats.get(winnerId).wins++;
  const champion = room.players.find((id) => room.seats.get(id).wins >= WINS_TO_TAKE) ?? null;
  const result = {
    t: champion ? 'matchEnd' : 'roundEnd', winner: winnerId, champion, round: room.round,
    players: room.players.map((id) => ({ id, slot: room.seats.get(id).slot, wins: room.seats.get(id).wins, score: room.board.players[room.seats.get(id).slot]?.score ?? 0 })),
  };
  if (champion) {
    room.phase = 'matchEnd';
    stop();
    broadcast(result);
    for (const s of room.seats.values()) if (!s.ws && !s.cpu) s.joined = false; // 抜けたままの人はロビーでは退出扱い
    broadcast(lobbyInfo());
  } else {
    room.phase = 'roundEnd';
    room.wait = ROUND_END_WAIT;
    broadcast(result);
  }
}

function toLobby() {
  stop();
  room.phase = 'lobby';
  room.players = [];
  room.board = null;
  for (const s of room.seats.values()) { s.slot = -1; s.brain = null; if (!s.ws && !s.cpu) s.joined = false; }
  broadcast(lobbyInfo());
}

// ---------- 通信 ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const DIRS = new Set(['N', 'S', 'E', 'W']);

wss.on('connection', (ws) => {
  ws.isAlive = true;
  room.watchers.add(ws);
  ws.on('pong', () => { ws.isAlive = true; });
  send(ws, lobbyInfo());
  if (inMatch()) {
    send(ws, roundInfo());
    send(ws, { t: 'snap', s: room.board.snapshot(), countdown: 0 });
  }
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const seat = ws.memberId ? room.seats.get(ws.memberId) : null;
    switch (msg.t) {
      case 'pick': pick(ws, String(msg.id)); break;
      case 'leave': release(ws); room.watchers.add(ws); break;
      case 'start': {
        // 誰でもスタートできる(入室している人が2人以上)
        if (!seat || (room.phase !== 'lobby' && room.phase !== 'matchEnd')) return;
        const joined = [...room.seats.values()].filter((s) => s.joined).length;
        if (joined < 2) return send(ws, { t: 'error', msg: '2人以上そろったら始められます' });
        startMatch();
        break;
      }
      case 'cpu': {
        // 来ていないメンバーをCPUにする/やめる(入室している人ならだれでも)
        if (!seat || inMatch()) return;
        setCpu(String(msg.id), msg.level || null);
        break;
      }
      case 'type': {
        // 自分のタイプを選ぶ(ロビーで)
        if (!seat || inMatch() || !TYPES[msg.type]) return;
        seat.type = msg.type;
        broadcast(lobbyInfo());
        break;
      }
      case 'act': {
        if (!seat || (msg.a !== 'jump' && msg.a !== 'lift')) return;
        seat.act = { a: msg.a, d: DIRS.has(msg.d) ? msg.d : null, seq: !!msg.seq };
        break;
      }
      case 'turn': {
        if (!seat || !room.board || seat.slot < 0 || !DIRS.has(msg.d)) return;
        room.board.turn(seat.slot, msg.d);
        break;
      }
      case 'hold': {
        if (!seat) return;
        const d = DIRS.has(msg.d) ? msg.d : null;
        seat.held = d;
        if (d) seat.queued = d;
        break;
      }
      case 'debugOut': {
        // テスト用(環境変数 DEBUG=1 のときだけ): 指定した席のプレイヤーを脱落させる
        if (process.env.DEBUG !== '1' || !room.board) return;
        const p = room.board.players[msg.slot];
        if (p) p.alive = false;
        break;
      }
    }
  });
  ws.on('close', () => { room.watchers.delete(ws); release(ws); });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 15000);

server.listen(PORT, () => console.log(`ダイスロール・バトル サーバー起動: http://localhost:${PORT}`));
