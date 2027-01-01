// ダイスロール・バトル — 盤面のゲームロジック
// 描画に依存しない純粋なJS。ブラウザ(練習モード)とサーバー(オンライン対戦)の両方で動く。

import { attackFor } from './attack.js';

export const SIZE = 6; // 練習モードのフィールド(6×6)
export const VS_W = 6, VS_D = 4; // 対戦の1人分のフィールド(6×4)

export const DIRS = {
  N: { dx: 0, dz: -1 },
  S: { dx: 0, dz: 1 },
  E: { dx: 1, dz: 0 },
  W: { dx: -1, dz: 0 },
};

export const TIMING = {
  walk: 0.16,
  roll: 0.22,
  push: 0.26,
  jump: 0.4,
  simul: 0.1, // ジャンプと方向をこの秒数以内に入れたら「同時入力」(ダイスごと1つ飛ばし)。それより後は「ジャンプ→横入力」(乗り上げ)
  throwFlight: 1.5, // 投げたダイスが着地するまでの時間(距離・高さに関係なく一定)
  lift: 0.18,
  rise: 2.0, // せり上がりにかかる秒数(原作 120F)
  warn: 1.3, // 雷の予兆からせり上がり開始までの秒数
  dropWarn: 1.5, // 2段目に降ってくるダイスの予兆から落下開始までの秒数
  ghost: 0.3, // せり上がりのうち、透明(すり抜け・上に置ける)な割合
  sink: 8.0, // 1段目で消えたダイスが沈みきるまでの秒数(原作 480F。半分の4秒で透明になり、予約チェインが落ちる)
  chainLift: 0.9, // チェインすると、つながっている1段目の沈みかけがこの秒数ぶん浮き上がる(原作 54F)
  happy: 2.0, // ハッピーワンで消えた1が消滅するまでの秒数(原作 120F。沈まずに消える)
  fade: 5.0, // 2段目で消えたダイスが消えるまでの秒数(消えるまで上に乗れる)
  jumboSink: 15.0, // ジャンボダイス(2段分)が沈みきるまでの秒数
};

// ジャンボダイスのリンク数: 半分以上残っていれば8個分、半分以上沈むと4個分
export const JUMBO_LINKS = { full: 8, half: 4 };

// おじゃまダイス: 送る個数と種類は attack.js の表で決まる。相手の一覧に「列」(攻撃1回ぶん = 1〜3個)で並び、waveInterval 秒ごとに先頭の1列が降る
// 1.0秒は、原作のプレイ動画(ぼうけんモード)の予告ダイスの動きを測った値
export const ATTACK = { waveInterval: 1.0 };

// タイプ(原作のキャラの能力に合わせた5種類)
export const TYPES = {
  allround: { label: 'オールラウンド', dice: null, speed: 2, strong: 'all' },
  ice: { label: 'アイス', dice: 'ice', speed: 4, strong: [3, 4] },
  ghost: { label: 'ゴースト', dice: 'ghost', speed: 3, strong: [6] },
  magnet: { label: 'マグネット', dice: 'magnet', speed: 4, strong: [5] },
  iron: { label: 'アイアン', dice: 'iron', speed: 1, strong: [2] },
};
export const TYPE_KEYS = Object.keys(TYPES);
export const DICE_LABELS = { ice: '氷', ghost: 'ゆうれい', magnet: '磁石', iron: '鉄' };
const SPEED = { 1: 0.7, 2: 1, 3: 1.15, 4: 1.3 }; // 足の速さ(★の数)→ 動きの速さの倍率
export const STUN_TIME = 3; // 鉄ダイスに潰されたときの気絶の秒数

const STEP_UP = 0.5; // これ以下の段差なら歩いて上れる
const CLEAR_AT = 0.5; // 1段目の沈みかけは、この高さまで沈むと透明になり、潰せる
const DROP_HEIGHT = 8;
const BOUNCE_HEIGHT = 2; // 持ち上げているダイスに当たる高さ(足もとから)
const GRAVITY = 28;
const SLOW_FALL = 4; // 2段目に自動で降ってくるダイスの落ちる速さ(上限)
const OJAMA_FALL = 6.5; // 攻撃で降ってくるおじゃまダイスの落ちる速さ(一定。原作のプレイ動画で、1秒にダイス約6.5個ぶん)
// ゆっくり落ちるダイスの速さの上限(slow は数値ならその速さ、true なら2段目の自動落下の速さ)
const fallCap = (d) => (typeof d.slow === 'number' ? d.slow : SLOW_FALL);

// 対戦の配置: 6×4のフィールドを真ん中で接するように回して並べ、それぞれ2マス外にはみ出す風車の形(穴なし)
// 時計回りに A(右上)→B(右下)→C(左下)→D(左上)
//    DDDD
//    DDDD
//    DDDDAAAAAA
//    DDDDAAAAAA
//    DDDDAAAAAA
//    DDDDAAAAAA
//  CCCCCCBBBB
//  CCCCCCBBBB
//  CCCCCCBBBB
//  CCCCCCBBBB
//        BBBB
//        BBBB
const PINWHEEL = [
  { x0: 6, z0: 2, w: VS_W, d: VS_D, rot: 0 },
  { x0: 6, z0: 6, w: VS_D, d: VS_W, rot: 1 },
  { x0: 0, z0: 6, w: VS_W, d: VS_D, rot: 2 },
  { x0: 2, z0: 0, w: VS_D, d: VS_W, rot: 3 },
];
// フィールドの中の位置(u = 長い辺, v = 短い辺)を盤面のマスにする。同じ (u, v) は、盤の中心のまわりに90度ずつ回した位置になる
export function localCell(r, u, v) {
  switch (r.rot ?? 0) {
    case 1: return { x: r.x0 + r.w - 1 - v, z: r.z0 + u };
    case 2: return { x: r.x0 + r.w - 1 - u, z: r.z0 + r.d - 1 - v };
    case 3: return { x: r.x0 + v, z: r.z0 + r.d - 1 - u };
  }
  return { x: r.x0 + u, z: r.z0 + v };
}
// 対戦で自然に出るダイスのうち「個数依存」: 1段目の消えていないダイスが minDice 個未満で、空きマスが minEmpty 以上なら、地面から count 個生える
// 10個未満は原作のページの記述。minEmpty・count・interval(調べる間隔)は記載がないので仮の値
export const REFILL = { minDice: 10, minEmpty: 8, count: 3, interval: 5 };
// 人数分を取り出し、左上に寄せる(2〜3人のときに余白が出ないように)
export function vsRegions(n) {
  const rs = PINWHEEL.slice(0, n);
  const mx = Math.min(...rs.map((r) => r.x0)), mz = Math.min(...rs.map((r) => r.z0));
  return rs.map((r) => ({ ...r, x0: r.x0 - mx, z0: r.z0 - mz }));
}
// 盤面全体の大きさ
export function vsSize(n) {
  const rs = vsRegions(n);
  return { width: Math.max(...rs.map((r) => r.x0 + r.w)), depth: Math.max(...rs.map((r) => r.z0 + r.d)) };
}

// シード付き乱数
export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 向き: t=上, n=北(-z)側, e=東(+x)側。反対の面は 7-x
export function rollOrientation(o, dir) {
  const { t, n, e } = o;
  switch (dir) {
    case 'E': return { t: 7 - e, n, e: t };
    case 'W': return { t: e, n, e: 7 - t };
    case 'N': return { t: 7 - n, n: t, e };
    case 'S': return { t: n, n: 7 - t, e };
  }
  return o;
}

function randomOrientation(rng) {
  let o = { t: 1, n: 2, e: 3 };
  const steps = 4 + Math.floor(rng() * 8);
  const keys = ['N', 'S', 'E', 'W'];
  for (let i = 0; i < steps; i++) o = rollOrientation(o, keys[Math.floor(rng() * 4)]);
  return o;
}

// 上の目を v にした向き
function orientationWithTop(v) {
  for (const seq of ['', 'N', 'NN', 'NNN', 'E', 'W']) {
    let p = { t: 1, n: 2, e: 3 };
    for (const c of seq) p = rollOrientation(p, c);
    if (p.t === v) return p;
  }
  return { t: 1, n: 2, e: 3 };
}

// 上の目はそのまま、横向きに k 回(90度ずつ)回す
function spin(o, k) {
  for (let i = 0; i < k; i++) o = { t: o.t, n: o.e, e: 7 - o.n };
  return o;
}

// 消えかけ(沈まずに消えるダイス)が消えるまでの秒数
const fadeTime = (d) => (d.t === 1 ? TIMING.happy : TIMING.fade);

const ACTIVE = (s) => s === 'sinking' || s === 'fading';

export class Board {
  constructor({ seed = Date.now(), width, depth, regions, initialDice = 8, loseRule = 'two', types = [] }) {
    this.rng = makeRng(seed);
    this.width = width;
    this.depth = depth;
    this.regions = regions.map((r) => ({ ...r, spawnTimer: 0, dropTimer: 0 }));
    this.autoTimer = 5; // 対戦の自然発生(全員共通)
    this.refillTimer = REFILL.interval;
    this.loseRule = loseRule; // 'two' = 2段目まで埋まったら脱落、'floor' = 1段目が埋まったら終わり(練習)
    this.cells = Array.from({ length: width * depth }, () => []);
    this.regionOf = new Int8Array(width * depth).fill(-1);
    this.regions.forEach((r, i) => {
      for (let z = r.z0; z < r.z0 + r.d; z++) for (let x = r.x0; x < r.x0 + r.w; x++) this.regionOf[z * width + x] = i;
    });
    this.dice = new Map();
    this.nextId = 1;
    this.time = 0;
    this.warnings = []; // せり上がり予定のマス {x, z, t}
    this.pending = []; // 落ちてくるジャンボ {to, delay, jumbo}
    this.events = [];
    this.players = this.regions.map((r, i) => ({
      idx: i, x: r.x0, z: r.z0, action: null, alive: true,
      score: 0, vanished: 0, maxChain: 0, bestChainScore: 0,
      jumboNext: 2, held: null, queued: null,
      type: TYPES[types[i]] ? types[i] : 'allround', dir: 'S', stun: 0, carry: null,
    }));
    this.ojama = this.players.map(() => []); // プレイヤーごとの、降ってくる予定のおじゃまダイス(順番どおり) {t, n, e, kind}
    this.ojamaTimer = this.players.map(() => ATTACK.waveInterval);

    this.regions.forEach((r, i) => {
      for (let k = 0; k < initialDice; k++) {
        const c = this.randomEmptyCell(i);
        if (!c) break;
        this.addDie(c.x, c.z, 'idle', 1);
      }
      const start = this.randomEmptyCell(i);
      if (start) { this.players[i].x = start.x; this.players[i].z = start.z; }
      r.spawnTimer = 0.5 + this.rng() * 1.5;
      r.dropTimer = 6 + this.rng() * 4;
    });
  }

  get gameOver() { return this.players.every((p) => !p.alive); }

  // ---------- 基本 ----------
  inBounds(x, z) { return x >= 0 && z >= 0 && x < this.width && z < this.depth && this.regionOf[z * this.width + x] >= 0; }
  region(x, z) { return this.regionOf[z * this.width + x]; }
  stack(x, z) { return this.cells[z * this.width + x]; }
  die(id) { return this.dice.get(id); }

  addDie(x, z, state, h) {
    const o = randomOrientation(this.rng);
    const d = { id: this.nextId++, x, z, ...o, state, h, chain: 0, owner: null, anim: null };
    this.dice.set(d.id, d);
    this.stack(x, z).push(d.id);
    return d;
  }

  footprint(d) {
    if (!d.jumbo) return [[d.x, d.z]];
    return [[d.x, d.z], [d.x + 1, d.z], [d.x, d.z + 1], [d.x + 1, d.z + 1]];
  }

  removeDie(d) {
    for (const [x, z] of this.footprint(d)) {
      if (!this.inBounds(x, z)) continue;
      const s = this.stack(x, z);
      for (let i = s.length - 1; i >= 0; i--) if (s[i] === d.id) s.splice(i, 1);
    }
    this.dice.delete(d.id);
  }

  topHeight(x, z) {
    const s = this.stack(x, z);
    if (s.length === 0) return 0;
    const lower = this.die(s[0]);
    if (lower.jumbo) return 2 * lower.h + (s[2] != null ? this.die(s[2]).h : 0); // 沈みかけのジャンボの上にダイスが乗ることがある
    if (s.length === 1) return lower.h;
    return lower.h + this.die(s[1]).h;
  }

  // プレイヤーから見た積み重なり: ゆうれいダイスは触れずに通り抜けるので、上にあるゆうれいは無いものとして数える
  walkStack(x, z) {
    const s = this.stack(x, z);
    let n = s.length;
    while (n > 0) { const d = this.die(s[n - 1]); if (d.kind === 'ghost' && d.state === 'idle') n--; else break; }
    return n === s.length ? s : s.slice(0, n);
  }
  walkDie(x, z) { const s = this.walkStack(x, z); return s.length ? this.die(s[s.length - 1]) : null; }
  // プレイヤーの足もとの高さ
  walkTop(x, z) {
    const s = this.walkStack(x, z);
    if (s.length === this.stack(x, z).length) return this.topHeight(x, z);
    return s.reduce((h, id) => h + this.die(id).h, 0);
  }

  levelOf(d) {
    if (d.jumbo) return 0;
    return this.stack(d.x, d.z).indexOf(d.id);
  }

  baseHeight(d) {
    if (d.jumbo) return 0;
    const s = this.stack(d.x, d.z);
    const i = s.indexOf(d.id);
    if (i === 2 && this.die(s[0]).jumbo) return 2 * this.die(s[0]).h; // 沈みかけのジャンボの上
    return i === 1 ? this.die(s[0]).h : 0;
  }

  // 1段目の高さまで沈んだジャンボ(上にダイスを置ける・投げられる)。そのマスにダイスがまだ乗っていなければ返す
  lowJumboAt(x, z) {
    const s = this.stack(x, z);
    if (s.length !== 2 || s[0] !== s[1]) return null;
    const j = this.die(s[0]);
    return j && j.jumbo && j.state === 'sinking' && j.h <= 0.5 ? j : null;
  }

  // つながりを調べるときの段(沈みかけのジャンボの上のダイスは2段目として数える)
  matchLevel(d) { const lv = this.levelOf(d); return lv === 2 ? 1 : lv; }

  isFloorDie(d) { return this.stack(d.x, d.z)[0] === d.id; }

  playerAt(x, z) { return this.players.some((p) => p.alive && p.x === x && p.z === z); }

  hasGhost(x, z) {
    for (const d of this.dice.values()) if (d.state === 'ghost' && d.x === x && d.z === z) return true;
    return false;
  }

  // 2段目を降らせる場所: 1段だけの、止まっているダイスの上
  randomDropCell(ri) {
    const r = this.regions[ri];
    const spots = [];
    for (let z = r.z0; z < r.z0 + r.d; z++)
      for (let x = r.x0; x < r.x0 + r.w; x++) {
        const s = this.stack(x, z);
        if (s.length !== 1 || this.carrierAt(x, z) || this.warnings.some((w) => w.x === x && w.z === z)) continue;
        const d = this.die(s[0]);
        if (d.state !== 'idle' || d.anim || d.jumbo || d.kind === 'ghost') continue;
        spots.push({ x, z });
      }
    if (!spots.length) return null;
    return spots[Math.floor(this.rng() * spots.length)];
  }

  randomEmptyCell(ri = 0) {
    const r = this.regions[ri];
    const empty = [];
    for (let z = r.z0; z < r.z0 + r.d; z++)
      for (let x = r.x0; x < r.x0 + r.w; x++)
        if (this.stack(x, z).length === 0 && !this.playerAt(x, z) && !this.warnings.some((w) => w.x === x && w.z === z) && !this.hasGhost(x, z)) empty.push({ x, z });
    if (empty.length === 0) return null;
    return empty[Math.floor(this.rng() * empty.length)];
  }

  addGhost(x, z, o = randomOrientation(this.rng)) {
    const d = { id: this.nextId++, x, z, ...o, state: 'ghost', h: 0, chain: 0, owner: null, anim: null };
    this.dice.set(d.id, d);
    return d;
  }

  // ---------- 操作 ----------
  canAct(pi = 0) {
    const p = this.players[pi];
    return !!p && p.alive && !p.action && !(p.stun > 0);
  }

  speedOf(p) { return SPEED[TYPES[p.type]?.speed ?? 2]; }

  topDie(x, z) { const s = this.stack(x, z); return s.length ? this.die(s[s.length - 1]) : null; }

  // 磁石ダイスは、鉄ダイスにくっつくと動かない
  isStuck(d) { return d.kind === 'magnet' && this.neighbors(d).some((o) => o.kind === 'iron'); }

  // 転がす・押す・持ち上げる・いっしょにジャンプできるか
  movable(d) { return !d.jumbo && d.kind !== 'iron' && !this.isStuck(d); }

  move(pi, dirKey) {
    if (this.canRedirect(pi) && DIRS[dirKey]) return this.redirectJump(pi, dirKey);
    if (!this.canAct(pi)) return false;
    const dir = DIRS[dirKey];
    if (!dir) return false;
    const p = this.players[pi];
    p.dir = dirKey;
    // 持ち上げているときは、その方向に置く(移動はできない)
    if (p.carry != null) return this.placeCarry(p, dirKey);
    const nx = p.x + dir.dx, nz = p.z + dir.dz;
    // 自分のフィールドの外には出られない
    if (!this.inBounds(nx, nz) || this.region(nx, nz) !== pi) return false;

    const curStack = this.walkStack(p.x, p.z);
    const curTop = this.walkTop(p.x, p.z);
    const nbStack = this.walkStack(nx, nz);
    const nbTop = this.walkTop(nx, nz);
    const nbDie = this.walkDie(nx, nz);
    const nbGhost = nbStack.length < this.stack(nx, nz).length; // 隣の上にゆうれいダイスがある(通り抜けられる)

    // せり上がり中(実体)のダイスの上からは床に降りられない。隣のダイスへは高さに関係なく移れる
    const standing = curStack.length ? this.die(curStack[curStack.length - 1]) : null;
    if (standing && standing.state === 'rising') {
      if (nbStack.length === 0 || nbDie.kind === 'ghost') return false;
      this.startPlayerMove(p, nx, nz, TIMING.walk);
      return true;
    }

    // ダイスに乗っていれば、そのダイスを転がす(行き先が低いとき、またはゆうれいダイスと入れ替わるとき)
    const rollable = standing && curTop >= 0.95 && standing.state === 'idle' && !standing.anim && this.movable(standing) && this.topDie(p.x, p.z) === standing;
    if (rollable) {
      const r = this.canReceiveRoll(standing, nx, nz);
      // 2段目のダイスに乗っていて、隣の2段目が消えかけなら、転がして上書きする(すぐ消える)
      const ow = standing.kind !== 'ice' && this.baseHeight(standing) >= 0.99 && !!this.overwritable(nx, nz);
      if (r.ok && (nbTop < curTop - STEP_UP || r.swap || ow || r.onSinking)) {
        if (standing.kind === 'ice') return this.slideIce(p, standing, dirKey, true);
        return this.doRoll(p, standing, nx, nz, dirKey, r.swap);
      }
      // 転がせるダイスに乗ったままで、ゆうれいダイスのマスへ低く降りることはしない
      if (nbGhost && nbTop < curTop - STEP_UP) return false;
    }

    // 沈みかけ(透明になったものも)から沈みかけへは、高さに関係なく歩いて移れる
    if (standing && standing.state === 'sinking' && nbDie && nbDie.state === 'sinking' && (nbDie.jumbo || nbStack.length === 1)) {
      this.startPlayerMove(p, nx, nz, TIMING.walk);
      return true;
    }
    // 1段目の沈みかけ(透明になったものも)から、隣の1段目のダイスへは歩いて移れる
    if (standing && standing.state === 'sinking' && !standing.jumbo && this.baseHeight(standing) < 0.05 &&
        nbStack.length === 1 && nbDie && nbDie.state === 'idle' && !nbDie.jumbo && nbDie.kind !== 'ghost' && nbTop <= 1.05) {
      this.startPlayerMove(p, nx, nz, TIMING.walk);
      return true;
    }

    if (nbTop > curTop + STEP_UP) {
      // 目の前のダイスを押す(床からは1段目、1段目の上からは2段目)。押せなければ、1段上までなら自動で乗る
      if (curTop < 0.05 && nbStack.length === 1 && this.tryPush(p, nx, nz, dirKey, 0)) return true;
      if (Math.abs(curTop - 1) < 0.05 && nbStack.length === 2 && this.tryPush(p, nx, nz, dirKey, 1)) return true;
      // 1段上へは、歩いては上がれない(1段目から2段目へはジャンプで)
      // 床からは、沈みかけのダイスにだけ歩いて移れる
      if (curTop < 0.05 && nbDie && nbDie.state === 'sinking' && !nbDie.jumbo && nbStack.length === 1) {
        this.startPlayerMove(p, nx, nz, TIMING.walk);
        return true;
      }
      return false;
    }
    if (nbDie && nbDie.kind === 'ghost' && nbDie.state !== 'sinking') return false; // 2段目で消えかけのゆうれいダイスには乗れない
    if (standing && standing.kind === 'iron' && standing.state === 'idle' && nbTop < curTop - STEP_UP) return false; // 鉄ダイスの上からは降りられない

    this.startPlayerMove(p, nx, nz, TIMING.walk);
    return true;
  }

  // d をマス(x,z)に転がして入れられるか。ゆうれいダイスがあれば入れ替わる
  canReceiveRoll(d, x, z) {
    const s = this.overwritable(x, z) ? this.stack(x, z).slice(0, 1) : this.stack(x, z); // 消えかけの2段目は上書きできる
    const base = this.baseHeight(d);
    if (s.length === 0) return { ok: true };
    if (s.length === 1) {
      const lower = this.die(s[0]);
      if (lower.jumbo || lower.anim) return { ok: false };
      if (lower.kind === 'ghost' && lower.state === 'idle' && base < 0.05) return { ok: true, swap: lower };
      if (this.isClear(lower)) return { ok: base < 0.05 || base >= 0.99, crush: true }; // 透明な沈みかけは潰して入る
      // 実体のある沈みかけ(1段目)の上へは、乗っているダイスごと転がって乗れる(実質2段目)
      if (lower.state === 'sinking' && !lower.jumbo && !this.dropWarned(x, z) && d.kind !== 'ice') return { ok: true, onSinking: true };
      // 2段目のダイスは、1段目のダイスの上を転がっていける(ゆうれいの上には乗れない)
      if (lower.state === 'idle' && lower.h >= 0.99 && base >= 0.99 && lower.kind !== 'ghost' && !this.dropWarned(x, z)) return { ok: true };
    }
    const g = base >= 0.99 ? this.upperGhost(x, z) : null; // 2段目どうしでも、ゆうれいダイスとは入れ替わる
    return g ? { ok: true, swap: g } : { ok: false };
  }

  // 2段目にあって、入れ替われるゆうれいダイス(下が止まっている普通の高さのダイスのとき)
  upperGhost(x, z) {
    const s = this.stack(x, z);
    if (s.length !== 2) return null;
    const under = this.die(s[0]), g = this.die(s[1]);
    return g.kind === 'ghost' && g.state === 'idle' && !g.anim && under.state === 'idle' && !under.anim && under.h >= 0.99 ? g : null;
  }

  // ゆうれいダイスを d の元の場所へ移す(1段目どうし・2段目どうし)
  swapGhost(g, ox, oz, dirKey, by) {
    const opp = { N: 'S', S: 'N', E: 'W', W: 'E' }[dirKey];
    const from = { x: g.x, z: g.z, t: g.t, n: g.n, e: g.e, base: this.baseHeight(g) };
    this.removeFromCell(g);
    g.x = ox; g.z = oz;
    this.stack(ox, oz).push(g.id);
    g.anim = { type: 'slide', dir: opp, from, elapsed: 0, dur: TIMING.push, by };
    this.events.push({ type: 'swap', x: ox, z: oz });
  }

  doRoll(p, d, nx, nz, dirKey, swap = null) {
    const sp = this.speedOf(p);
    const group = this.magnetGroup(d, dirKey, p.idx);
    const from = { x: d.x, z: d.z, t: d.t, n: d.n, e: d.e, base: this.baseHeight(d) };
    this.removeFromCell(d);
    this.overwrite(nx, nz, p.idx); // 行き先に消えかけの2段目があれば上書き(すぐ消える)
    this.crush(nx, nz, p.idx);
    if (swap) this.swapGhost(swap, from.x, from.z, dirKey, p.idx);
    d.x = nx; d.z = nz;
    Object.assign(d, rollOrientation(d, dirKey));
    this.stack(nx, nz).push(d.id);
    d.anim = { type: 'roll', dir: dirKey, from, elapsed: 0, dur: TIMING.roll / sp, by: p.idx };
    this.moveMagnets(group, dirKey, 'roll', TIMING.roll / sp, p.idx);
    this.startPlayerMove(p, nx, nz, TIMING.roll, d.id);
    return true;
  }

  // 転がる・滑る動きが終わった: 氷なら、ぶつかった先の氷へ動きを渡してから、消える判定をする
  endAnim(d) {
    const { by, hit } = d.anim;
    d.anim = null;
    if (hit) this.kickIce(d, hit, by);
    this.settle(d, by);
  }

  // 氷ダイスが滑って止まるマス。rider: 乗っているプレイヤー(乗っているときは自分のフィールドの中だけ)
  iceReach(d, dirKey, rider = null) {
    const dir = DIRS[dirKey];
    const upper = this.baseHeight(d) >= 0.99; // 2段目の氷は、1段目のダイスの上を滑る
    let x = d.x, z = d.z, k = 0, fell = false, swap = null;
    for (;;) {
      const tx = x + dir.dx, tz = z + dir.dz;
      if (!this.inBounds(tx, tz) || this.hasGhost(tx, tz)) break;
      if (rider && this.region(tx, tz) !== rider.idx) break;
      if (!rider && this.playerAt(tx, tz)) break;
      const ts = this.clearAt(tx, tz) ? [] : this.stack(tx, tz);
      // 同じ段のゆうれいダイスに当たったら、そのマスに入って止まり、ゆうれいは氷が元あったマスへ移る
      const g = upper ? this.upperGhost(tx, tz) : ts.length === 1 ? this.die(ts[0]) : null;
      if (g && g.kind === 'ghost' && g.state === 'idle' && !g.anim) { x = tx; z = tz; k++; swap = g; break; }
      if (upper) {
        if (ts.length === 0) { x = tx; z = tz; k++; fell = true; break; } // 端から落ちて1段目になり、そこで止まる
        const under = this.die(ts[0]);
        if (ts.length !== 1 || under.state !== 'idle' || under.anim || under.jumbo || under.kind === 'ghost' || under.h < 0.99 || this.dropWarned(tx, tz)) break;
      } else if (ts.length > 0) break;
      x = tx; z = tz; k++;
    }
    return { x, z, k, fell, swap };
  }

  // 氷ダイスを滑らせる(目は変わらない)
  launchIce(d, dirKey, to, by, sp = 1) {
    const dir = DIRS[dirKey];
    const from = { x: d.x, z: d.z, t: d.t, n: d.n, e: d.e, base: this.baseHeight(d) };
    const dur = (0.12 + 0.09 * to.k) / sp;
    this.removeFromCell(d);
    for (let i = 1; i <= to.k; i++) this.crush(from.x + dir.dx * i, from.z + dir.dz * i, by);
    if (to.swap) this.swapGhost(to.swap, from.x, from.z, dirKey, by);
    d.x = to.x; d.z = to.z;
    this.stack(to.x, to.z).push(d.id);
    d.anim = { type: 'slide', dir: dirKey, from, elapsed: 0, dur, by, hit: to.fell || to.swap ? null : dirKey };
    this.events.push({ type: 'iceSlide', x: to.x, z: to.z });
    return dur;
  }

  // 滑ってきた氷 a がぶつかった先が同じ段の氷なら、a は止まり、その氷が同じ方向へ滑り出す
  kickIce(a, dirKey, by) {
    const dir = DIRS[dirKey];
    const x = a.x + dir.dx, z = a.z + dir.dz;
    if (!this.inBounds(x, z) || this.playerAt(x, z)) return false;
    const o = this.topDie(x, z);
    if (!o || o.kind !== 'ice' || o.state !== 'idle' || o.anim || this.levelOf(o) !== this.levelOf(a)) return false;
    const to = this.iceReach(o, dirKey);
    if (to.k === 0) return this.kickIce(o, dirKey, by); // すぐ隣も氷なら、さらにその先へ伝わる
    this.launchIce(o, dirKey, to, by);
    return true;
  }

  // 氷ダイスは、ぶつかるまで滑る
  slideIce(p, d, dirKey, riding) {
    const to = this.iceReach(d, dirKey, riding ? p : null);
    if (to.k === 0) {
      if (riding || !this.kickIce(d, dirKey, p.idx)) return false;
      this.startPlayerMove(p, p.x, p.z, TIMING.push);
      return true;
    }
    const fromX = d.x, fromZ = d.z, fromY = this.topHeight(d.x, d.z);
    const dur = this.launchIce(d, dirKey, to, p.idx, this.speedOf(p));
    if (riding) {
      p.action = { fromX: p.x, fromZ: p.z, fromY, elapsed: 0, dur, ridingId: d.id };
      p.x = to.x; p.z = to.z;
    } else {
      this.startPlayerMove(p, to.swap ? p.x : fromX, to.swap ? p.z : fromZ, TIMING.push); // 入れ替わったときは、その場に残る
    }
    return true;
  }

  // 磁石ダイスを動かすとき、動く向きと垂直に隣り合う同じ段の磁石もくっついて動く。
  // 動けない磁石(鉄にくっついている・行き先がふさがっている・人や別のダイスが乗っている)はその場に残り、そこでつながりが切れる
  magnetGroup(d, dirKey, pi) {
    if (d.kind !== 'magnet') return [];
    const dir = DIRS[dirKey], lv = this.levelOf(d), out = [];
    for (const s of [1, -1]) {
      for (let k = 1; ; k++) {
        const x = d.x + dir.dz * s * k, z = d.z + dir.dx * s * k;
        if (!this.inBounds(x, z) || this.region(x, z) !== pi || this.playerAt(x, z)) break;
        const o = this.topDie(x, z);
        if (!o || o.kind !== 'magnet' || o.jumbo || o.state !== 'idle' || o.anim || o.h < 0.99 || this.levelOf(o) !== lv || this.isStuck(o)) break;
        if (lv === 1 && this.die(this.stack(x, z)[0]).state !== 'idle') break;
        const tx = x + dir.dx, tz = z + dir.dz;
        if (!this.inBounds(tx, tz) || this.hasGhost(tx, tz) || this.playerAt(tx, tz)) break;
        const ts = this.clearAt(tx, tz) ? [] : this.stack(tx, tz);
        if (ts.length) {
          const u = this.die(ts[0]);
          if (lv === 0 || ts.length !== 1 || u.state !== 'idle' || u.anim || u.jumbo || u.h < 0.99 || u.kind === 'ghost' || this.dropWarned(tx, tz)) break;
        }
        out.push(o);
      }
    }
    return out;
  }

  // くっついた磁石を、動かしたダイスと同じ動き(転がる・滑る)で動かす
  moveMagnets(group, dirKey, type, dur, by) {
    const dir = DIRS[dirKey];
    for (const o of group) {
      const from = { x: o.x, z: o.z, t: o.t, n: o.n, e: o.e, base: this.baseHeight(o) };
      this.removeFromCell(o);
      o.x += dir.dx; o.z += dir.dz;
      this.crush(o.x, o.z, by);
      if (type === 'roll') Object.assign(o, rollOrientation(o, dirKey));
      this.stack(o.x, o.z).push(o.id);
      o.anim = { type, dir: dirKey, from, elapsed: 0, dur, by };
    }
  }

  // 押す。床からは1段目のダイスを、1段目のダイスの上からは隣の2段目のダイスを押せる
  tryPush(p, x, z, dirKey, footY = 0) {
    const st = this.stack(x, z);
    const upper = footY >= 0.95;
    if (upper) {
      if (st.length !== 2) return false;
      const under = this.die(st[0]);
      if (under.jumbo || under.state !== 'idle' || under.h < 0.99) return false;
    } else if (st.length !== 1) return false;
    const d = this.die(st[upper ? 1 : 0]);
    if (d.jumbo || d.state !== 'idle' || d.anim || d.h < 0.99 || !this.movable(d) || d.kind === 'ghost') return false;
    if (d.kind === 'ice') return this.slideIce(p, d, dirKey, false);
    const dir = DIRS[dirKey];
    const tx = x + dir.dx, tz = z + dir.dz;
    // 境界の向こう(ほかの人のフィールド)へも押し出せる
    if (!this.inBounds(tx, tz) || this.playerAt(tx, tz)) return false;
    const ow = upper ? this.overwritable(tx, tz) : null; // 消えかけの2段目は上書きできる
    const ts = ow ? this.stack(tx, tz).slice(0, 1) : this.stack(tx, tz);
    let swap = null;
    if (upper) {
      // 2段目のダイスは、隣の1段目のダイスの上へ(隣が空なら床に落ちる)
      swap = this.upperGhost(tx, tz); // 2段目のゆうれいダイスとは入れ替わる
      if (swap) { /* 入れ替わる */ } else if (ts.length === 1 && !this.clearAt(tx, tz)) {
        const u = this.die(ts[0]);
        if (u.jumbo || u.state !== 'idle' || u.anim || u.h < 0.99 || u.kind === 'ghost' || this.dropWarned(tx, tz)) return false;
      } else if ((ts.length !== 0 && !this.clearAt(tx, tz)) || this.hasGhost(tx, tz)) return false;
    } else if (ts.length === 1 && this.die(ts[0]).kind === 'ghost' && this.die(ts[0]).state === 'idle' && !this.die(ts[0]).anim) swap = this.die(ts[0]);
    else if (ts.length > 0 && !this.clearAt(tx, tz)) return false;
    const group = this.magnetGroup(d, dirKey, p.idx);
    const from = { x: d.x, z: d.z, t: d.t, n: d.n, e: d.e, base: this.baseHeight(d) };
    this.removeFromCell(d);
    if (ow) this.overwrite(tx, tz, p.idx);
    if (swap) this.swapGhost(swap, x, z, dirKey, p.idx);
    this.crush(tx, tz, p.idx);
    d.x = tx; d.z = tz;
    this.stack(tx, tz).push(d.id);
    d.anim = { type: 'slide', dir: dirKey, from, elapsed: 0, dur: TIMING.push / this.speedOf(p), by: p.idx };
    this.moveMagnets(group, dirKey, 'slide', TIMING.push / this.speedOf(p), p.idx);
    this.startPlayerMove(p, swap ? p.x : x, swap ? p.z : z, TIMING.push);
    return true;
  }

  // ジャンプ。
  // ・床から: 方向つきなら隣を飛び越えて2マス先の床へ(できなければ隣の床へ)。1段目には上がれない
  // ・ダイスの上から: 自分だけでは跳べない。その場ならダイスごと跳び(着地で消える判定)、
  //   方向つきなら隣が1段上のときだけダイスごと跳んで転がりながら積む。床へは跳び降りられない
  // ・沈みかけのダイスの上から: 降りずに、1つ飛ばしで2マス先のダイスの上へ跳べる
  // ・その場で跳んでいる途中で方向を押すと、その方向へのジャンプに変わる
  // redirected: その場ジャンプのあとに方向を入れたとき(先にジャンプ→横入力)。このときは隣の1段上へ乗り上げるのを優先する
  jump(pi, dirKey = null, redirected = false) {
    if (!this.canAct(pi)) return false;
    const p = this.players[pi];
    if (p.carry != null) return false;
    const dur = TIMING.jump / this.speedOf(p);
    const curTop = this.walkTop(p.x, p.z);
    const s = this.walkDie(p.x, p.z);
    const standing = !!s && curTop > 0.05;
    const sinking = standing && s.state === 'sinking' && !s.jumbo;
    const movableDie = standing && s.state === 'idle' && !s.anim && this.movable(s) && this.topDie(p.x, p.z) === s;

    if (!dirKey || !DIRS[dirKey]) {
      if (movableDie) {
        s.anim = { type: 'hop', dir: null, from: { x: s.x, z: s.z, t: s.t, n: s.n, e: s.e, base: this.baseHeight(s) }, elapsed: 0, dur, by: pi };
        p.action = { fromX: p.x, fromZ: p.z, fromY: curTop, elapsed: 0, dur, ridingId: s.id, jump: true, inPlace: true };
        return true;
      }
      // 鉄ダイスの上では、自分だけでその場ジャンプできる(ほかの動かせないダイスの上では跳べない)
      if (standing && !sinking && s.kind !== 'iron') return false;
      p.action = { fromX: p.x, fromZ: p.z, fromY: curTop, elapsed: 0, dur, ridingId: null, jump: true, inPlace: true };
      return true;
    }

    p.dir = dirKey;
    const dir = DIRS[dirKey];
    const nx = p.x + dir.dx, nz = p.z + dir.dz;
    if (!this.inBounds(nx, nz) || this.region(nx, nz) !== pi) return false;
    const nbTop = this.walkTop(nx, nz);
    const nbStack = this.stack(nx, nz);
    const nbDie = this.walkDie(nx, nz);

    // ダイスの上(沈みかけ以外): 自分だけでは跳べない。
    // 1段目のダイスの上なら、ダイスごと1つ飛ばしで2マス先へ(間にダイスがあってもなくても同じ)。ダイスは跳ぶ方向に転がる
    //   2マス先が床ならそこに着地、1段のダイスならその上に積む(2段目)。2マス先に行けなければ、隣が1段上なら積む
    // ダイスの上から、隣の1段上(1段目から2段目など)へはジャンプで上がる(自分だけ)
    const climb = () => {
      if (!(standing && !sinking && s.state === 'idle' && !s.anim && nbTop > curTop + STEP_UP && nbTop <= curTop + 1.05 &&
        nbDie && nbDie.kind !== 'ghost' && nbDie.state !== 'rising')) return false;
      p.action = { fromX: p.x, fromZ: p.z, fromY: curTop, elapsed: 0, dur, ridingId: null, jump: true };
      p.x = nx; p.z = nz;
      return true;
    };
    // 先にジャンプしてから横入力: 1マス横の1段上へ乗り上げる
    if (redirected && climb()) return true;

    // 鉄ダイスの上: 歩いては降りられないが、ジャンプなら隣の同じ高さか低いところへ跳び降りられる
    if (standing && !sinking && s.kind === 'iron' && s.state === 'idle') {
      if (nbDie && (nbDie.kind === 'ghost' || nbDie.state === 'rising')) return false;
      if (nbTop > curTop + 0.05 && !(nbDie && nbDie.state === 'sinking')) return climb();
      p.action = { fromX: p.x, fromZ: p.z, fromY: curTop, elapsed: 0, dur, ridingId: null, jump: true };
      p.x = nx; p.z = nz;
      return true;
    }

    if (standing && !sinking) {
      if (!movableDie) return climb();
      const base = this.baseHeight(s);
      // 着地できるか: 床(空・透明な沈みかけ)なら1段目、止まっている1段のダイスの上なら2段目
      const landKind = (x, z) => {
        if (!this.inBounds(x, z) || this.region(x, z) !== pi || this.hasGhost(x, z) || this.playerAt(x, z)) return null;
        if (this.clearAt(x, z) || this.stack(x, z).length === 0) return 'floor';
        const st = this.stack(x, z);
        const u = this.die(st[0]);
        // 止まっている1段のダイスか、実体のある沈みかけ(1段目)の上に積める
        const solidSinking = u.state === 'sinking' && !this.isClear(u);
        if (st.length !== 1 || !(u.state === 'idle' || solidSinking) || u.jumbo || u.anim || u.kind === 'ghost' || (!solidSinking && u.h < 0.99)) return null;
        if (s.kind === 'ice' || this.dropWarned(x, z)) return null; // 氷は2段目に上がれない・予告のマスの2段目には置けない
        return 'stack';
      };
      let tx = null, tz = null, kind = null;
      // 隣へ積めるか(1段上のダイス、または実体のある沈みかけ)
      const nbU = nbStack.length === 1 ? this.die(nbStack[0]) : null;
      const adjOk = !!nbU && (Math.abs(nbTop - (base + 1)) < 0.05 || (base < 0.05 && nbU.state === 'sinking')) && landKind(nx, nz) === 'stack';
      // 先にジャンプしてから横入力なら、隣へ積むのを優先
      if (redirected && adjOk) { tx = nx; tz = nz; kind = 'stack'; }
      if (!kind && base < 0.05) {
        const fx = p.x + dir.dx * 2, fz = p.z + dir.dz * 2;
        kind = landKind(fx, fz);
        if (kind === 'stack') kind = null; // 1つ飛ばしで2段目へは跳べない(2マス先は床だけ)
        if (kind) { tx = fx; tz = fz; }
      }
      if (!kind && adjOk) { tx = nx; tz = nz; kind = 'stack'; }
      if (!kind) return climb(); // 1つ飛ばしできないときは、隣の1段上へ乗り上げる
      const leap = tx !== nx || tz !== nz;
      const midTop = leap ? this.topHeight(nx, nz) : 0;
      const from = { x: s.x, z: s.z, t: s.t, n: s.n, e: s.e, base };
      this.removeFromCell(s);
      this.crush(tx, tz, p.idx);
      s.x = tx; s.z = tz;
      // 同じ面のままは移れない: 跳ぶ方向に転がる。1つ飛ばしのときは2回転がって裏側の面になる
      Object.assign(s, rollOrientation(s, dirKey));
      if (leap) Object.assign(s, rollOrientation(s, dirKey));
      this.stack(tx, tz).push(s.id);
      const d2 = dur * (leap ? 1.5 : 1);
      s.anim = { type: 'hopRoll', dir: dirKey, from, elapsed: 0, dur: d2, by: pi, clear: leap ? midTop + 0.2 : 0, rolls: leap ? 2 : 1 };
      p.action = { fromX: p.x, fromZ: p.z, fromY: curTop, elapsed: 0, dur: d2, ridingId: s.id, jump: true };
      p.x = tx; p.z = tz;
      if (kind === 'stack') this.events.push({ type: 'stack', x: tx, z: tz, player: pi });
      return true;
    }

    // 床・沈みかけから: 隣を飛び越えて2マス先へ(間のダイスには触れない高さで)
    const fx = p.x + dir.dx * 2, fz = p.z + dir.dz * 2;
    const tryLand = (x, z, leap) => {
      if (!this.inBounds(x, z) || this.region(x, z) !== pi) return false;
      const top = this.walkTop(x, z);
      const d = this.walkDie(x, z);
      if (d && (d.kind === 'ghost' || d.state === 'rising')) return false;
      if (sinking) { if (top < 0.05 || top > 2.05) return false; } // 沈みかけからは降りずに、ダイスの上へ
      else if (top > STEP_UP && !(d && d.state === 'sinking')) return false; // 床からは床(か沈みかけ)へ
      const midTop = leap ? this.topHeight(nx, nz) : 0;
      p.action = { fromX: p.x, fromZ: p.z, fromY: curTop, elapsed: 0, dur: dur * (leap ? (midTop > curTop ? 1.6 : 1.3) : 1), ridingId: null, jump: true, clear: leap ? midTop + 0.85 : 0 };
      p.x = x; p.z = z;
      return true;
    };
    if (tryLand(fx, fz, true)) return true;
    if (sinking) return false; // 沈みかけからは1つ飛ばしだけ
    if (nbDie && (nbDie.kind === 'ghost' || nbDie.state === 'rising')) return false;
    return tryLand(nx, nz, false);
  }

  // 自分だけで跳び上がれる高さ(CPUの先読み用): 床からは上がれない
  jumpReach(curTop) { return curTop < 0.05 ? STEP_UP : curTop + 1.05; }

  // その場で向きだけ変える(移動しない。ダイスの上でも使える)
  turn(pi, dirKey) {
    const p = this.players[pi];
    if (!p || !p.alive || !DIRS[dirKey]) return false;
    p.dir = dirKey;
    return true;
  }

  // その場ジャンプの前半なら、方向を押すとそちらへのジャンプに切り替えられる
  canRedirect(pi) {
    const p = this.players[pi];
    return !!p && p.alive && !(p.stun > 0) && !!p.action?.inPlace && p.action.elapsed < p.action.dur * 0.6;
  }

  redirectJump(pi, dirKey) {
    const p = this.players[pi];
    if (!this.canRedirect(pi)) return false;
    const r = p.action.ridingId != null ? this.die(p.action.ridingId) : null;
    if (r && r.anim && r.anim.dir === null) r.anim = null;
    const elapsed = p.action.elapsed;
    p.action = null;
    // その場ジャンプの直後(TIMING.simul 秒以内)の方向は、同時入力として扱う
    if (this.jump(pi, dirKey, elapsed >= TIMING.simul)) return true;
    return false;
  }

  // 目の前のダイスを持ち上げる。持っているときは投げる
  lift(pi) {
    if (!this.canAct(pi)) return false;
    const p = this.players[pi];
    if (p.carry != null) return this.throwCarry(p);
    const dir = DIRS[p.dir];
    const nx = p.x + dir.dx, nz = p.z + dir.dz;
    if (!this.inBounds(nx, nz) || this.region(nx, nz) !== pi) return false;
    const t = this.topDie(nx, nz);
    if (!t || t.state !== 'idle' || t.anim || !this.movable(t) || t.kind === 'ghost') return false; // ゆうれいダイスは持ち上げられない
    const under = this.walkDie(p.x, p.z);
    const onSinkingJumbo = !!under && under.jumbo && under.state === 'sinking'; // 沈みかけのジャンボの上からは、隣のダイスを持てる
    if (!onSinkingJumbo && !this.liftReach(t, this.footLevel(p))) return false;
    t.fromUpper = this.levelOf(t) === 1; // 2段目から持ち上げた氷は、2段目にも戻せる
    this.removeFromCell(t);
    t.state = 'carried';
    t.carrier = pi;
    p.carry = t.id;
    p.action = { fromX: p.x, fromZ: p.z, fromY: this.walkTop(p.x, p.z), elapsed: 0, dur: TIMING.lift, ridingId: null };
    this.events.push({ type: 'lift', player: pi });
    return true;
  }

  // 2段目に自動で降ってくる予告が出ているマス。ここの2段目には、ダイスを移せない・置けない・投げられない
  dropWarned(x, z) { return this.warnings.some((w) => w.kind === 'drop' && w.x === x && w.z === z); }

  // そのマスに消えかけ(沈みかけ・消えかけの2段目)のダイスがあるか。上からは降らせない
  vanishingAt(x, z) {
    for (const id of this.stack(x, z)) { const d = this.die(id); if (d && (d.state === 'sinking' || d.state === 'fading')) return true; }
    return false;
  }

  // 1段目の沈みかけで、透明になったもの(潰せる)
  isClear(d) { return !!d && d.state === 'sinking' && !d.jumbo && d.h <= CLEAR_AT; }
  clearAt(x, z) { const s = this.stack(x, z); return s.length === 1 && this.isClear(this.die(s[0])) ? this.die(s[0]) : null; }

  // 透明になった沈みかけを潰す(取り除く)
  // by: 踏みつぶしたプレイヤー(いれば、相手へ普通のダイスを1個送る)
  crush(x, z, by = null) {
    const c = this.clearAt(x, z);
    if (!c) return;
    this.removeDie(c);
    this.sendOne(by);
    this.events.push({ type: 'crush', x, z });
  }

  // 2段目の消えかけのダイス(上書きできる)
  overwritable(x, z) {
    const s = this.stack(x, z);
    if (s.length !== 2) return null;
    const u = this.die(s[1]), l = this.die(s[0]);
    return u && !u.jumbo && !l.jumbo && u.state === 'fading' ? u : null;
  }

  // 置く・投げるときの着地の高さ(消えかけの2段目は上書きするので数えない)
  landHeight(x, z) {
    if (this.clearAt(x, z)) return 0; // 透明な沈みかけは潰して床に着く
    if (this.lowJumboAt(x, z)) return 1; // 1段目まで沈んだジャンボの上は1段目として数える
    const s = this.stack(x, z);
    if (s.length === 1 && this.die(s[0]).state === 'sinking' && !this.die(s[0]).jumbo) return 1; // 沈みかけは沈む前の段で数える
    return this.overwritable(x, z) ? this.topHeight(x, z) - 1 : this.topHeight(x, z);
  }

  // 消えかけの2段目を上書きして取り除く
  overwrite(x, z, by = null) {
    const u = this.overwritable(x, z);
    if (!u) return;
    this.removeDie(u);
    this.sendOne(by);
    this.events.push({ type: 'overwrite', x, z });
  }

  // 足もとの段の高さ。沈みかけのダイスに乗っているときは、沈む前の段(そのダイスの上面)として扱う
  footLevel(p) {
    const s = this.walkDie(p.x, p.z);
    if (s && s.state === 'sinking' && !s.jumbo) return this.baseHeight(s) + 1;
    if (s && s.jumbo && s.state === 'sinking') return s.h > 0.5 ? 2 : 1; // 沈みかけのジャンボは段で数える
    return this.walkTop(p.x, p.z);
  }

  // 持ち上げられる高さか: 足もとと同じ高さのダイス。沈みかけのダイスの上に乗っているダイスは、床からでも1段目からでも持てる
  liftReach(t, footY) {
    const base = this.baseHeight(t);
    if (Math.abs(base - footY) <= 0.05) return true;
    // 乗っているダイスと同じ段の、隣のダイス(上に何も乗っていないもの)
    if (Math.abs(base + 1 - footY) <= 0.05 && t.h >= 0.99) return true;
    // 1段上(床から2段目のダイスなど)
    if (Math.abs(base - (footY + 1)) <= 0.05) return true;
    const lower = this.stack(t.x, t.z)[0] !== t.id ? this.die(this.stack(t.x, t.z)[0]) : null;
    return !!lower && lower.state === 'sinking' && footY > base - 1.05 && footY < base + 1.05;
  }

  // 持ち上げたダイスを置く(目は持ち上げたときのまま)
  placeCarry(p, dirKey) {
    const t = this.die(p.carry);
    const dir = DIRS[dirKey];
    const nx = p.x + dir.dx, nz = p.z + dir.dz;
    if (!this.inBounds(nx, nz) || this.region(nx, nz) !== p.idx) return false;
    const s = this.stack(nx, nz);
    const ow = this.overwritable(nx, nz); // 消えかけの2段目には、目に関係なく上書きして置ける
    const clear = this.clearAt(nx, nz); // 透明な沈みかけは潰して置ける
    const nbDie = clear ? null : ow ? this.die(s[0]) : this.topDie(nx, nz);
    const lowJ = this.lowJumboAt(nx, nz); // 1段目まで沈んだジャンボの上にも置ける
    const onSinking = (!!nbDie && nbDie.state === 'sinking' && !nbDie.jumbo && s.length === 1) || !!lowJ; // 沈みかけの上にも置ける
    if ((s.length >= 2 && !ow && !lowJ) || (nbDie && !onSinking && (nbDie.jumbo || nbDie.kind === 'ghost' || nbDie.state !== 'idle' || nbDie.anim))) return false;
    if (t.kind === 'ice' && !t.fromUpper && this.landHeight(nx, nz) > 0.05) return false; // 1段目から持ち上げた氷は2段目に置けない
    if (this.landHeight(nx, nz) > 0.95 && this.dropWarned(nx, nz)) return false; // 予告のマスの2段目には置けない
    // 足もとと同じ高さか、1段下(乗っているダイスと同じ段)に置ける
    const diff = this.footLevel(p) - this.landHeight(nx, nz);
    if (Math.abs(diff) > 0.05 && Math.abs(diff - 1) > 0.05) return false;
    if (ow) this.overwrite(nx, nz, p.idx);
    this.crush(nx, nz, p.idx);
    t.state = 'idle'; t.h = 1; delete t.carrier;
    t.x = nx; t.z = nz;
    s.push(t.id);
    p.carry = null;
    p.action = { fromX: p.x, fromZ: p.z, fromY: this.walkTop(p.x, p.z), elapsed: 0, dur: TIMING.lift, ridingId: null };
    this.settle(t, p.idx);
    return true;
  }

  // 投げる。向いている方向の、いちばん奥の置ける場所まで飛ぶ(相手の陣地にも)。目はランダムになる
  throwCarry(p) {
    const t = this.die(p.carry);
    const dir = DIRS[p.dir];
    let land = null;
    const foot = this.footLevel(p);
    for (let k = 1; ; k++) {
      const x = p.x + dir.dx * k, z = p.z + dir.dz * k;
      if (!this.inBounds(x, z)) break;
      const s = this.stack(x, z);
      // 足もとより2段以上高いところ(床からなら2段積み・ジャンボ)があれば、その手前で止まる
      const cellLv = s.length && this.die(s[0]).jumbo ? 2 : s.length;
      if (cellLv >= foot + 2 - 0.05 && !this.overwritable(x, z) && !this.lowJumboAt(x, z)) break;
      let ok = (s.length < 2 && !(s.length && this.die(s[0]).jumbo)) || this.overwritable(x, z) || this.clearAt(x, z) || !!this.lowJumboAt(x, z);
      if (t.kind === 'ice' && !t.fromUpper && this.landHeight(x, z) > 0.05) ok = false; // 1段目から持ち上げた氷は床にしか着地しない
      if (this.landHeight(x, z) > 0.95 && this.dropWarned(x, z)) ok = false; // 予告のマスの2段目には投げられない
      if (ok && !this.playerAt(x, z)) land = { x, z };
    }
    let self = false;
    if (!land) {
      const s = this.stack(p.x, p.z);
      if (s.length >= 2 || (s.length && this.die(s[0]).jumbo)) return false;
      land = { x: p.x, z: p.z }; // 投げる先がないので、真上に投げて自分の上に落ちてくる
      self = true;
    }
    Object.assign(t, randomOrientation(this.rng));
    t.state = 'falling';
    const dist = Math.abs(land.x - p.x) + Math.abs(land.z - p.z);
    t.flight = { fx: p.x, fz: p.z, fy: this.walkTop(p.x, p.z) + 1.0, t: 0, dur: TIMING.throwFlight }; // 近くでも遠くでも同じ時間
    t.x = land.x; t.z = land.z;
    t.y = this.landHeight(land.x, land.z); t.vy = 0; // 見た目の着地点と同じ高さ
    t.thrownBy = p.idx;
    delete t.carrier;
    p.carry = null;
    p.action = { fromX: p.x, fromZ: p.z, fromY: this.walkTop(p.x, p.z), elapsed: 0, dur: TIMING.lift, ridingId: null };
    this.events.push({ type: 'throw', player: p.idx, x: land.x, z: land.z });
    return true;
  }

  removeFromCell(d) {
    const s = this.stack(d.x, d.z);
    const i = s.indexOf(d.id);
    if (i >= 0) s.splice(i, 1);
  }

  startPlayerMove(p, nx, nz, dur, ridingId = null) {
    p.action = { fromX: p.x, fromZ: p.z, fromY: this.walkTop(p.x, p.z), elapsed: 0, dur: dur / this.speedOf(p), ridingId };
    p.x = nx; p.z = nz;
  }

  // ---------- 時間経過 ----------
  update(dt) {
    if (this.gameOver) return;
    this.time += dt;

    for (const p of this.players) {
      if (p.action) {
        p.action.elapsed += dt;
        if (p.action.elapsed >= p.action.dur) p.action = null;
      }
      if (p.stun > 0) p.stun = Math.max(0, p.stun - dt);
    }

    for (const d of [...this.dice.values()]) {
      if (!this.dice.has(d.id)) continue;
      if (d.anim) {
        d.anim.elapsed += dt;
        if (d.anim.elapsed >= d.anim.dur) this.endAnim(d);
      }
      switch (d.state) {
        case 'ghost':
          if (this.stack(d.x, d.z).length > 0) {
            this.dice.delete(d.id);
            this.events.push({ type: 'cancel', x: d.x, z: d.z, region: this.region(d.x, d.z) });
            break;
          }
          d.h = Math.min(1, d.h + dt / TIMING.rise);
          if (d.h >= TIMING.ghost) { d.state = 'rising'; this.stack(d.x, d.z).push(d.id); }
          break;
        case 'rising':
          d.h = Math.min(1, d.h + dt / TIMING.rise);
          if (d.h >= 1) d.state = 'idle'; // せり上がりきっても、ここでは消える判定をしない(プレイヤーが動かしたときだけ)
          break;
        case 'sinking': {
          const before = d.h;
          d.h -= dt / (d.jumbo ? TIMING.jumboSink : TIMING.sink);
          if (!d.jumbo && before > CLEAR_AT && d.h <= CLEAR_AT) { this.dropThrough(d); break; }
          // 原作の仕様: ジャンボが半分以上沈んだ瞬間、内部のチェイン数が1に戻る
          if (d.jumbo && before > 0.5 && d.h <= 0.5) d.chain = 1;
          if (d.h <= 0) { if (d.jumbo) this.finishJumbo(d); else this.finishSink(d); }
          break;
        }
        case 'fading':
          d.fade -= dt / fadeTime(d);
          if (d.fade <= 0) { if (this.levelOf(d) === 0) this.finishSink(d); else { this.removeDie(d); if (d.t !== 1) this.sendOne(d.owner); } }
          break;
        case 'falling':
          this.updateFalling(d, dt);
          break;
      }
    }

    this.updateSpawns(dt);

    // 降ってくる攻撃
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const a = this.pending[i];
      a.delay -= dt;
      if (a.delay > 0) continue;
      this.pending.splice(i, 1);
      if (!this.players[a.to].alive) continue;
      if (a.jumbo) this.dropJumbo(a.to, a.jumbo);
      else this.dropDie(a.to, a);
    }
    // おじゃまダイス: 一定の間隔で、一覧の先頭の1列(1〜3個)を降らせる。
    // 場所が足りなければ上から順に降らせ、残りは同じ列のまま次の回に持ち越す
    this.ojama.forEach((q, pi) => {
      if (!this.players[pi].alive) { q.length = 0; return; }
      this.ojamaTimer[pi] -= dt;
      if (this.ojamaTimer[pi] > 0) return;
      this.ojamaTimer[pi] += ATTACK.waveInterval;
      while (q.length) {
        const col = q[0].col;
        if (!this.dropDie(pi, q[0])) break;
        q.shift();
        if (!q.length || q[0].col !== col) break;
      }
    });

    this.checkLose();
  }

  // 1段目のせり上がりの間隔: 2段目と同じく、10秒から始まり、3分かけて5秒まで短くなる
  spawnInterval() {
    const k = Math.min(1, this.time / 180);
    return 10.0 - 5.0 * k;
  }

  // 2段目に自動で降ってくる間隔: 10秒から始まり、3分かけて5秒まで短くなる
  dropInterval() {
    const k = Math.min(1, this.time / 180);
    return 10.0 - 5.0 * k;
  }

  // ダイスを1個、(x, z) に発生させる。1段目が空いていれば雷のあと地面から生え(true)、
  // ふさがっていれば、おじゃまダイスの一覧に1個で1列として並び、上から降る(false)
  generateAt(ri, x, z, o) {
    if (!this.stack(x, z).length && !this.hasGhost(x, z) && !this.warnings.some((w) => w.x === x && w.z === z)) {
      this.warnings.push({ x, z, t: TIMING.warn, o });
      this.events.push({ type: 'warn', x, z, region: ri });
      return true;
    }
    const col = this.nextCol = (this.nextCol ?? 0) + 1;
    this.ojama[ri].push({ ...o, kind: null, col });
    return false;
  }

  // 対戦の自然発生(原作「バーサスモード」のダイス生成ルール)
  updateVsSpawns(dt) {
    // 時間経過: 一定時間ごとに、全員のフィールドの対称な位置へ同じ目を1個ずつ
    this.autoTimer -= dt;
    if (this.autoTimer <= 0) {
      this.autoTimer += this.spawnInterval();
      const r0 = this.regions[0];
      const u = Math.floor(this.rng() * Math.max(r0.w, r0.d)), v = Math.floor(this.rng() * Math.min(r0.w, r0.d));
      const o = randomOrientation(this.rng);
      this.regions.forEach((r, i) => {
        if (!this.players[i].alive) return;
        const c = localCell(r, u, v);
        this.generateAt(i, c.x, c.z, { ...o });
      });
    }
    // 個数依存: 1段目のダイスが少なければ、地面から数個生える
    this.refillTimer -= dt;
    if (this.refillTimer <= 0) {
      this.refillTimer += REFILL.interval;
      this.regions.forEach((r, i) => {
        if (!this.players[i].alive) return;
        let dice = 0, empty = 0;
        for (let z = r.z0; z < r.z0 + r.d; z++) for (let x = r.x0; x < r.x0 + r.w; x++) {
          const s = this.stack(x, z);
          if (s.length) { if (!ACTIVE(this.die(s[0]).state)) dice++; }
          else if (this.hasGhost(x, z) || this.warnings.some((w) => w.x === x && w.z === z)) dice++; // これから生えるぶん
          else empty++;
        }
        if (dice >= REFILL.minDice || empty < REFILL.minEmpty) return;
        for (let k = 0; k < REFILL.count; k++) {
          const c = this.randomEmptyCell(i);
          if (c) this.generateAt(i, c.x, c.z, randomOrientation(this.rng));
        }
      });
    }
  }

  updateSpawns(dt) {
    if (this.players.length > 1) this.updateVsSpawns(dt);
    else this.regions.forEach((r, i) => {
      if (!this.players[i].alive) return;
      // 2段目への自動落下: 1段だけのダイスの上に予兆を出す
      r.dropTimer -= dt;
      if (r.dropTimer <= 0) {
        r.dropTimer = this.dropInterval();
        const c = this.randomDropCell(i);
        if (c) {
          this.warnings.push({ x: c.x, z: c.z, t: TIMING.dropWarn, kind: 'drop' });
          this.events.push({ type: 'dropWarn', x: c.x, z: c.z, region: i });
        }
      }
      r.spawnTimer -= dt;
      if (r.spawnTimer > 0) return;
      r.spawnTimer = this.spawnInterval();
      const c = this.randomEmptyCell(i);
      if (c) {
        this.warnings.push({ x: c.x, z: c.z, t: TIMING.warn });
        this.events.push({ type: 'warn', x: c.x, z: c.z, region: i });
      }
    });
    for (let i = this.warnings.length - 1; i >= 0; i--) {
      const w = this.warnings[i];
      w.t -= dt;
      if (w.t > 0) continue;
      this.warnings.splice(i, 1);
      if (w.kind === 'drop') {
        if (this.vanishingAt(w.x, w.z)) continue; // 下が消えかけなら降らせない
        // 予兆どおりに上から降ってくる(下のダイスが動いていれば、床に落ちて1段目になる)
        const o = randomOrientation(this.rng);
        const d = { id: this.nextId++, x: w.x, z: w.z, ...o, state: 'falling', h: 1, y: DROP_HEIGHT * 0.6, vy: 0, chain: 0, owner: null, anim: null, auto: true }; // 予告のあと、ストンと落ちる
        this.dice.set(d.id, d);
        continue;
      }
      if (this.stack(w.x, w.z).length === 0 && !this.hasGhost(w.x, w.z)) {
        this.addGhost(w.x, w.z, w.o);
        this.events.push({ type: 'strike', x: w.x, z: w.z, region: this.region(w.x, w.z) });
      }
    }
  }

  checkLose() {
    this.regions.forEach((r, i) => {
      const p = this.players[i];
      if (!p.alive) return;
      let full = true;
      for (let z = r.z0; z < r.z0 + r.d && full; z++)
        for (let x = r.x0; x < r.x0 + r.w; x++) {
          const s = this.stack(x, z);
          if (this.loseRule === 'floor') {
            if (s.length === 0 || this.die(s[0]).state === 'sinking') { full = false; break; }
          } else {
            const lower = s.length ? this.die(s[0]) : null;
            if (!lower) { full = false; break; }
            if (lower.jumbo) { if (ACTIVE(lower.state)) { full = false; break; } continue; }
            if (s.length < 2 || ACTIVE(lower.state) || ACTIVE(this.die(s[1]).state)) { full = false; break; }
          }
        }
      if (full) {
        p.alive = false;
        p.action = null;
        if (p.carry != null) { this.dice.delete(p.carry); p.carry = null; }
        this.events.push({ type: 'out', player: i });
        if (this.gameOver || this.players.length === 1) this.events.push({ type: 'gameover' });
      }
    });
  }

  // 透明になった沈みかけの上のダイスは、自動で落ちて下を潰す。
  // 落ちたダイスは、同じ目で条件を満たせばチェイン(予約チェイン: チェイン数が2増える)
  dropThrough(d) {
    const s = this.stack(d.x, d.z);
    if (s.length < 2) return;
    const upper = this.die(s[1]);
    if (!upper || upper.state !== 'idle' || upper.anim) return;
    const owner = d.owner ?? this.region(d.x, d.z);
    this.removeDie(d);
    this.sendOne(owner); // 沈みきったのと同じ扱い
    this.events.push({ type: 'crush', x: upper.x, z: upper.z });
    this.settle(upper, owner, true);
    if (upper.state === 'sinking') this.events.push({ type: 'reserve', x: upper.x, z: upper.z, chain: upper.chain, player: owner });
  }

  // ジャンボが沈みきった: そのとき所有権を持っていた人の次のプレイヤーへ、1つ大きい目のジャンボを送る(6なら2に戻る。原作どおり)。
  // 上に置かれていたダイスは床に降り、そこで消える判定をする
  finishJumbo(j) {
    const owner = j.owner ?? this.region(j.x, j.z);
    const cells = this.footprint(j);
    this.removeDie(j);
    this.sendJumbo(owner, j.t >= 6 ? 2 : j.t + 1);
    for (const [x, z] of cells) {
      if (!this.inBounds(x, z)) continue;
      const u = this.topDie(x, z);
      if (u && u.state === 'idle' && !u.anim) this.settle(u, owner, true);
    }
  }

  finishSink(d) {
    const { x, z } = d;
    const lowerValue = d.t;
    const chain = d.chain;
    const owner = d.owner ?? this.region(x, z);
    this.removeDie(d);
    if (lowerValue !== 1) this.sendOne(owner); // ハッピーワンで消えた1は送らない
    const s = this.stack(x, z);
    if (s.length === 0) return;
    const upper = this.die(s[0]);
    if (upper.state !== 'idle' || upper.anim) return;
    if (upper.t === lowerValue && upper.t !== 1) {
      // 予約チェイン: チェイン数が2増える
      upper.state = 'sinking';
      upper.h = 1;
      upper.chain = chain + 2;
      upper.owner = owner;
      const links = this.linkCount(this.component(upper));
      this.addScore(owner, upper.t, links, upper.chain, 1);
      this.events.push({ type: 'reserve', x, z, chain: upper.chain, player: owner });
    } else {
      this.settle(upper, null);
    }
  }

  // ---------- 攻撃 ----------
  nextAlive(pi) {
    const n = this.players.length;
    for (let k = 1; k < n; k++) {
      const j = (pi + k) % n;
      if (this.players[j].alive) return j;
    }
    return -1;
  }

  // 消した目とCS(その1回の点数)から攻撃表を引いて、狙う相手の一覧の後ろに並べる
  sendAttack(pi, value, cs, snatch = false) {
    if (this.players.length < 2) return;
    const p = this.players[pi];
    const { normal, special } = attackFor(p.type, value, cs, snatch);
    const n = normal + special;
    const to = this.nextAlive(pi);
    if (n <= 0 || to < 0) return;
    const kind = TYPES[p.type]?.dice ?? null;
    const q = this.ojama[to];
    const col = this.nextCol = (this.nextCol ?? 0) + 1;
    for (let i = 0; i < n; i++) {
      // 目は送った時点で決まる: 1〜消した目のどれか
      const o = spin(orientationWithTop(1 + Math.floor(this.rng() * value)), Math.floor(this.rng() * 4));
      q.push({ ...o, kind: i >= normal ? kind : null, col });
    }
    this.events.push({ type: 'attack', from: pi, to, n, kind, special });
  }

  // 沈みきった・踏みつぶしたダイス1個ごとに、狙う相手へ普通のダイスを1個送る(原作「バーサスモード」のダイス生成ルール)
  sendOne(pi) {
    if (pi == null || pi < 0 || this.players.length < 2) return;
    const to = this.nextAlive(pi);
    if (to < 0) return;
    const r = this.regions[to];
    const free = this.generateAt(to, r.x0 + Math.floor(this.rng() * r.w), r.z0 + Math.floor(this.rng() * r.d), randomOrientation(this.rng));
    this.events.push({ type: 'sendOne', from: pi, to, ground: free });
  }

  // ジャンボダイスがマップ上にあるか。落下待ちと、沈みかけも数える
  hasJumbo() {
    if (this.pending.some((a) => a.jumbo)) return true;
    for (const d of this.dice.values()) if (d.jumbo) return true;
    return false;
  }

  sendJumbo(pi, v) {
    if (this.players.length < 2 || v > 6) return false;
    if (this.hasJumbo()) return false; // ジャンボダイスはマップ上に1つだけ
    const to = this.nextAlive(pi);
    if (to < 0) return false;
    this.pending.push({ to, delay: 0.6, jumbo: v });
    this.events.push({ type: 'jumbo', from: pi, to, v });
    return true;
  }

  // ダイスを持ち上げているプレイヤーがいるマスか
  carrierAt(x, z) { return this.players.find((p) => p.alive && p.carry != null && p.x === x && p.z === z) ?? null; }

  // 上から降らせてよいマスか(原作「落下ダイスの仕様」)。次のマスには降らない:
  // 2段目まで積まれている(落下中のものも数える)・沈みかけや消えかけがある・せり上がっている途中・ダイスを持ち上げている人がいる
  canDropAt(x, z) {
    const s = this.stack(x, z);
    if (s.length >= 2 || (s.length && this.die(s[0]).jumbo) || this.vanishingAt(x, z)) return false;
    if (this.hasGhost(x, z) || s.some((id) => this.die(id).state === 'rising')) return false;
    if (this.carrierAt(x, z)) return false;
    let n = s.length;
    for (const d of this.dice.values()) if (d.state === 'falling' && !d.jumbo && d.x === x && d.z === z) n++;
    return n < 2;
  }

  fallingAt(x, z) {
    for (const d of this.dice.values()) if (d.state === 'falling' && !d.jumbo && d.x === x && d.z === z) return true;
    return false;
  }

  // o: 降らせるダイス({t, n, e, kind})。目が決まっていなければランダム。場所がなければ false
  dropDie(ri, o0 = null) {
    const kind = o0?.kind ?? null;
    const r = this.regions[ri];
    // 落ちるマスは、左の列から右の列へ、列の中は奥から手前へ順に見て、最初に空いているところ(原作の並び)
    let c = null;
    for (let x = r.x0; x < r.x0 + r.w && !c; x++)
      for (let z = r.z0; z < r.z0 + r.d; z++) {
        if (!this.canDropAt(x, z) || this.fallingAt(x, z)) continue; // 落下中のものがあるマスは避ける
        c = { x, z };
        break;
      }
    if (!c) return false;
    const o = o0?.t ? { t: o0.t, n: o0.n, e: o0.e } : randomOrientation(this.rng);
    const d = { id: this.nextId++, x: c.x, z: c.z, ...o, state: 'falling', h: 1, y: DROP_HEIGHT, vy: OJAMA_FALL, chain: 0, owner: null, anim: null, slow: OJAMA_FALL };
    if (kind) d.kind = kind;
    this.dice.set(d.id, d);
    return true;
  }

  dropJumbo(ri, v) {
    const r = this.regions[ri];
    let best = null, bestCost = Infinity;
    for (let z = r.z0; z < r.z0 + r.d - 1; z++)
      for (let x = r.x0; x < r.x0 + r.w - 1; x++) {
        let cost = 0, blocked = false;
        for (const [cx, cz] of [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]]) {
          const s = this.stack(cx, cz);
          if (s.some((id) => this.die(id).jumbo) || this.vanishingAt(cx, cz)) blocked = true;
          cost += s.length;
        }
        if (blocked) continue;
        cost += this.rng() * 0.5;
        if (cost < bestCost) { bestCost = cost; best = { x, z }; }
      }
    if (!best) return;
    const o = orientationWithTop(v);
    const d = { id: this.nextId++, x: best.x, z: best.z, ...o, jumbo: true, state: 'falling', h: 1, y: DROP_HEIGHT + 2, vy: 0, chain: 0, owner: null, anim: null };
    this.dice.set(d.id, d);
  }

  updateFalling(d, dt) {
    if (d.flight) {
      d.flight.t += dt;
      if (d.flight.t < d.flight.dur) return;
      delete d.flight;
      d.y = this.landHeight(d.x, d.z); d.vy = 0; // 飛び終わったらその場で着地(落下で時間が変わらないように)
    }
    d.vy += GRAVITY * dt;
    if (d.slow) d.vy = Math.min(d.vy, fallCap(d));
    d.y -= d.vy * dt;
    if (d.jumbo) {
      if (d.y > 0) return;
      // ジャンボは着地したマスのダイスを押しつぶす
      for (const [x, z] of this.footprint(d)) {
        for (const id of [...this.stack(x, z)]) { const o = this.die(id); if (o) this.removeDie(o); }
        for (const g of [...this.dice.values()]) if (g.state === 'ghost' && g.x === x && g.z === z) this.dice.delete(g.id);
        this.warnings = this.warnings.filter((w) => !(w.x === x && w.z === z));
        this.stack(x, z).push(d.id, d.id);
      }
      d.state = 'idle';
      d.y = 0;
      this.events.push({ type: 'land', jumbo: true, x: d.x, z: d.z, region: this.region(d.x, d.z) });
      return;
    }
    const thrown = d.thrownBy != null;
    // 頭の上にダイスを持ち上げていれば、降ってきたダイス(攻撃・自動落下)を跳ね返せる。跳ね返したダイスは無くなる
    if (d.slow || d.auto) {
      const c = this.carrierAt(d.x, d.z);
      if (c && d.y <= this.topHeight(d.x, d.z) + BOUNCE_HEIGHT) {
        this.dice.delete(d.id);
        this.events.push({ type: 'bounce', player: c.idx, x: d.x, z: d.z });
        return;
      }
    }
    if (!thrown && this.vanishingAt(d.x, d.z)) {
      const ri = this.region(d.x, d.z);
      const r = this.regions[ri];
      const spots = [];
      if (r) for (let z = r.z0; z < r.z0 + r.d; z++) for (let x = r.x0; x < r.x0 + r.w; x++) {
        if (this.canDropAt(x, z) && this.topHeight(x, z) < d.y) spots.push({ x, z });
      }
      if (spots.length) { const c = spots[Math.floor(this.rng() * spots.length)]; d.x = c.x; d.z = c.z; }
      else { this.dice.delete(d.id); return; }
    }
    const top = thrown ? this.landHeight(d.x, d.z) : (this.clearAt(d.x, d.z) ? 0 : this.topHeight(d.x, d.z));
    if (d.y > top) return;
    if (thrown) this.overwrite(d.x, d.z, d.thrownBy); // 投げたダイスは消えかけの2段目を上書きする
    this.crush(d.x, d.z, d.thrownBy); // 透明な沈みかけは潰す
    const s = this.stack(d.x, d.z);
    if (!(thrown && this.lowJumboAt(d.x, d.z)) && (s.length >= 2 || (s.length && this.die(s[0]).jumbo))) {
      // 着地先が埋まっていたら消える
      this.dice.delete(d.id);
      return;
    }
    s.push(d.id);
    d.state = 'idle';
    d.h = 1;
    delete d.y; delete d.vy; delete d.slow;
    this.events.push({ type: 'land', x: d.x, z: d.z, region: this.region(d.x, d.z), kind: d.kind });
    // 鉄ダイスに潰されると気絶(持っていたダイスは落とす)
    if (d.kind === 'iron') {
      for (const p of this.players) {
        if (!p.alive || p.x !== d.x || p.z !== d.z) continue;
        p.stun = STUN_TIME;
        p.action = null;
        this.dropCarry(p);
        this.events.push({ type: 'stun', player: p.idx });
      }
    }
    if (d.thrownBy != null) { const by = d.thrownBy; delete d.thrownBy; this.settle(d, by); }
    else if (d.auto) delete d.auto; // 自動で降ってきたダイスも、着地では消える判定をしない
  }

  dropCarry(p) {
    if (p.carry == null) return;
    const t = this.die(p.carry);
    p.carry = null;
    if (!t) return;
    delete t.carrier;
    t.state = 'falling';
    t.y = this.walkTop(p.x, p.z) + 1; t.vy = 0;
    // 近くの空いているマスに落とす
    const cells = [[p.x, p.z], ...Object.values(DIRS).map((v) => [p.x + v.dx, p.z + v.dz])];
    const c = cells.find(([x, z]) => this.inBounds(x, z) && this.stack(x, z).length < 2 && !(this.stack(x, z).length && this.die(this.stack(x, z)[0]).jumbo));
    if (!c) { this.dice.delete(t.id); return; }
    t.x = c[0]; t.z = c[1];
  }

  // ---------- 消える判定 ----------
  neighbors(d) {
    const out = [];
    const cells = this.footprint(d);
    const inFoot = (x, z) => cells.some(([a, b]) => a === x && b === z);
    const levels = d.jumbo ? [0, 1] : [this.matchLevel(d)];
    for (const [cx, cz] of cells)
      for (const k in DIRS) {
        const nx = cx + DIRS[k].dx, nz = cz + DIRS[k].dz;
        if (!this.inBounds(nx, nz) || inFoot(nx, nz)) continue;
        const s = this.stack(nx, nz);
        for (const lv of levels) {
          const id = s[lv];
          if (id != null && id !== d.id) {
            const o = this.die(id);
            // ジャンボは1段目・2段目どちらのダイスともつながる
            if (o.jumbo || lv === this.matchLevel(o)) out.push(o);
          }
          // 沈みかけのジャンボの上のダイスは、2段目のダイスとつながる
          if (lv === 1 && s[2] != null && s[2] !== d.id && !d.jumbo) out.push(this.die(s[2]));
        }
      }
    return out;
  }

  // 同じ目でつながっているダイス(消えかけも含む)
  component(start) {
    const v = start.t;
    const seen = new Set([start.id]);
    const out = [start];
    const q = [start];
    while (q.length) {
      const d = q.pop();
      for (const o of this.neighbors(d)) {
        if (seen.has(o.id) || o.t !== v || o.anim) continue;
        if (o.state !== 'idle' && !ACTIVE(o.state)) continue;
        seen.add(o.id);
        out.push(o);
        q.push(o);
      }
    }
    return out;
  }

  // リンク数(ジャンボは8個分、半分以上沈んでいれば4個分)
  linkCount(comp) {
    let n = 0;
    for (const o of comp) n += o.jumbo ? (o.state === 'sinking' && o.h <= 0.5 ? JUMBO_LINKS.half : JUMBO_LINKS.full) : 1;
    return n;
  }

  vanish(o, chain, owner) {
    o.chain = chain;
    o.owner = owner;
    if (o.jumbo) {
      o.state = 'sinking'; o.h = 1;
      this.events.push({ type: 'jumboVanish', player: owner, v: o.t });
    } else if (this.levelOf(o) === 0 && o.t !== 1) { // 1(ハッピーワン)は沈まずに消える
      o.state = 'sinking'; o.h = 1;
    } else {
      o.state = 'fading'; o.fade = 1;
    }
  }

  // reserve: 予約チェイン(沈みかけの上から落ちてきた)。チェイン数が2増え、最初の1回でも2チェイン目から数える
  settle(d, by, reserve = false) {
    if (!this.dice.has(d.id) || d.state !== 'idle' || d.anim) return;
    const lv = this.levelOf(d);
    if (lv < 0) return;
    if (lv >= 1 && this.die(this.stack(d.x, d.z)[0]).state !== 'idle') return; // 沈みかけ(ジャンボも)の上は、下が消えたときに判定
    const owner = by ?? this.region(d.x, d.z);

    if (d.t === 1) {
      if (by != null) this.checkHappyOne(d, by);
      return;
    }

    const comp = this.component(d);
    const active = comp.filter((o) => ACTIVE(o.state));
    const fresh = comp.filter((o) => o.state === 'idle');

    const links = this.linkCount(comp);
    // 消えかけているのがジャンボだけのときは、リンク数(ジャンボ換算)が目の数以上でないとチェインにならない
    // チェインも、消えかけを含めて目の数以上つながっていないと起きない(4なら合計4個)
    // (ジャンボはリンク数で数える: 8個分、半分以上沈んでいれば4個分)
    const canChain = active.length > 0 && links >= d.t;

    if (canChain) {
      const chain = Math.max(...active.map((o) => o.chain)) + (reserve ? 2 : 1);
      for (const o of fresh) this.vanish(o, chain, owner);
      const snatch = active.some((o) => o.owner != null && o.owner !== owner);
      // つながっている1段目の沈みかけは、少し浮き上がる(2段目の消えかけは1個ずつ別に数えるので変えない)
      for (const o of active) if (o.state === 'sinking' && !o.jumbo) o.h = Math.min(1, o.h + TIMING.chainLift / TIMING.sink);
      for (const o of active) o.owner = owner; // チェインの所有権が移る(スナッチの判定は、移ったその1回だけ)
      this.addScore(owner, d.t, links, chain, fresh.length, snatch);
      this.events.push({ type: 'chain', x: d.x, z: d.z, chain, value: d.t, player: owner, snatch });
    } else if (active.length === 0 && comp.length >= d.t) {
      // バニッシュに必要な個数は、ジャンボも1個として数える
      const chain = reserve ? 2 : 1;
      for (const o of comp) this.vanish(o, chain, owner);
      this.addScore(owner, d.t, links, chain, comp.length);
      this.events.push({ type: 'vanish', x: d.x, z: d.z, value: d.t, links, player: owner });
    }
  }

  checkHappyOne(d, pi) {
    if (!this.neighbors(d).some((o) => ACTIVE(o.state))) return;
    const p = this.players[pi];
    const ps = this.stack(p.x, p.z);
    const underFoot = ps.length ? ps[ps.length - 1] : null;
    let count = 0;
    for (const o of this.dice.values()) {
      if (o.t !== 1 || o.state !== 'idle' || o.anim || o.jumbo || o.id === underFoot) continue;
      if (this.region(o.x, o.z) !== pi) continue;
      this.vanish(o, 1, pi);
      count++;
    }
    if (count === 0) return;
    p.score += count;
    p.vanished += count;
    p.bestChainScore = Math.max(p.bestChainScore, count);
    this.events.push({ type: 'happy', count, player: pi });
    // 最初のハッピーワンでジャンボ(ほかのジャンボが出ているあいだは送れず、次のハッピーワンに持ち越し)
    if (!p.happyDone && this.sendJumbo(pi, 2)) p.happyDone = true;
  }

  // スコア = 目 × リンク数 × チェイン数。この1回ぶんの点数がチェインスコア(CS)で、攻撃もこれで決まる
  addScore(pi, value, links, chain, diceCount, snatch = false) {
    const p = this.players[pi];
    if (!p) return;
    const pts = value * links * chain;
    p.score += pts;
    p.bestChainScore = Math.max(p.bestChainScore, pts); // MCS = 1回で取った点数の最大
    p.maxChain = Math.max(p.maxChain, chain);
    p.vanished += diceCount;
    this.events.push({ type: 'score', pts, value, links, chain, player: pi });
    this.sendAttack(pi, value, pts, snatch);
  }

  // ---------- CPUの先読み用 ----------
  // 盤面のコピー(先読みで動かしても元の盤面は変わらない)
  clone() {
    const b = Object.create(Board.prototype);
    b.rng = makeRng(12345);
    b.width = this.width; b.depth = this.depth; b.loseRule = this.loseRule;
    b.regions = this.regions.map((r) => ({ ...r }));
    b.regionOf = this.regionOf;
    b.cells = this.cells.map((c) => c.slice());
    b.dice = new Map();
    for (const [id, d] of this.dice) b.dice.set(id, d.anim ? { ...d, anim: { ...d.anim } } : { ...d });
    b.nextId = this.nextId; b.time = this.time;
    b.warnings = this.warnings.map((w) => ({ ...w }));
    b.pending = []; b.events = [];
    b.players = this.players.map((p) => ({ ...p, action: null }));
    b.ojama = b.players.map(() => []); b.ojamaTimer = b.players.map(() => 0);
    return b;
  }

  // 1手を一瞬で動かし、転がり・押しの結果(消える判定)まで進める
  // act: 'N' などの移動 / 'jN' などのジャンプ / 'lift'(持ち上げ・投げ)
  doAct(pi, act) {
    if (act === 'lift') return this.lift(pi);
    if (act === 'jC') return this.jump(pi, null);
    if (act[0] === 'j') return this.jump(pi, act[1]);
    return this.move(pi, act);
  }

  // 先読み用: その手が明らかに無意味・無効なら false(盤面は変えない)。
  // ジャンプは「段差を跳び乗る」「ダイスごと跳んで積む」ときだけ意味があるので、それ以外は歩きと同じとみなして省く
  mayAct(pi, act) {
    const p = this.players[pi];
    if (act === 'lift') {
      if (p.carry != null) return true;
      const dir = DIRS[p.dir];
      const nx = p.x + dir.dx, nz = p.z + dir.dz;
      if (!this.inBounds(nx, nz) || this.region(nx, nz) !== pi) return false;
      const t = this.topDie(nx, nz);
      return !!t && t.state === 'idle' && !t.jumbo && t.kind !== 'iron' && t.kind !== 'ghost' && this.liftReach(t, this.footLevel(p));
    }
    if (act[0] !== 'j') return true;
    if (p.carry != null) return false;
    const s0 = this.walkDie(p.x, p.z);
    const onDie = !!s0 && s0.state === 'idle' && this.movable(s0) && this.topDie(p.x, p.z) === s0;
    // その場でダイスごと跳ぶのは、着地で消えそうなとき(隣に同じ目、または1で隣が沈みかけ)だけ試す
    if (act === 'jC') return onDie && this.neighbors(s0).some((o) => (s0.t === 1 ? o.state === 'sinking' || o.state === 'fading' : o.t === s0.t));
    const dir = DIRS[act[1]];
    const nx = p.x + dir.dx, nz = p.z + dir.dz;
    if (!this.inBounds(nx, nz) || this.region(nx, nz) !== pi) return false;
    const cur = this.walkTop(p.x, p.z), nb = this.topHeight(nx, nz);
    // ダイスごと跳ぶ(1段目の上から2マス先へ、または隣へ積む)ときだけ試す
    return onDie && (this.baseHeight(s0) < 0.05 || (this.stack(nx, nz).length === 1 && Math.abs(nb - (this.baseHeight(s0) + 1)) < 0.05));
  }

  simMove(pi, act) {
    if (!this.doAct(pi, act)) return false;
    this.players[pi].action = null;
    for (let i = 0; i < 20; i++) { // 氷がぶつかって次の氷が動き出すこともあるので、止まるまで繰り返す
      const moving = [...this.dice.values()].filter((d) => d.anim);
      if (!moving.length) break;
      for (const d of moving) if (d.anim) this.endAnim(d);
    }
    // 投げたダイスは、すぐ着地させる
    for (const d of [...this.dice.values()]) {
      if (d.state === 'falling' && d.thrownBy != null) for (let i = 0; i < 10 && d.state === 'falling'; i++) this.updateFalling(d, 0.5);
    }
    return true;
  }

  footDie(pi = 0) {
    const p = this.players[pi];
    return this.walkDie(p.x, p.z);
  }

  // そのプレイヤーに降ってくる予定の攻撃(予告): 普通のダイスの数、特殊ダイスの種類ごとの数、ジャンボの目
  // list: 降る順の [目, 種類, 列の先頭なら1] の一覧
  incoming(pi) {
    if (this.remote) return this.players[pi]?.incoming || { list: [], jumbo: 0 }; // 通信で受け取った盤面
    const out = { list: (this.ojama?.[pi] || []).map((o, i, q) => [o.t, o.kind || 0, i === 0 || q[i - 1].col !== o.col ? 1 : 0]), jumbo: 0 };
    for (const a of this.pending) if (a.to === pi && a.jumbo) out.jumbo = a.jumbo;
    return out;
  }

  // ---------- 通信用 ----------
  snapshot() {
    const ST = { idle: 0, rising: 1, ghost: 2, sinking: 3, fading: 4, falling: 5, carried: 6 };
    const KIND = { ice: 1, ghost: 2, magnet: 3, iron: 4 };
    const dice = [];
    for (const d of this.dice.values()) {
      const a = d.anim;
      dice.push([d.id, d.x, d.z, d.t, d.n, d.e, ST[d.state], +d.h.toFixed(3), this.levelOf(d), d.chain, d.fade != null ? +d.fade.toFixed(3) : 0,
        d.y != null ? +d.y.toFixed(3) : 0, d.vy != null ? +d.vy.toFixed(2) : 0, d.jumbo ? 1 : 0,
        a ? [a.type, a.dir, a.from.x, a.from.z, a.from.t, a.from.n, a.from.e, a.from.base, +a.elapsed.toFixed(3), a.dur, a.rolls ?? 1, a.clear ?? 0] : 0, d.owner ?? -1,
        KIND[d.kind] ?? 0, d.carrier ?? -1, d.slow ? fallCap(d) : 0,
        d.flight ? [d.flight.fx, d.flight.fz, d.flight.fy, +d.flight.t.toFixed(3), d.flight.dur] : 0]);
    }
    return {
      w: this.width, d: this.depth, time: +this.time.toFixed(2),
      regions: this.regions.map(({ x0, z0, w, d }) => [x0, z0, w, d]),
      players: this.players.map((p) => ({
        x: p.x, z: p.z, alive: p.alive, score: p.score, vanished: p.vanished, maxChain: p.maxChain, bestChainScore: p.bestChainScore,
        type: p.type, dir: p.dir, stun: +p.stun.toFixed(2), carry: p.carry, incoming: this.incoming(p.idx),
        action: p.action ? { ...p.action, elapsed: +p.action.elapsed.toFixed(3) } : null,
      })),
      dice,
      warnings: this.warnings.map((w) => [w.x, w.z, +w.t.toFixed(2), w.kind === 'drop' ? 1 : 0]),
    };
  }

  // スナップショットから表示用の盤面を作る(クライアント側)
  static fromSnapshot(s) {
    const ST = ['idle', 'rising', 'ghost', 'sinking', 'fading', 'falling', 'carried'];
    const KIND = [null, 'ice', 'ghost', 'magnet', 'iron'];
    const b = Object.create(Board.prototype);
    b.width = s.w; b.depth = s.d; b.time = s.time;
    b.regions = s.regions.map(([x0, z0, w, d]) => ({ x0, z0, w, d }));
    b.cells = Array.from({ length: s.w * s.d }, () => []);
    b.regionOf = new Int8Array(s.w * s.d).fill(-1);
    b.regions.forEach((r, i) => { for (let z = r.z0; z < r.z0 + r.d; z++) for (let x = r.x0; x < r.x0 + r.w; x++) b.regionOf[z * s.w + x] = i; });
    b.players = s.players.map((p, i) => ({ idx: i, ...p, action: p.action ? { ...p.action } : null }));
    b.dice = new Map();
    b.events = [];
    b.pending = [];
    b.remote = true;
    b.ojama = b.players.map(() => []); b.ojamaTimer = b.players.map(() => 0);
    b.warnings = s.warnings.map(([x, z, t, k]) => (k ? { x, z, t, kind: 'drop' } : { x, z, t }));
    const rows = [...s.dice].sort((a, c) => a[8] - c[8]);
    for (const r of rows) {
      const [id, x, z, t, n, e, st, h, lv, chain, fade, y, vy, jumbo, a, owner, kind, carrier, slow, fl] = r;
      const d = { id, x, z, t, n, e, state: ST[st], h, chain, owner: owner >= 0 ? owner : null, anim: null };
      if (kind) d.kind = KIND[kind];
      if (carrier >= 0) d.carrier = carrier;
      if (slow) d.slow = slow === 1 ? true : slow;
      if (fl) d.flight = { fx: fl[0], fz: fl[1], fy: fl[2], t: fl[3], dur: fl[4] };
      if (fade) d.fade = fade;
      if (ST[st] === 'falling') { d.y = y; d.vy = vy; }
      if (jumbo) d.jumbo = true;
      if (a) d.anim = { type: a[0], dir: a[1], from: { x: a[2], z: a[3], t: a[4], n: a[5], e: a[6], base: a[7] }, elapsed: a[8], dur: a[9], rolls: a[10] ?? 1, clear: a[11] ?? 0 };
      b.dice.set(id, d);
      if (lv < 0) continue;
      if (jumbo && ST[st] !== 'falling') { for (const [fx, fz] of [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]]) b.cells[fz * s.w + fx].push(id, id); }
      else b.cells[z * s.w + x][lv] = id;
    }
    for (const c of b.cells) for (let i = c.length - 1; i >= 0; i--) if (c[i] == null) c.splice(i, 1);
    return b;
  }

  // 次のスナップショットが届くまで、見た目だけ進める
  visualUpdate(dt) {
    this.time += dt;
    for (const p of this.players) {
      if (p.action) p.action.elapsed = Math.min(p.action.dur, p.action.elapsed + dt);
      if (p.stun > 0) p.stun = Math.max(0, p.stun - dt);
    }
    for (const w of this.warnings) w.t = Math.max(0, w.t - dt);
    for (const d of this.dice.values()) {
      if (d.anim) d.anim.elapsed = Math.min(d.anim.dur, d.anim.elapsed + dt);
      if (d.state === 'rising' || d.state === 'ghost') d.h = Math.min(1, d.h + dt / TIMING.rise);
      else if (d.state === 'sinking') d.h = Math.max(0, d.h - dt / (d.jumbo ? TIMING.jumboSink : TIMING.sink));
      else if (d.state === 'fading') d.fade = Math.max(0, d.fade - dt / fadeTime(d));
      else if (d.state === 'falling' && d.flight) d.flight.t = Math.min(d.flight.dur, d.flight.t + dt);
      else if (d.state === 'falling') { d.vy += GRAVITY * dt; if (d.slow) d.vy = Math.min(d.vy, fallCap(d)); d.y = Math.max(d.jumbo ? 0 : this.topHeight(d.x, d.z), d.y - d.vy * dt); }
    }
  }
}

// 練習モード(6×6、ひとり)
export class Field extends Board {
  constructor({ seed = Date.now(), initialDice = 10, type = 'allround' } = {}) {
    super({ seed, width: SIZE, depth: SIZE, regions: [{ x0: 0, z0: 0, w: SIZE, d: SIZE }], initialDice, loseRule: 'floor', types: [type] });
  }
  get player() { return this.players[0]; }
  get score() { return this.players[0].score; }
  get vanished() { return this.players[0].vanished; }
  get maxChain() { return this.players[0].maxChain; }
  get bestChainScore() { return this.players[0].bestChainScore; }
  get spawnTimer() { return this.regions[0].spawnTimer; }
  set spawnTimer(v) { this.regions[0].spawnTimer = v; this.regions[0].dropTimer = Math.max(this.regions[0].dropTimer, v); }
  canAct() { return super.canAct(0); }
  // move('E') でも move(0, 'E') でも呼べる(画面からは後者で呼ばれる)
  move(a, b) { return b === undefined ? super.move(0, a) : super.move(a, b); }
  settle(d, by, reserve) { return super.settle(d, by === true ? 0 : by === false ? null : by, reserve); }
}
