// ダイスロール・バトル — フィールドのゲームロジック
// 描画に依存しない純粋なJS。ステップ2でサーバー側でも同じものを動かす。

export const SIZE = 6;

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
  rise: 2.2, // せり上がりにかかる秒数
  warn: 1.3, // 雷の予兆からせり上がり開始までの秒数
  ghost: 0.3, // せり上がりのうち、透明(すり抜け・上に置ける)な割合
  sink: 6.0, // 1段目で消えたダイスが沈みきるまでの秒数
  fade: 0.6, // 2段目で消えたダイスが消えるまでの秒数
};

const STEP_UP = 0.5; // これ以下の段差なら歩いて上れる
const ROLL_ONTO = 0.5; // 沈みかけのダイスがこの高さ以下なら上に転がして乗せられる

// シード付き乱数(オンライン時に全員で同じ結果にするため)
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

// ランダムな正しい向きを作る
function randomOrientation(rng) {
  let o = { t: 1, n: 2, e: 3 };
  const steps = 4 + Math.floor(rng() * 8);
  const keys = ['N', 'S', 'E', 'W'];
  for (let i = 0; i < steps; i++) o = rollOrientation(o, keys[Math.floor(rng() * 4)]);
  return o;
}

export class Field {
  constructor({ seed = Date.now(), initialDice = 10 } = {}) {
    this.rng = makeRng(seed);
    this.cells = Array.from({ length: SIZE * SIZE }, () => []); // 下から順のダイスid
    this.dice = new Map();
    this.nextId = 1;
    this.player = { x: 0, z: 0, action: null };
    this.time = 0;
    this.score = 0;
    this.vanished = 0;
    this.maxChain = 0;
    this.chainScore = 0; // 今続いている一連のチェインのスコア
    this.bestChainScore = 0; // MCS
    this.spawnTimer = 0;
    this.warnings = []; // せり上がり予定のマス {x, z, t}
    this.gameOver = false;
    this.events = [];

    for (let i = 0; i < initialDice; i++) {
      const c = this.randomEmptyCell();
      if (!c) break;
      this.addDie(c.x, c.z, 'idle', 1);
    }
    const start = this.randomEmptyCell();
    if (start) { this.player.x = start.x; this.player.z = start.z; }
  }

  // ---------- 基本 ----------
  inBounds(x, z) { return x >= 0 && z >= 0 && x < SIZE && z < SIZE; }
  stack(x, z) { return this.cells[z * SIZE + x]; }
  die(id) { return this.dice.get(id); }

  addDie(x, z, state, h) {
    const o = randomOrientation(this.rng);
    const d = { id: this.nextId++, x, z, ...o, state, h, chain: 0, anim: null };
    this.dice.set(d.id, d);
    this.stack(x, z).push(d.id);
    return d;
  }

  removeDie(d) {
    const s = this.stack(d.x, d.z);
    const i = s.indexOf(d.id);
    if (i >= 0) s.splice(i, 1);
    this.dice.delete(d.id);
  }

  // セルの一番上の高さ
  topHeight(x, z) {
    const s = this.stack(x, z);
    if (s.length === 0) return 0;
    const lower = this.die(s[0]);
    if (s.length === 1) return lower.h;
    return lower.h + this.die(s[1]).h;
  }

  // ダイスの底の高さ
  baseHeight(d) {
    const s = this.stack(d.x, d.z);
    return s.indexOf(d.id) === 1 ? this.die(s[0]).h : 0;
  }

  isFloorDie(d) { return this.stack(d.x, d.z)[0] === d.id; }

  randomEmptyCell() {
    const empty = [];
    for (let z = 0; z < SIZE; z++)
      for (let x = 0; x < SIZE; x++)
        if (this.stack(x, z).length === 0 && !(x === this.player.x && z === this.player.z) && !this.warnings.some((w) => w.x === x && w.z === z) && !this.hasGhost(x, z)) empty.push({ x, z });
    if (empty.length === 0) return null;
    return empty[Math.floor(this.rng() * empty.length)];
  }

  hasGhost(x, z) {
    for (const d of this.dice.values()) if (d.state === 'ghost' && d.x === x && d.z === z) return true;
    return false;
  }

  // 透明なせり上がりダイス(マスには入れず、すり抜けられる)
  addGhost(x, z) {
    const o = randomOrientation(this.rng);
    const d = { id: this.nextId++, x, z, ...o, state: 'ghost', h: 0, chain: 0, anim: null };
    this.dice.set(d.id, d);
    return d;
  }

  // ---------- 操作 ----------
  canAct() { return !this.gameOver && !this.player.action; }

  move(dirKey) {
    if (!this.canAct()) return false;
    const dir = DIRS[dirKey];
    const p = this.player;
    const nx = p.x + dir.dx, nz = p.z + dir.dz;
    if (!this.inBounds(nx, nz)) return false;

    const curStack = this.stack(p.x, p.z);
    const curTop = this.topHeight(p.x, p.z);
    const nbStack = this.stack(nx, nz);
    const nbTop = this.topHeight(nx, nz);

    // せり上がり中(実体)のダイスの上からは床に降りられない。隣のダイスへは高さに関係なく移れる
    const standing = curStack.length ? this.die(curStack[curStack.length - 1]) : null;
    if (standing && standing.state === 'rising') {
      if (nbStack.length === 0) return false;
      this.startPlayerMove(nx, nz, TIMING.walk);
      return true;
    }

    if (nbTop > curTop + STEP_UP) {
      // 床の上から、目の前の高いダイスを押す
      if (curTop < 0.05 && nbStack.length === 1) return this.tryPush(nx, nz, dirKey);
      return false;
    }

    // ダイスに乗っていて、行き先が低い → 乗っているダイスを転がす
    if (curStack.length > 0 && curTop >= 0.95 && nbTop < curTop - STEP_UP) {
      const rider = this.die(curStack[curStack.length - 1]);
      if (rider.state === 'idle' && !rider.anim && this.canReceiveRoll(nx, nz)) {
        return this.doRoll(rider, nx, nz, dirKey);
      }
    }

    // 歩く
    this.startPlayerMove(nx, nz, TIMING.walk);
    return true;
  }

  canReceiveRoll(x, z) {
    const s = this.stack(x, z);
    if (s.length === 0) return true;
    if (s.length === 1) {
      const d = this.die(s[0]);
      return d.state === 'sinking' && d.h <= ROLL_ONTO;
    }
    return false;
  }

  doRoll(d, nx, nz, dirKey) {
    const fromBase = this.baseHeight(d);
    const from = { x: d.x, z: d.z, t: d.t, n: d.n, e: d.e, base: fromBase };
    this.removeFromCell(d);
    d.x = nx; d.z = nz;
    Object.assign(d, rollOrientation(d, dirKey));
    this.stack(nx, nz).push(d.id);
    d.anim = { type: 'roll', dir: dirKey, from, elapsed: 0, dur: TIMING.roll };
    this.startPlayerMove(nx, nz, TIMING.roll, d.id);
    return true;
  }

  tryPush(x, z, dirKey) {
    const d = this.die(this.stack(x, z)[0]);
    if (d.state !== 'idle' || d.anim || d.h < 0.99) return false;
    const dir = DIRS[dirKey];
    const tx = x + dir.dx, tz = z + dir.dz;
    if (!this.inBounds(tx, tz) || this.stack(tx, tz).length > 0) return false;
    const from = { x: d.x, z: d.z, t: d.t, n: d.n, e: d.e, base: 0 };
    this.removeFromCell(d);
    d.x = tx; d.z = tz;
    this.stack(tx, tz).push(d.id);
    d.anim = { type: 'slide', dir: dirKey, from, elapsed: 0, dur: TIMING.push };
    this.startPlayerMove(x, z, TIMING.push);
    return true;
  }

  removeFromCell(d) {
    const s = this.stack(d.x, d.z);
    s.splice(s.indexOf(d.id), 1);
  }

  startPlayerMove(nx, nz, dur, ridingId = null) {
    const p = this.player;
    p.action = { fromX: p.x, fromZ: p.z, fromY: this.topHeight(p.x, p.z), elapsed: 0, dur, ridingId };
    p.x = nx; p.z = nz;
  }

  // ---------- 時間経過 ----------
  update(dt) {
    if (this.gameOver) return;
    this.time += dt;

    // プレイヤーの移動
    const p = this.player;
    if (p.action) {
      p.action.elapsed += dt;
      if (p.action.elapsed >= p.action.dur) p.action = null;
    }

    // ダイスのアニメと状態
    for (const d of [...this.dice.values()]) {
      if (!this.dice.has(d.id)) continue;
      if (d.anim) {
        d.anim.elapsed += dt;
        if (d.anim.elapsed >= d.anim.dur) {
          d.anim = null;
          this.settle(d, true);
        }
      }
      if (d.state === 'ghost') {
        // 透明なあいだにダイスが置かれたら出現中止
        if (this.stack(d.x, d.z).length > 0) {
          this.dice.delete(d.id);
          this.events.push({ type: 'cancel', x: d.x, z: d.z });
          continue;
        }
        d.h = Math.min(1, d.h + dt / TIMING.rise);
        if (d.h >= TIMING.ghost) {
          // 実体化。プレイヤーが立っていたら持ち上がる
          d.state = 'rising';
          this.stack(d.x, d.z).push(d.id);
        }
      } else if (d.state === 'rising') {
        d.h = Math.min(1, d.h + dt / TIMING.rise);
        if (d.h >= 1) { d.state = 'idle'; this.settle(d, false); }
      } else if (d.state === 'sinking') {
        d.h -= dt / TIMING.sink;
        if (d.h <= 0) this.finishSink(d);
      } else if (d.state === 'fading') {
        d.fade -= dt / TIMING.fade;
        if (d.fade <= 0) this.removeDie(d);
      }
    }

    // チェインが途切れたらリセット
    let anySinking = false;
    for (const d of this.dice.values()) if (d.state === 'sinking') { anySinking = true; break; }
    if (!anySinking) this.chainScore = 0;

    // せり上がり: まず雷で予兆を出し、TIMING.warn 秒後にダイスが出てくる
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = this.spawnInterval();
      const c = this.randomEmptyCell();
      if (c) {
        this.warnings.push({ x: c.x, z: c.z, t: TIMING.warn });
        this.events.push({ type: 'warn', x: c.x, z: c.z });
      }
    }
    for (let i = this.warnings.length - 1; i >= 0; i--) {
      const w = this.warnings[i];
      w.t -= dt;
      if (w.t > 0) continue;
      this.warnings.splice(i, 1);
      // 予兆のあいだにダイスが置かれたら取りやめ
      if (this.stack(w.x, w.z).length === 0) {
        this.addGhost(w.x, w.z);
        this.events.push({ type: 'strike', x: w.x, z: w.z });
      }
    }

    // 1段目が全部埋まったらゲームオーバー
    let filled = 0;
    for (let i = 0; i < this.cells.length; i++) {
      const s = this.cells[i];
      if (s.length > 0 && this.die(s[0]).state !== 'sinking') filled++;
    }
    if (filled >= SIZE * SIZE) {
      this.gameOver = true;
      this.events.push({ type: 'gameover' });
    }
  }

  spawnInterval() {
    // 3.0秒から始まり、3分かけて1.2秒まで短くなる
    const k = Math.min(1, this.time / 180);
    return 3.0 - 1.8 * k;
  }

  finishSink(d) {
    const { x, z } = d;
    const lowerValue = d.t;
    const chain = d.chain;
    this.removeDie(d);
    const s = this.stack(x, z);
    if (s.length === 0) return;
    // 上に乗っていたダイスが床に降りる
    const upper = this.die(s[0]);
    if (upper.state === 'fading') return;
    if (upper.t === lowerValue && upper.t !== 1 && upper.state === 'idle') {
      // 予約チェイン
      upper.state = 'sinking';
      upper.h = 1;
      upper.chain = chain + 1;
      const links = this.component(upper).length;
      this.addScore(upper.t, links, upper.chain, 2, 1);
      this.events.push({ type: 'reserve', x, z, chain: upper.chain });
    } else if (upper.state === 'idle') {
      this.settle(upper, false);
    }
  }

  // ---------- 消える判定 ----------
  // 同じ目で、床にあり、つながっているダイス(沈み中も含む)
  component(start) {
    const v = start.t;
    const seen = new Set([start.id]);
    const out = [start];
    const q = [start];
    while (q.length) {
      const d = q.pop();
      for (const k in DIRS) {
        const nx = d.x + DIRS[k].dx, nz = d.z + DIRS[k].dz;
        if (!this.inBounds(nx, nz)) continue;
        const s = this.stack(nx, nz);
        if (s.length === 0) continue;
        const o = this.die(s[0]);
        if (seen.has(o.id) || o.t !== v || o.anim) continue;
        if (o.state !== 'idle' && o.state !== 'sinking') continue;
        seen.add(o.id);
        out.push(o);
        q.push(o);
      }
    }
    return out;
  }

  settle(d, byPlayer) {
    if (!this.dice.has(d.id) || d.state !== 'idle') return;
    if (!this.isFloorDie(d)) return; // 沈みかけのダイスの上に乗っているあいだは判定しない

    if (d.t === 1) {
      if (byPlayer) this.checkHappyOne(d);
      return;
    }

    const comp = this.component(d);
    const sinking = comp.filter((o) => o.state === 'sinking');
    const fresh = comp.filter((o) => o.state === 'idle');

    if (sinking.length > 0) {
      // チェイン
      const chain = Math.max(...sinking.map((o) => o.chain)) + 1;
      for (const o of fresh) { o.state = 'sinking'; o.chain = chain; o.h = 1; }
      this.addScore(d.t, comp.length, chain, 1, fresh.length);
      this.events.push({ type: 'chain', x: d.x, z: d.z, chain, value: d.t });
    } else if (comp.length >= d.t) {
      // バニッシュ
      for (const o of comp) { o.state = 'sinking'; o.chain = 1; o.h = 1; }
      this.addScore(d.t, comp.length, 1, 1, comp.length);
      this.events.push({ type: 'vanish', x: d.x, z: d.z, value: d.t, links: comp.length });
    }
  }

  checkHappyOne(d) {
    let touching = false;
    for (const k in DIRS) {
      const nx = d.x + DIRS[k].dx, nz = d.z + DIRS[k].dz;
      if (!this.inBounds(nx, nz)) continue;
      const s = this.stack(nx, nz);
      if (s.length && this.die(s[0]).state === 'sinking') { touching = true; break; }
    }
    if (!touching) return;

    const p = this.player;
    const pStack = this.stack(p.x, p.z);
    const underFoot = pStack.length ? pStack[pStack.length - 1] : null;
    let count = 0;
    for (const o of this.dice.values()) {
      if (o.t !== 1 || o.state !== 'idle' || o.anim || o.id === underFoot) continue;
      if (this.isFloorDie(o)) { o.state = 'sinking'; o.chain = 1; o.h = 1; }
      else { o.state = 'fading'; o.fade = 1; }
      count++;
    }
    if (count > 0) {
      this.score += count;
      this.vanished += count;
      this.events.push({ type: 'happy', count });
    }
  }

  addScore(value, links, chain, mult, diceCount) {
    const pts = value * links * chain * mult;
    this.score += pts;
    this.chainScore += pts;
    this.bestChainScore = Math.max(this.bestChainScore, this.chainScore);
    this.maxChain = Math.max(this.maxChain, chain);
    this.vanished += diceCount;
    this.events.push({ type: 'score', pts, value, links, chain });
  }

  // 足元のダイス
  footDie() {
    const s = this.stack(this.player.x, this.player.z);
    return s.length ? this.die(s[s.length - 1]) : null;
  }
}
