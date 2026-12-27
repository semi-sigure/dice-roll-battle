// node tests/board.test.js — 対戦用の盤面のテスト
import assert from 'node:assert/strict';
import { Board, vsRegions, vsSize, localCell, REFILL, TIMING, ATTACK, rollOrientation } from '../src/shared/field.js';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

// ルールのテストは、座標がわかりやすい田の字(6×4を4つ)で行う。実際の配置(風車)は別のテストで確かめる
const GRID = [{ x0: 0, z0: 0, w: 6, d: 4 }, { x0: 6, z0: 0, w: 6, d: 4 }, { x0: 6, z0: 4, w: 6, d: 4 }, { x0: 0, z0: 4, w: 6, d: 4 }];
function vs(n = 4) {
  const b = new Board({ seed: 5, width: 12, depth: n > 2 ? 8 : 4, regions: GRID.slice(0, n), initialDice: 0 });
  for (const r of b.regions) { r.spawnTimer = 9999; r.dropTimer = 9999; }
  b.autoTimer = 9999; b.refillTimer = 9999;
  b.spawnInterval = () => 9999;
  // テストの邪魔にならないよう、各プレイヤーを外側の角に置く
  [[0, 3], [11, 3], [11, 7], [0, 7]].slice(0, n).forEach(([x, z], i) => { b.players[i].x = x; b.players[i].z = z; });
  return b;
}
function put(b, x, z, t, state = 'idle') {
  const n = t === 2 || t === 5 ? 1 : 2;
  const e = [1, 2, 3, 4, 5, 6].find((v) => v !== t && v !== 7 - t && v !== n && v !== 7 - n);
  const d = b.addDie(x, z, state, 1);
  Object.assign(d, { t, n, e });
  return d;
}
function run(b, sec) { for (let i = 0; i < Math.round(sec * 60); i++) b.update(1 / 60); }
function place(b, pi, x, z) { b.players[pi].x = x; b.players[pi].z = z; }

test('風車の配置: 穴がなく、どのフィールドも2マス外にはみ出し、ほかの2つと接する', () => {
  const r = vsRegions(4);
  assert.deepEqual(vsSize(4), { width: 12, depth: 12 });
  const b = new Board({ seed: 1, ...vsSize(4), regions: r, initialDice: 0 });
  // 真ん中の2×2(5〜6)は全部どこかのフィールド
  for (const [x, z] of [[5, 5], [6, 5], [5, 6], [6, 6]]) assert.ok(b.inBounds(x, z));
  // 重なりがない
  let cells = 0;
  for (let z = 0; z < 12; z++) for (let x = 0; x < 12; x++) if (b.inBounds(x, z)) cells++;
  assert.equal(cells, 4 * 24);
  const touches = (i) => {
    const set = new Set();
    for (let z = 0; z < 12; z++) for (let x = 0; x < 12; x++) {
      if (!b.inBounds(x, z) || b.region(x, z) !== i) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, nz = z + dz;
        if (b.inBounds(nx, nz) && b.region(nx, nz) !== i) set.add(b.region(nx, nz));
      }
    }
    return [...set].sort();
  };
  assert.deepEqual(touches(0), [1, 3]);
  assert.deepEqual(touches(1), [0, 2]);
  assert.deepEqual(touches(2), [1, 3]);
  assert.deepEqual(touches(3), [0, 2]);
  // 2人・3人は左上に寄せる
  assert.deepEqual(vsSize(2), { width: 6, depth: 10 });
  assert.deepEqual(vsSize(3), { width: 12, depth: 10 });
});

test('自分のフィールドの外には歩いて出られない', () => {
  const b = vs();
  place(b, 0, 5, 0);
  assert.equal(b.move(0, 'E'), false);
  assert.equal(b.players[0].x, 5);
});

test('境界の向こうへダイスを押し出せる', () => {
  const b = vs();
  const d = put(b, 5, 1, 4);
  place(b, 0, 4, 1);
  assert.ok(b.move(0, 'E'));
  assert.equal(d.x, 6);
  assert.equal(b.players[0].x, 5);
});

test('2段目のダイスは1段目のダイスの上を転がっていける', () => {
  const b = vs();
  put(b, 1, 1, 6); put(b, 2, 1, 6);
  const top = b.addDie(1, 1, 'idle', 1);
  Object.assign(top, { t: 3, n: 2, e: 6 });
  place(b, 0, 1, 1);
  assert.equal(b.topHeight(1, 1), 2);
  assert.ok(b.move(0, 'E'));
  assert.equal(top.x, 2);
  assert.equal(b.levelOf(top), 1);
  assert.equal(top.t, 1); // 東へ転がすと 7-e
});

test('2段目で消えたダイスは沈まずにそのまま消え、下は残る', () => {
  const b = vs();
  const l1 = put(b, 0, 0, 5), l2 = put(b, 1, 0, 5);
  const u1 = put(b, 0, 0, 2), u2 = put(b, 1, 0, 2);
  b.settle(u2, 0);
  assert.equal(u1.state, 'fading');
  run(b, TIMING.fade + 0.05);
  assert.ok(!b.dice.has(u1.id) && !b.dice.has(u2.id));
  assert.ok(b.dice.has(l1.id) && b.dice.has(l2.id));
  assert.equal(l1.state, 'idle');
});

test('1段目と2段目のダイスはつながらない', () => {
  const b = vs();
  put(b, 0, 0, 6); const u = put(b, 0, 0, 2);
  put(b, 1, 0, 2);
  b.settle(u, 0);
  assert.equal(u.state, 'idle');
});

test('消すたびに攻撃表を引き、時計回りで次の人へダイスが降る', () => {
  const b = vs();
  // オールラウンド: 4を4個(CS 16)は攻撃なし、3を3個(CS 9)は3個
  for (let i = 0; i < 4; i++) put(b, i, 0, 4);
  b.settle(b.die(b.stack(3, 0)[0]), 0);
  assert.equal(b.ojama[1].length, 0);
  for (let i = 0; i < 3; i++) put(b, i, 2, 3);
  b.settle(b.die(b.stack(2, 2)[0]), 0);
  assert.equal(b.ojama[1].length, 3); // 次の人(プレイヤー1)の一覧に並ぶ
  assert.ok(b.ojama[1].every((o) => o.t >= 1 && o.t <= 3)); // 目は消した目以下
  run(b, 6); // おじゃまダイスが降ってくる
  const inRegion1 = [...b.dice.values()].filter((d) => b.region(d.x, d.z) === 1 && d.state === 'idle');
  assert.equal(inRegion1.length, 3);
});

test('チェインの途中でも攻撃が出る', () => {
  const b = vs();
  for (let i = 0; i < 3; i++) put(b, i, 0, 3);
  b.settle(b.die(b.stack(2, 0)[0]), 0); // CS 9 → 3個
  const d = put(b, 3, 0, 3);
  b.settle(d, 0); // 3×4×2 = CS 24 → 2個
  assert.equal(b.ojama[1].length, 5);
  assert.ok([...b.dice.values()].some((o) => o.state === 'sinking'));
});

test('狙う相手が脱落していたら、さらに次の人へ', () => {
  const b = vs();
  b.players[1].alive = false;
  assert.equal(b.nextAlive(0), 2);
  b.players[2].alive = false;
  assert.equal(b.nextAlive(0), 3);
  assert.equal(b.nextAlive(3), 0);
});

test('降ってきたダイスが自分の上に落ちると、その上に押し上げられる', () => {
  const b = vs();
  place(b, 1, 7, 1);
  b.pending.push({ to: 1, delay: 0 });
  // 着地先を固定するため、ほかのマスを2段で埋める
  for (let z = 0; z < 4; z++) for (let x = 6; x < 12; x++) if (!(x === 7 && z === 1)) { put(b, x, z, 6); put(b, x, z, 6); }
  run(b, 5);
  assert.equal(b.stack(7, 1).length, 1);
  assert.equal(b.topHeight(7, 1), 1);
});

test('2段目まで埋まると脱落', () => {
  const b = vs();
  for (let z = 0; z < 4; z++) for (let x = 6; x < 12; x++) { put(b, x, z, 6); put(b, x, z, 6); }
  b.update(0.01);
  assert.equal(b.players[1].alive, false);
  assert.ok(b.events.some((e) => e.type === 'out' && e.player === 1));
});

test('最初のハッピーワンで相手に2のジャンボダイス、消すと次は3', () => {
  const b = vs();
  put(b, 0, 0, 2); const s = put(b, 1, 0, 2);
  b.settle(s, 0);
  put(b, 3, 3, 1);
  const one = put(b, 2, 0, 1);
  place(b, 0, 2, 0);
  b.settle(one, 0);
  const j = b.pending.find((a) => a.jumbo);
  assert.equal(j.jumbo, 2);
  assert.equal(j.to, 1);
  run(b, 3);
  const jumbo = [...b.dice.values()].find((d) => d.jumbo);
  assert.ok(jumbo && jumbo.state === 'idle');
  assert.equal(jumbo.t, 2);
  assert.equal(b.topHeight(jumbo.x, jumbo.z), 2);
  // 1段目の2と2段目の2の両方がジャンボにつながる(ジャンボ+1段目1個 = 2個で消える)
  const nx = jumbo.x === 6 ? jumbo.x + 2 : jumbo.x - 1;
  const d = put(b, nx, jumbo.z, 2);
  b.settle(d, 1);
  assert.equal(jumbo.state, 'sinking');
  assert.ok(!b.pending.some((a) => a.jumbo)); // 沈みきるまでは送らない
  jumbo.h = 0.001; b.update(1 / 60);
  const next = b.pending.find((a) => a.jumbo);
  assert.equal(next.jumbo, 3);
  assert.equal(next.to, 2);
});

test('2段目のダイスもジャンボにつながる', () => {
  const b = vs();
  b.dropJumbo(0, 3);
  run(b, 2);
  const j = [...b.dice.values()].find((d) => d.jumbo);
  const nx = j.x + 2 < 6 ? j.x + 2 : j.x - 1;
  put(b, nx, j.z, 5);
  put(b, nx, j.z + 1, 5); put(b, nx, j.z + 1, 3);
  const u = put(b, nx, j.z, 3);
  b.settle(u, 0); // ジャンボ+2段目の3が2個 = 3個
  assert.equal(j.state, 'sinking');
  assert.equal(u.state, 'fading');
});

function jumboAt(b, ri, v) {
  b.dropJumbo(ri, v);
  run(b, 2);
  return [...b.dice.values()].find((d) => d.jumbo && d.t === v);
}
function besideJumbo(j) { return j.x + 2 < 6 ? j.x + 2 : j.x - 1; }

test('スコア: 2のジャンボに通常の2を1個つなげて消すと 2×(8+1)=18点', () => {
  const b = vs();
  const j = jumboAt(b, 0, 2);
  const before = b.players[0].score;
  b.settle(put(b, besideJumbo(j), j.z, 2), 0);
  assert.equal(b.players[0].score - before, 18);
});

test('バニッシュに必要な個数はジャンボも1個: 6のジャンボは通常4個では消えず、5個で消える', () => {
  const b = vs();
  const j = jumboAt(b, 0, 6);
  const nx = besideJumbo(j);
  const cells = [[nx, j.z], [nx, j.z + 1], [nx, j.z + 2 < 4 ? j.z + 2 : j.z - 1]];
  // 縦に4個並べる(ジャンボの横2マス+その先)
  const col = [];
  for (let z = 0; z < 4; z++) col.push(put(b, nx, z, 6));
  b.settle(col[3], 0);
  assert.equal(j.state, 'idle');
  const nx2 = nx + (nx > j.x ? 1 : -1);
  const fifth = put(b, nx2, 0, 6);
  b.settle(fifth, 0);
  assert.equal(j.state, 'sinking');
  assert.equal(b.players[0].score, 6 * (8 + 5) * 1);
});

test('沈みかけのジャンボ: 半分以上残っていれば1個でチェイン、半分以上沈むと6は2個必要', () => {
  const b = vs();
  const j = jumboAt(b, 0, 6);
  for (let z = 0; z < 4; z++) put(b, besideJumbo(j), z, 6);
  const nx2 = besideJumbo(j) + (besideJumbo(j) > j.x ? 1 : -1);
  b.settle(put(b, nx2, 0, 6), 0);
  run(b, TIMING.sink + 0.2); // 通常ダイスは沈みきり、ジャンボだけが残る
  assert.equal(j.state, 'sinking');
  j.h = 0.8; j.chain = 3; // 半分以上残っている状態にする
  const one = put(b, besideJumbo(j), j.z, 6);
  b.settle(one, 0);
  assert.equal(one.state, 'sinking'); // 8+1 >= 6
  assert.equal(one.chain, 4);
  run(b, TIMING.sink + 0.2);
  assert.ok(j.h <= 0.5);
  assert.equal(j.chain, 1); // 半分以上沈んだ瞬間にチェイン数が1に戻る
  const a = put(b, besideJumbo(j), j.z, 6);
  b.settle(a, 0);
  assert.equal(a.state, 'idle'); // 4+1 < 6
  const c = put(b, besideJumbo(j), j.z + 1, 6);
  b.settle(c, 0);
  assert.equal(c.state, 'sinking'); // 4+2 >= 6
  assert.equal(c.chain, 2);
});

test('スナッチ: 隣のフィールドで沈みかけのダイスにつなげると横取り', () => {
  const b = vs();
  // プレイヤー1(右上)の境界ぎわで3を3個消す
  put(b, 6, 0, 3); put(b, 7, 0, 3); const s = put(b, 6, 1, 3);
  b.settle(s, 1);
  const before = b.players[0].score;
  // プレイヤー0が境界ぎわ(5,0)に3をつなげる
  const d = put(b, 5, 0, 3);
  b.settle(d, 0);
  assert.equal(d.state, 'sinking');
  assert.equal(d.chain, 2);
  assert.equal(b.players[0].score - before, 3 * 4 * 2);
  assert.ok(b.events.some((e) => e.type === 'chain' && e.snatch && e.player === 0));
});

test('スナップショットから同じ盤面が復元できる', () => {
  const b = vs();
  put(b, 0, 0, 2); put(b, 0, 0, 5); b.dropJumbo(1, 4);
  run(b, 2);
  b.addGhost(3, 3);
  const c = Board.fromSnapshot(JSON.parse(JSON.stringify(b.snapshot())));
  for (let z = 0; z < 8; z++) for (let x = 0; x < 12; x++) assert.equal(c.topHeight(x, z), b.topHeight(x, z), `${x},${z}`);
  assert.equal(c.dice.size, b.dice.size);
  c.visualUpdate(0.1);
});

test('同じ場所にジャンボが2つ落ちても止まらない', () => {
  const b = vs();
  b.pending.push({ to: 0, delay: 0, jumbo: 2 }, { to: 0, delay: 0, jumbo: 3 });
  b.update(0.01);
  for (const d of b.dice.values()) if (d.jumbo) { d.x = 0; d.z = 0; }
  run(b, 2);
  assert.equal([...b.dice.values()].filter((d) => d.jumbo).length, 1);
});

test('ジャンボダイスはマップ上に1つだけ。出ているあいだのハッピーワンは持ち越し', () => {
  const b = vs();
  b.dropJumbo(2, 3);
  run(b, 2);
  assert.ok(b.hasJumbo());
  put(b, 0, 0, 2); const s = put(b, 1, 0, 2);
  b.settle(s, 0);
  put(b, 4, 2, 1);
  const one = put(b, 2, 0, 1);
  place(b, 0, 2, 0);
  b.settle(one, 0);
  assert.equal(b.pending.filter((a) => a.jumbo).length, 0); // 送られない
  assert.ok(!b.players[0].happyDone); // 次に持ち越し
});

test('6のジャンボを消したら、次は2のジャンボ(消した人の次の人へ)', () => {
  const b = vs();
  b.dropJumbo(1, 6);
  run(b, 2);
  const j = [...b.dice.values()].find((d) => d.jumbo);
  // ジャンボの隣に6を5個(縦4+1)並べて消す
  const nx = j.x === 6 ? j.x + 2 : j.x - 1;
  for (let z = 0; z < 4; z++) put(b, nx, z, 6);
  const nx2 = nx + (nx > j.x ? 1 : -1);
  b.settle(put(b, nx2, 0, 6), 1);
  assert.equal(j.state, 'sinking');
  j.h = 0.001; b.update(1 / 60);
  const next = b.pending.find((a) => a.jumbo);
  assert.equal(next.jumbo, 2);
  assert.equal(next.to, 2); // 消したのはプレイヤー1 → 次はプレイヤー2
});

test('消えかけのダイスの上には、攻撃も自動の2段目も降ってこない', () => {
  const b = vs();
  // プレイヤー1のフィールドを、(6,0)と(7,0)の沈みかけ以外は2段で埋める
  put(b, 6, 0, 2); const s = put(b, 7, 0, 2);
  b.settle(s, 1);
  for (let z = 0; z < 4; z++) for (let x = 6; x < 12; x++) if (z > 0 || x > 7) { if (!(x === 11 && z === 3)) { put(b, x, z, 6); put(b, x, z, 6); } }
  for (let i = 0; i < 5; i++) b.pending.push({ to: 1, delay: 0 });
  run(b, 2);
  assert.equal(b.stack(6, 0).length, 1);
  assert.equal(b.stack(7, 0).length, 1);
  // 自動の2段目: 予兆のあいだに下が消え始めたら取りやめ
  const c = vs();
  const d = put(c, 2, 2, 5);
  c.warnings.push({ x: 2, z: 2, t: 0.5, kind: 'drop' });
  put(c, 3, 2, 5); put(c, 4, 2, 5); put(c, 5, 2, 5); const e = put(c, 1, 2, 5);
  c.settle(e, 0);
  assert.equal(d.state, 'sinking');
  run(c, 3);
  assert.ok(![...c.dice.values()].some((o) => o.state === 'falling' && o.auto)); // 攻撃のおじゃまダイスは別
  assert.equal(c.stack(2, 2).length <= 1, true);
});

test('おじゃまダイスは攻撃1回ぶんが1列になり、1秒ごとに先頭の1列だけ降る', () => {
  const b = vs();
  b.sendAttack(0, 3, 9); b.sendAttack(0, 5, 60); b.sendAttack(0, 3, 24); // 3個・1個・2個
  assert.deepEqual(b.incoming(1).list.map((o) => o[2]), [1, 0, 0, 1, 1, 0]);
  const first = b.ojama[1].slice(0, 3).map((o) => o.t);
  run(b, ATTACK.waveInterval + 0.05);
  assert.equal(b.ojama[1].length, 3);
  const falling = [...b.dice.values()].filter((d) => d.state === 'falling');
  assert.deepEqual(falling.map((d) => d.t), first); // 一覧に出ていた目のまま降る
  assert.deepEqual(falling.map((d) => [d.x, d.z]), [0, 1, 2].map((k) => [b.regions[1].x0, b.regions[1].z0 + k])); // 左の列の奥から順
  run(b, ATTACK.waveInterval);
  assert.equal(b.ojama[1].length, 2);
  run(b, ATTACK.waveInterval);
  assert.equal(b.ojama[1].length, 0);
});

test('チェインも、消えかけを含めて目の数以上つながっていないと起きない', () => {
  // 消えかけの4が2個つながっているところに、4を1個くっつける(合計3個)
  const c = vs();
  const s1 = put(c, 0, 0, 4); const s2 = put(c, 1, 0, 4);
  s1.state = 'sinking'; s1.h = 0.9; s1.chain = 1; s1.owner = 0;
  s2.state = 'sinking'; s2.h = 0.9; s2.chain = 1; s2.owner = 0;
  const n = put(c, 2, 0, 4);
  c.settle(n, 0);
  assert.equal(n.state, 'idle'); // 合計3個なので消えない
  const n2 = put(c, 3, 0, 4);
  c.settle(n2, 0);
  assert.equal(n2.state, 'sinking'); // 合計4個になればチェイン
  assert.equal(n.state, 'sinking');
});

test('対戦の自然発生: 全員の対称な位置に同じ目が出る。1段目がふさがっている人には上から降る', () => {
  const rs = vsRegions(4);
  for (const r of rs) { // 位置の変換は、各フィールドの全マスを1回ずつ通る
    const seen = new Set();
    for (let u = 0; u < 6; u++) for (let v = 0; v < 4; v++) { const c = localCell(r, u, v); assert.ok(c.x >= r.x0 && c.x < r.x0 + r.w && c.z >= r.z0 && c.z < r.z0 + r.d); seen.add(c.x + ',' + c.z); }
    assert.equal(seen.size, 24);
  }
  for (let i = 0; i < 4; i++) { const a = localCell(rs[i], 1, 2), n = localCell(rs[(i + 1) % 4], 1, 2); assert.deepEqual([n.x, n.z], [11 - a.z, a.x]); } // 90度回した位置
  const b = new Board({ seed: 1, ...vsSize(4), regions: rs, initialDice: 0 });
  b.refillTimer = 9999; b.autoTimer = 0;
  const r = b.regions[3];
  for (let z = r.z0; z < r.z0 + r.d; z++) for (let x = r.x0; x < r.x0 + r.w; x++) put(b, x, z, 6);
  b.update(1 / 60);
  assert.deepEqual(b.warnings.map((w) => b.region(w.x, w.z)), [0, 1, 2]);
  assert.equal(b.ojama[3].length, 1);
  const t = b.ojama[3][0].t;
  run(b, TIMING.warn + 0.1);
  assert.deepEqual([...b.dice.values()].filter((d) => d.state === 'ghost').map((d) => d.t), [t, t, t]);
});

test('対戦の自然発生: 1段目のダイスが10個未満なら、地面から補充される', () => {
  const b = vs();
  for (let i = 0; i < 10; i++) put(b, i % 6, Math.floor(i / 6), 6); // プレイヤー0は10個
  b.refillTimer = 0; b.update(1 / 60);
  const at = b.warnings.map((w) => b.region(w.x, w.z));
  assert.ok(!at.includes(0));
  assert.equal(at.filter((r) => r === 1).length, REFILL.count);
});

console.log(`\n${passed} tests passed`);
