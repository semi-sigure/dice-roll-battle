// node tests/special.test.js — タイプ・特殊ダイス・ジャンプ/持ち上げのテスト
import assert from 'node:assert/strict';
import { Board, TIMING, STUN_TIME, rollOrientation } from '../src/shared/field.js';
import { ATTACK_TABLE, attackFor } from '../src/shared/attack.js';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

const GRID = [{ x0: 0, z0: 0, w: 6, d: 4 }, { x0: 6, z0: 0, w: 6, d: 4 }];
function vs(types = ['allround', 'allround']) {
  const b = new Board({ seed: 5, width: 12, depth: 4, regions: GRID, initialDice: 0, types });
  for (const r of b.regions) { r.spawnTimer = 9999; r.dropTimer = 9999; }
  b.autoTimer = 9999; b.refillTimer = 9999;
  b.spawnInterval = () => 9999;
  b.players[0].x = 0; b.players[0].z = 3;
  b.players[1].x = 11; b.players[1].z = 3;
  return b;
}
function put(b, x, z, t, kind) {
  const n = t === 2 || t === 5 ? 1 : 2;
  const e = [1, 2, 3, 4, 5, 6].find((v) => v !== t && v !== 7 - t && v !== n && v !== 7 - n);
  const d = b.addDie(x, z, 'idle', 1);
  Object.assign(d, { t, n, e });
  if (kind) d.kind = kind;
  return d;
}
function run(b, sec) { for (let i = 0; i < Math.round(sec * 60); i++) b.update(1 / 60); }
function place(b, pi, x, z) { b.players[pi].x = x; b.players[pi].z = z; }

test('足の速さ: アイアン(★1)は遅く、アイス(★4)は速い', () => {
  const b = vs(['iron', 'ice']);
  place(b, 0, 0, 0); b.move(0, 'E');
  place(b, 1, 6, 0); b.move(1, 'E');
  assert.ok(Math.abs(b.players[0].action.dur - TIMING.walk / 0.7) < 1e-9);
  assert.ok(Math.abs(b.players[1].action.dur - TIMING.walk / 1.3) < 1e-9);
});

test('攻撃表: 原作のしきい値どおり(通常とスナッチで別の列を見る)', () => {
  const at = (...a) => { const r = attackFor(...a); return [r.normal, r.special]; };
  assert.deepEqual(at('allround', 2, 4), [3, 0]);
  assert.deepEqual(at('allround', 2, 40), [0, 0]);
  assert.deepEqual(at('allround', 6, 78), [0, 0]);
  assert.deepEqual(at('allround', 6, 84), [1, 0]);
  assert.deepEqual(at('ice', 3, 188), [1, 1]);
  assert.deepEqual(at('ice', 3, 189), [1, 2]);
  assert.deepEqual(at('ice', 3, 189, true), [0, 3]);
  assert.deepEqual(at('magnet', 5, 25), [0, 2]); // バニッシュだけで磁石2個
  assert.deepEqual(at('ghost', 6, 600), [0, 3]);
  assert.deepEqual(at('iron', 2, 240), [0, 2]);
  assert.deepEqual(at('iron', 2, 300), [1, 0]); // CSが高すぎると弱くなる
  assert.deepEqual(at('iron', 1, 10), [0, 0]); // ハッピーワンは攻撃なし
  for (const [type, t] of Object.entries(ATTACK_TABLE)) for (const v of [2, 3, 4, 5, 6]) {
    for (const c of [0, 1]) { const xs = t[v].map((r) => r[c]).filter((x) => x != null); assert.deepEqual(xs, [...xs].sort((a, b) => a - b), type + v); }
    for (const r of t[v]) assert.ok(r[2] + r[3] <= 3);
  }
});

test('MCSは、つなげた合計ではなく1回で取った点数の最大', () => {
  const b = vs();
  for (let i = 0; i < 3; i++) put(b, i, 0, 3);
  b.settle(b.die(b.stack(2, 0)[0]), 0); // 9
  b.settle(put(b, 3, 0, 3), 0); // 24
  assert.equal(b.players[0].score, 33);
  assert.equal(b.players[0].bestChainScore, 24);
});

test('スナッチはスナッチ用の列で攻撃し、所有権が移るので次からは通常に戻る', () => {
  const b = vs(['allround', 'magnet']);
  for (const x of [4, 5]) { const s = put(b, x, 0, 3); s.state = 'sinking'; s.h = 0.9; s.chain = 4; s.owner = 0; }
  b.settle(put(b, 6, 0, 3), 1); // 3×3×5 = 45
  assert.deepEqual(b.events.filter((e) => e.type === 'chain').map((e) => e.snatch), [true]);
  assert.ok([4, 5].every((x) => b.die(b.stack(x, 0)[0]).owner === 1));
  b.settle(put(b, 7, 0, 3), 1);
  assert.deepEqual(b.events.filter((e) => e.type === 'chain').map((e) => e.snatch), [true, false]);
});

test('おじゃまダイスは、せり上がり中・沈みかけ・持ち上げている人のマスには降らず、場所がなければ持ち越す', () => {
  const b = vs();
  for (let z = 0; z < 4; z++) for (let x = 6; x < 12; x++) { put(b, x, z, 6); put(b, x, z, 6); }
  b.checkLose = () => {};
  b.sendAttack(0, 5, 60);
  run(b, 5);
  assert.equal(b.ojama[1].length, 1); // 場所がないので一覧に残る
  const u = b.die(b.stack(8, 1)[1]); b.removeDie(u); // 1か所だけ空く
  const l = b.die(b.stack(8, 1)[0]);
  l.state = 'rising'; assert.equal(b.canDropAt(8, 1), false);
  l.state = 'sinking'; assert.equal(b.canDropAt(8, 1), false);
  l.state = 'idle'; place(b, 1, 8, 1); b.players[1].carry = 999;
  assert.equal(b.canDropAt(8, 1), false);
  b.players[1].carry = null; assert.equal(b.canDropAt(8, 1), true);
  run(b, 8);
  assert.equal(b.ojama[1].length, 0);
  assert.equal(b.stack(8, 1).length, 2);
});

test('ダイスを持ち上げていると、頭の上に降ってきたダイスを跳ね返せる(鉄でも気絶しない)', () => {
  for (const lift of [true, false]) {
    const b = vs();
    place(b, 0, 2, 2); b.players[0].dir = 'E'; put(b, 3, 2, 4);
    const iron = { id: b.nextId++, x: 2, z: 2, t: 2, n: 1, e: 3, kind: 'iron', state: 'falling', h: 1, y: 8, vy: 0, chain: 0, owner: null, anim: null, slow: 3 };
    b.dice.set(iron.id, iron);
    if (lift) assert.ok(b.lift(0));
    run(b, 3);
    assert.equal(b.dice.has(iron.id), !lift);
    assert.equal(b.events.some((e) => e.type === 'stun'), !lift);
    if (lift) assert.ok(b.players[0].carry != null);
  }
});

test('攻撃ダイスは、普通のダイスのあとに、そのタイプの特殊ダイスが並ぶ', () => {
  const b = vs(['ice', 'allround']);
  b.sendAttack(0, 4, 216); // 普通1 + 氷2
  assert.deepEqual(b.ojama[1].map((o) => o.kind), [null, 'ice', 'ice']);
});

test('氷ダイス: 押すとぶつかるまで滑り、目は変わらない', () => {
  const b = vs();
  const d = put(b, 1, 1, 4, 'ice');
  put(b, 5, 1, 6);
  place(b, 0, 0, 1);
  assert.ok(b.move(0, 'E'));
  assert.equal(d.x, 4); assert.equal(d.t, 4);
});

test('氷ダイス: 乗って転がそうとすると、乗ったまま滑る(自分のフィールドの端で止まる)', () => {
  const b = vs();
  const d = put(b, 1, 1, 4, 'ice');
  place(b, 0, 1, 1);
  assert.ok(b.move(0, 'E'));
  assert.equal(d.x, 5); assert.equal(d.t, 4);
  assert.equal(b.players[0].x, 5);
});

test('2段目の氷ダイスも、1段目のダイスの上を滑る(端では落ちて止まる)', () => {
  const b = vs();
  put(b, 1, 1, 6); put(b, 2, 1, 6); put(b, 3, 1, 6);
  const ice = put(b, 1, 1, 4, 'ice');
  place(b, 0, 1, 1);
  assert.ok(b.move(0, 'E'));
  assert.equal(ice.x, 4); // 3まで1段目の上を滑り、4で床に落ちる
  assert.equal(b.levelOf(ice), 0);
  assert.equal(ice.t, 4);
  assert.equal(b.players[0].x, 4);
});

test('1段目のダイスの上から、隣の2段目のダイスを押せる(1段目の上へ、空なら床へ落ちる)', () => {
  const b = vs();
  put(b, 1, 1, 6);              // 自分が乗る
  put(b, 2, 1, 6); const u = put(b, 2, 1, 3); // 2段
  put(b, 3, 1, 5);              // 押した先の1段目
  place(b, 0, 1, 1);
  assert.ok(b.move(0, 'E'));
  assert.equal(u.x, 3); assert.equal(b.levelOf(u), 1); assert.equal(u.t, 3);
  assert.equal(b.players[0].x, 2);
  run(b, 1);
  // もう一度: 先が空なら床に落ちる
  assert.ok(b.move(0, 'E'));
  run(b, 1);
  assert.ok(b.move(0, 'E'));
  assert.equal(u.x, 4); assert.equal(b.levelOf(u), 0);
});

test('乗っているダイスと同じ段の、隣のダイスも持ち上げられる・同じ段に置ける', () => {
  const b = vs();
  put(b, 1, 1, 6);
  const t = put(b, 2, 1, 4);
  place(b, 0, 1, 1);
  b.players[0].dir = 'E';
  assert.ok(b.lift(0));
  assert.equal(t.state, 'carried');
  run(b, 0.3);
  assert.ok(b.move(0, 'N')); // 1段下(床)の (1,0) に置く
  assert.equal(t.x, 1); assert.equal(t.z, 0); assert.equal(b.levelOf(t), 0);
});

function fadingPair(b) {
  // (2,1),(3,1) の2段目に 2 を並べて消す(消えかけにする)
  put(b, 2, 1, 6); put(b, 3, 1, 6);
  put(b, 2, 1, 2); const u = put(b, 3, 1, 2);
  b.settle(u, 0);
  return u;
}

test('2段目で消えたダイスはゆっくり消え、消えるまで上に乗れる', () => {
  const b = vs();
  const u = fadingPair(b);
  assert.equal(u.state, 'fading');
  run(b, 3);
  assert.ok(b.dice.has(u.id));
  assert.equal(b.topHeight(3, 1), 2);
  run(b, TIMING.fade);
  assert.ok(!b.dice.has(u.id));
});

test('消えかけの2段目には、持っているダイスを目に関係なく上書きして置ける', () => {
  const b = vs();
  const u = fadingPair(b);
  put(b, 4, 1, 6);
  const c = put(b, 4, 0, 5);
  place(b, 0, 4, 1);
  b.players[0].dir = 'N';
  assert.ok(b.lift(0)); run(b, 0.3);
  assert.ok(b.move(0, 'W')); // (3,1) の消えかけの上に置く
  assert.ok(!b.dice.has(u.id));
  assert.equal(b.stack(3, 1)[1], c.id);
  assert.equal(c.state, 'idle'); // 5は消えかけの2とはつながらない
});

test('上書きした目が消えかけとつながれば消え、消える時間は別に数える', () => {
  const b = vs();
  const u = fadingPair(b);
  run(b, 2);
  put(b, 4, 1, 6);
  const c = put(b, 4, 0, 6);
  Object.assign(c, { t: 2, n: 1, e: 3 });
  place(b, 0, 4, 1);
  b.players[0].dir = 'N';
  assert.ok(b.lift(0)); run(b, 0.3);
  assert.ok(b.move(0, 'W')); // (3,1) を上書き。(2,1) の消えかけの2とつながる
  assert.equal(c.state, 'fading');
  assert.equal(c.chain, 2);
  assert.ok(c.fade > 0.99); // 新しく数え始める
  const other = b.die(b.stack(2, 1)[1]);
  assert.ok(other.fade < 0.7);
});

test('投げたダイスも、消えかけの2段目を上書きして着地する', () => {
  const b = vs();
  fadingPair(b);
  for (let x = 4; x < 12; x++) { put(b, x, 1, 6); put(b, x, 1, 6); } // 奥はふさぐ
  const c = put(b, 1, 0, 4);
  put(b, 1, 1, 6);
  place(b, 0, 1, 1);
  b.players[0].dir = 'N';
  assert.ok(b.lift(0)); run(b, 0.3);
  b.players[0].dir = 'E';
  assert.ok(b.lift(0));
  assert.equal(c.x, 3);
  run(b, 3);
  assert.equal(b.stack(3, 1)[1], c.id);
});

test('氷ダイスは2段目に上がれない(ダイスごと跳んでも積めない・置けない・投げても床にだけ着地)。その場ジャンプはできる', () => {
  const b = vs();
  const ice = put(b, 1, 1, 4, 'ice');
  put(b, 2, 1, 6);
  put(b, 3, 1, 6); // 2マス先も1段のダイス(氷は積めない)
  place(b, 0, 1, 1);
  assert.equal(b.jump(0, 'E'), false); // 氷ごと積めないし、ダイスの上から自分だけでは跳べない
  assert.equal(ice.x, 1); assert.equal(b.levelOf(ice), 0);
  run(b, 1);
  place(b, 0, 1, 1);
  assert.ok(b.jump(0, null)); // その場でダイスごと跳ぶのはできる
  run(b, 1);
  // 持っても、2段目には置けない
  place(b, 0, 0, 1); b.players[0].dir = 'E';
  assert.ok(b.lift(0)); run(b, 0.3);
  b.players[0].x = 0; b.players[0].z = 1;
  put(b, 0, 0, 6);
  assert.equal(b.move(0, 'N'), false);
});

test('投げたダイスは、飛んでいるあいだも見えている(盤面から消えない)', () => {
  const b = vs();
  const d = put(b, 1, 1, 4);
  place(b, 0, 0, 1); b.players[0].dir = 'E';
  b.lift(0); run(b, 0.3);
  assert.ok(b.lift(0));
  assert.ok(b.dice.has(d.id));
  assert.ok(d.flight);
  run(b, 0.2);
  assert.ok(d.flight && d.state === 'falling');
  const c = Board.fromSnapshot(JSON.parse(JSON.stringify(b.snapshot())));
  assert.ok(c.die(d.id).flight);
  run(b, 4);
  assert.equal(d.state, 'idle');
});

test('ゆうれいダイス: 床を歩いて通り抜けられる(上に乗らず、押しもしない)', () => {
  const b = vs();
  const g = put(b, 1, 1, 3, 'ghost'), h = put(b, 2, 1, 4, 'ghost');
  place(b, 0, 0, 1);
  for (const x of [1, 2, 3]) {
    assert.ok(b.move(0, 'E')); run(b, 0.5);
    assert.equal(b.players[0].x, x); assert.equal(b.walkTop(x, 1), 0);
  }
  assert.equal(g.x, 1); assert.equal(h.x, 2);
});

test('ゆうれいダイス: 2段目のゆうれいの中も、1段目の上を歩いて通り抜けられる', () => {
  const b = vs();
  for (const x of [0, 1, 2]) put(b, x, 1, 6, 'iron');
  const g = put(b, 1, 1, 3, 'ghost');
  place(b, 0, 0, 1);
  assert.ok(b.move(0, 'E')); run(b, 0.5);
  assert.equal(b.players[0].x, 1); assert.equal(b.walkTop(1, 1), 1);
  assert.ok(b.move(0, 'E')); run(b, 0.5);
  assert.equal(b.players[0].x, 2); assert.equal(g.x, 1);
});

test('ゆうれいダイス: 中にいても、持つ・置く・隣を押すができ、頭上のゆうれいごと転がりはしない', () => {
  const b = vs();
  put(b, 1, 1, 3, 'ghost'); const d = put(b, 2, 1, 5);
  place(b, 0, 1, 1); b.players[0].dir = 'E';
  assert.ok(b.lift(0)); run(b, 0.3); assert.ok(b.move(0, 'E')); run(b, 0.3);
  assert.equal(d.x, 2);
  assert.ok(b.move(0, 'E')); run(b, 0.5); assert.equal(d.x, 3);
  const c = vs();
  const low = put(c, 1, 1, 6), g = put(c, 1, 1, 3, 'ghost');
  place(c, 0, 1, 1); c.move(0, 'E'); run(c, 0.5);
  assert.equal(low.x, 1); assert.equal(c.levelOf(g), 1);
});

test('氷ダイス: ゆうれいに当たると入れ替わって止まる(離れていても・隣でも・乗っていても・2段目でも)', () => {
  for (const [gx, ride, upper] of [[4, false, false], [2, false, false], [4, true, false], [2, true, false], [3, false, true], [3, true, true]]) {
    const b = vs();
    if (upper) for (let x = 0; x < 6; x++) put(b, x, 1, 6, 'iron');
    const d = put(b, 1, 1, 5, 'ice'), g = put(b, gx, 1, 3, 'ghost');
    place(b, 0, ride ? 1 : 0, 1);
    assert.ok(b.move(0, 'E')); run(b, 2);
    const lv = upper ? 1 : 0;
    assert.deepEqual([d.x, b.levelOf(d), d.t, g.x, b.levelOf(g)], [gx, lv, 5, 1, lv]);
    assert.equal(b.players[0].x, ride ? gx : 0);
  }
});

test('ゆうれいダイス: 転がしてきたダイスと場所が入れ替わる', () => {
  const b = vs();
  const g = put(b, 2, 1, 3, 'ghost');
  const d = put(b, 1, 1, 5);
  place(b, 0, 1, 1);
  assert.ok(b.move(0, 'E'));
  assert.equal(d.x, 2); assert.equal(g.x, 1);
  assert.equal(b.players[0].x, 2);
});

test('ゆうれいダイス: 押してきたダイスとも入れ替わる', () => {
  const b = vs();
  const g = put(b, 2, 1, 3, 'ghost');
  const d = put(b, 1, 1, 5);
  place(b, 0, 0, 1);
  assert.ok(b.move(0, 'E'));
  assert.equal(d.x, 2); assert.equal(g.x, 1);
});

test('ゆうれいダイス: 1段目でも2段目でも持ち上げられない', () => {
  const b = vs();
  const g = put(b, 2, 1, 3, 'ghost');
  place(b, 0, 1, 1); b.players[0].dir = 'E';
  assert.equal(b.lift(0), false);
  put(b, 2, 2, 6); const u = put(b, 2, 2, 3, 'ghost'); put(b, 1, 2, 6);
  place(b, 0, 1, 2); b.players[0].dir = 'E';
  assert.equal(b.lift(0), false);
  assert.equal(g.state, 'idle'); assert.equal(u.state, 'idle'); assert.equal(b.players[0].carry, null);
});

test('ゆうれいダイス: 2段目どうしでも、転がす・押すと場所が入れ替わる', () => {
  for (const ride of [true, false]) {
    const b = vs();
    for (const x of [0, 1, 2]) put(b, x, 1, 6, 'iron');
    const d = put(b, 1, 1, 5), g = put(b, 2, 1, 3, 'ghost');
    place(b, 0, ride ? 1 : 0, 1);
    const want = ride ? rollOrientation(d, 'E').t : 5;
    assert.ok(b.move(0, 'E'));
    assert.equal(g.anim.from.base, 1); // 2段目の高さのまま動く
    run(b, 1);
    assert.equal(d.x, 2); assert.equal(b.levelOf(d), 1); assert.equal(d.t, want);
    assert.equal(g.x, 1); assert.equal(b.levelOf(g), 1); assert.equal(g.t, 3);
    assert.equal(b.players[0].x, ride ? 2 : 0);
  }
});

test('ゆうれいダイス: 2段目のゆうれいと1段目のダイスは入れ替わらない', () => {
  const b = vs();
  put(b, 2, 1, 6); const g = put(b, 2, 1, 3, 'ghost'), d = put(b, 1, 1, 5);
  place(b, 0, 0, 1);
  b.move(0, 'E'); run(b, 1);
  assert.equal(d.x, 1); assert.equal(g.x, 2);
});

test('鉄ダイス: 転がせない・押せない・持ち上げられない(上には乗れる)', () => {
  const b = vs();
  const d = put(b, 1, 1, 3, 'iron');
  place(b, 0, 0, 1);
  b.players[0].dir = 'E';
  assert.equal(b.lift(0), false);
  assert.equal(b.move(0, 'E'), false); // 押せないし、床からは乗れない
  assert.equal(d.x, 1);
  place(b, 0, 1, 1); // 上に乗っている状態から
  assert.equal(b.move(0, 'E'), false); // 鉄の上からは歩いて降りられない
  assert.equal(d.x, 1);
  assert.equal(b.players[0].x, 1);
  assert.ok(b.jump(0, 'E')); // ジャンプなら跳び降りられる
  assert.equal(b.players[0].x, 2);
  assert.equal(d.x, 1); // 鉄は動かない
});

test('磁石ダイス: 鉄ダイスにくっついていると動かない', () => {
  const b = vs();
  const m = put(b, 1, 1, 3, 'magnet');
  place(b, 0, 0, 1);
  put(b, 1, 2, 6, 'iron');
  assert.equal(b.move(0, 'E'), false); // 押せない
  assert.equal(m.x, 1);
  b.removeDie(b.die(b.stack(1, 2)[0]));
  assert.ok(b.move(0, 'E'));
  assert.equal(m.x, 2);
});

test('鉄ダイスが落ちてきて潰されると気絶し、そのあいだ動けない', () => {
  const b = vs();
  place(b, 0, 2, 2);
  const d = { id: b.nextId++, x: 2, z: 2, t: 3, n: 1, e: 2, state: 'falling', h: 1, y: 1, vy: 0, chain: 0, owner: null, anim: null, kind: 'iron' };
  b.dice.set(d.id, d);
  run(b, 0.5);
  assert.ok(b.players[0].stun > 0);
  assert.equal(b.move(0, 'E'), false);
  assert.equal(b.topHeight(2, 2), 1); // 鉄の上に押し上げられている
  run(b, STUN_TIME);
  assert.ok(b.canAct(0)); // 気絶が解けた(鉄の上なので降りることはできない)
});

test('方向を押しながらジャンプすると、隣を飛び越えて2マス先へ(間にダイスがあっても)', () => {
  const b = vs();
  put(b, 1, 1, 3); put(b, 1, 1, 6); // 間に2段
  place(b, 0, 0, 1);
  assert.ok(b.jump(0, 'E'));
  assert.equal(b.players[0].x, 2);
  run(b, 1);
  // 床からは、2マス先のダイスの上には着地できない(手前の床へ)
  put(b, 4, 1, 5);
  assert.ok(b.jump(0, 'E'));
  assert.equal(b.players[0].x, 3);
});

test('2マス先に着地できないときは、隣へ跳ぶ', () => {
  const b = vs();
  put(b, 2, 1, 6); put(b, 2, 1, 6); // 2マス先は2段で高すぎる
  place(b, 0, 0, 1);
  assert.ok(b.jump(0, 'E'));
  assert.equal(b.players[0].x, 1); // 隣の床へ
});

test('1段目から隣の2段目へは、歩いては乗れず、ジャンプ→横入力で乗り上げる', () => {
  const b = vs();
  const s = put(b, 1, 1, 6); put(b, 2, 1, 6); put(b, 2, 1, 6);
  put(b, 3, 1, 6); put(b, 3, 1, 6); // 押した先がふさがっている
  place(b, 0, 1, 1);
  assert.equal(b.move(0, 'E'), false); // 歩いては上がれない
  assert.equal(b.players[0].x, 1);
  // 先にジャンプしてから横入力: 1マス横の2段へ自分だけ乗り上げる
  assert.ok(b.jump(0, null)); run(b, 0.05);
  assert.ok(b.move(0, 'E'));
  assert.equal(b.players[0].x, 2);
  assert.equal(s.x, 1); // 乗っていたダイスは動かない
  run(b, 1);
  assert.equal(b.topHeight(2, 1), 2);
  // ジャンプと横入力が同時なら、ダイスごと1つ飛ばし(2マス先が空いていれば)
  const c = vs();
  const s2 = put(c, 1, 1, 6); put(c, 2, 1, 6); put(c, 2, 1, 6);
  place(c, 0, 1, 1);
  assert.ok(c.jump(0, 'E'));
  assert.equal(s2.x, 3); assert.equal(c.players[0].x, 3);
  // 1つ飛ばしできないときは、隣の2段へ乗り上げる
  const e = vs();
  const s3 = put(e, 1, 1, 6); put(e, 2, 1, 6); put(e, 2, 1, 6); put(e, 3, 1, 6); put(e, 3, 1, 6);
  place(e, 0, 1, 1);
  assert.ok(e.jump(0, 'E'));
  assert.equal(e.players[0].x, 2); assert.equal(s3.x, 1);
});

test('ダイスといっしょにジャンプ: 2マス先に行けないときは、隣のダイスの上に積める', () => {
  const b = vs();
  const s = put(b, 1, 1, 3);
  put(b, 2, 1, 6);
  put(b, 3, 1, 6); put(b, 3, 1, 6); // 2マス先は2段で着地できない
  place(b, 0, 1, 1);
  assert.ok(b.jump(0, 'E'));
  assert.equal(s.x, 2);
  assert.equal(b.levelOf(s), 1);
  assert.equal(s.t, rollOrientation({ t: 3, n: 2, e: 1 }, 'E').t); // 積むときは転がる
  assert.equal(b.players[0].x, 2);
  run(b, 1);
  assert.equal(b.topHeight(2, 1), 2);
});

test('1段目のダイスの上から、ダイスごと1つ飛ばしで2マス先へ(間にダイスがあってもなくても)。ダイスは裏側の面になる', () => {
  for (const mid of [false, true]) {
    const b = vs();
    const s = put(b, 1, 1, 3);
    if (mid) put(b, 2, 1, 6); // 間に同じ高さ(1段)のダイス
    place(b, 0, 1, 1);
    assert.ok(b.jump(0, 'E'));
    assert.equal(s.x, 3); assert.equal(b.levelOf(s), 0);
    assert.equal(s.t, 4); // 3の裏側
    assert.equal(b.players[0].x, 3);
  }
  // 2マス先が1段のダイス(2段目になる)へは、1つ飛ばしでは跳べない
  const c = vs();
  const s2 = put(c, 1, 1, 3); put(c, 3, 1, 6);
  place(c, 0, 1, 1);
  assert.equal(c.jump(0, 'E'), false);
  assert.equal(s2.x, 1);
});

test('2段目の予告が出ているマスには、ダイスを2段目に移せない・置けない・投げられない', () => {
  const b = vs();
  const s = put(b, 1, 1, 3); put(b, 3, 1, 6);
  b.warnings.push({ x: 3, z: 1, t: 9, kind: 'drop' });
  put(b, 2, 1, 6); put(b, 2, 1, 6); // 隣も積めない
  place(b, 0, 1, 1);
  b.jump(0, 'E'); // 隣の2段へは自分だけ上がるが、ダイスは予告のマスへ行かない
  assert.equal(s.x, 1);
  // 置く
  const c = vs();
  put(c, 1, 1, 6); const d = put(c, 1, 0, 4); put(c, 2, 1, 6);
  c.warnings.push({ x: 2, z: 1, t: 9, kind: 'drop' });
  place(c, 0, 1, 1); c.players[0].dir = 'N';
  assert.ok(c.lift(0)); run(c, 0.3);
  assert.equal(c.move(0, 'E'), false);
});
test('ダイスの上でその場ジャンプ: ダイスごと跳び、着地で隣とつながっていれば消える', () => {
  const b = vs();
  put(b, 1, 1, 3); put(b, 2, 1, 3);
  const s = put(b, 3, 1, 3); // 置いただけでは消える判定をしていない
  place(b, 0, 3, 1);
  assert.equal(s.state, 'idle');
  assert.ok(b.jump(0, null));
  assert.equal(s.x, 3); assert.equal(s.t, 3);
  run(b, 0.6);
  assert.equal(s.state, 'sinking');
});

test('ダイスの上でその場ジャンプ: 1が沈みかけのダイスの隣ならハッピーワン', () => {
  const b = vs();
  put(b, 0, 0, 2); const s2 = put(b, 1, 0, 2);
  b.settle(s2, 0);
  const one = put(b, 2, 0, 1);
  const other = put(b, 5, 3, 1);
  place(b, 0, 2, 0);
  assert.ok(b.jump(0, null));
  run(b, 0.6);
  assert.equal(other.state, 'fading');
  assert.equal(one.state, 'idle'); // 足もとの1は残る
});

test('沈みかけのダイスの上のダイスも持ち上げられる', () => {
  const b = vs();
  put(b, 1, 1, 2); const low = put(b, 2, 1, 2);
  b.settle(low, 0);
  run(b, 2);
  const top = put(b, 2, 1, 5); // 沈みかけの上に乗っている
  place(b, 0, 3, 1);
  b.players[0].dir = 'W';
  assert.ok(b.lift(0));
  assert.equal(top.state, 'carried');
});

test('ダイスの上からは、自分だけでは跳べない(横・下・床へ跳び降りるのもなし)', () => {
  const b = vs();
  put(b, 1, 1, 6); const top = put(b, 1, 1, 4);
  place(b, 0, 1, 1);
  assert.equal(b.jump(0, 'E'), false);
  assert.equal(top.x, 1); assert.equal(b.players[0].x, 1);
  // 磁石が鉄にくっついて動かないときは、その上では跳べない
  const c = vs();
  put(c, 1, 1, 5, 'magnet'); put(c, 1, 2, 6, 'iron');
  place(c, 0, 1, 1);
  assert.equal(c.jump(0, null), false);
  assert.equal(c.jump(0, 'E'), false);
});
test('飛び越えるときは、間のダイスの上を越える高さで跳ぶ', () => {
  const b = vs();
  put(b, 1, 1, 6); put(b, 1, 1, 6); // 間に2段
  place(b, 0, 0, 1);
  assert.ok(b.jump(0, 'E'));
  assert.ok(b.players[0].action.clear >= 2.8);
});

test('沈みかけのダイスの上からは、降りずに1つ飛ばしで2マス先のダイスへ跳べる', () => {
  const b = vs();
  put(b, 0, 1, 2); const s0 = put(b, 1, 1, 2);
  b.settle(s0, 0);
  run(b, 1);
  put(b, 3, 1, 6); // 2マス先のダイス
  place(b, 0, 1, 1);
  assert.ok(b.jump(0, 'E'));
  assert.equal(b.players[0].x, 3);
  run(b, 1);
  assert.equal(b.topHeight(3, 1), 1);
  // 2マス先が床なら跳べない(降りない)
  const c = vs();
  put(c, 0, 1, 2); const s1 = put(c, 1, 1, 2);
  c.settle(s1, 0);
  place(c, 0, 1, 1);
  assert.equal(c.jump(0, 'E'), false);
});

test('沈みかけ(透明なものも)から沈みかけへは、高さに関係なく歩いて移れる', () => {
  const b = vs();
  put(b, 0, 1, 2); const s0 = put(b, 1, 1, 2);
  b.settle(s0, 0);
  run(b, TIMING.sink * 0.6); // 透明になった
  put(b, 3, 1, 4); const s2 = put(b, 2, 1, 4); put(b, 2, 0, 4); put(b, 2, 2, 4);
  b.settle(s2, 0); // (2,1)は沈み始めたばかりで高い
  place(b, 0, 1, 1);
  assert.ok(b.move(0, 'E'));
  assert.equal(b.players[0].x, 2);
});
test('その場ジャンプの途中で方向を押すと、その方向へのジャンプに変わる', () => {
  const b = vs();
  put(b, 1, 1, 6);
  place(b, 0, 0, 1);
  assert.ok(b.jump(0, null));
  b.update(0.05);
  assert.equal(b.canAct(0), false);
  assert.ok(b.move(0, 'E'));
  assert.equal(b.players[0].x, 2); // 方向つきのジャンプになり、隣を飛び越える
});

test('その場で向きだけ変えられる(移動しない)', () => {
  const b = vs();
  place(b, 0, 2, 2);
  assert.ok(b.turn(0, 'N'));
  assert.equal(b.players[0].dir, 'N');
  assert.equal(b.players[0].x, 2); assert.equal(b.players[0].z, 2);
  put(b, 2, 1, 4);
  assert.ok(b.lift(0)); // 向いた方向のダイスを持ち上げられる
});

test('自動で2段目に降ってくるダイスは、予告のあとストンと落ちる', () => {
  const b = vs();
  put(b, 2, 2, 5);
  b.warnings.push({ x: 2, z: 2, t: 0, kind: 'drop' });
  b.update(1 / 60);
  const d = [...b.dice.values()].find((o) => o.state === 'falling');
  assert.ok(!d.slow);
  run(b, 0.6);
  assert.equal(d.state, 'idle');
  assert.equal(b.topHeight(2, 2), 2);
});

test('沈みかけのダイスに乗っているときも、隣の2段目のダイスを持ち上げられる', () => {
  const b = vs();
  put(b, 0, 1, 2); const s0 = put(b, 1, 1, 2);
  b.settle(s0, 0);
  run(b, 1.5); // 沈みかけ(まだ半分より上)
  put(b, 2, 1, 6); const up = put(b, 2, 1, 4);
  place(b, 0, 1, 1); b.players[0].dir = 'E';
  assert.ok(b.topHeight(1, 1) < 1);
  assert.ok(b.lift(0));
  assert.equal(up.state, 'carried');
});

test('沈みかけのダイスの上に、持っているダイスを置ける', () => {
  const b = vs();
  put(b, 0, 1, 2); const s0 = put(b, 1, 1, 2);
  b.settle(s0, 0);
  run(b, 1);
  put(b, 2, 1, 6); const c = put(b, 2, 0, 5);
  place(b, 0, 2, 1); b.players[0].dir = 'N';
  assert.ok(b.lift(0)); run(b, 0.3);
  assert.ok(b.move(0, 'W')); // (1,1) の沈みかけの上へ
  assert.equal(b.stack(1, 1)[1], c.id);
});

test('壁の真横で投げると、自分の上に落ちてきて、そのダイスに乗る', () => {
  const b = vs();
  const d = put(b, 0, 2, 4);
  place(b, 0, 0, 1); b.players[0].dir = 'S';
  assert.ok(b.lift(0)); run(b, 0.3);
  b.players[0].dir = 'W'; // 左は盤の外
  assert.ok(b.lift(0));
  assert.equal(d.x, 0); assert.equal(d.z, 1);
  run(b, 2);
  assert.equal(d.state, 'idle');
  assert.equal(b.topHeight(0, 1), 1);
  assert.equal(b.players[0].x, 0); assert.equal(b.players[0].z, 1); // 自分はダイスの上
});

test('攻撃の予告: 降ってくる予定のダイスを、降る順に目つきで一覧にできる(スナップショットでも)', () => {
  const b = vs(['iron', 'allround']);
  b.sendAttack(0, 5, 105); b.sendAttack(0, 2, 60); // 普通2個、つづけて鉄1個
  const inc = b.incoming(1);
  assert.equal(inc.list.length, 3);
  assert.deepEqual(inc.list.map((o) => o[1]), [0, 0, 'iron']);
  assert.deepEqual(inc.list.map((o) => o[0]), b.ojama[1].map((o) => o.t));
  const c = Board.fromSnapshot(JSON.parse(JSON.stringify(b.snapshot())));
  assert.deepEqual(c.incoming(1), inc);
});

test('床から、隣の2段目のダイスを持ち上げられる', () => {
  const b = vs();
  put(b, 1, 1, 6); const u = put(b, 1, 1, 4);
  place(b, 0, 0, 1); b.players[0].dir = 'E';
  assert.ok(b.lift(0));
  assert.equal(u.state, 'carried');
});

test('投げたダイスの滞空時間は、近くでも遠くでも同じ', () => {
  const times = [];
  for (const far of [false, true]) {
    const b = vs();
    const d = put(b, 1, 1, 4);
    if (!far) for (let x = 3; x < 12; x++) { put(b, x, 1, 6); put(b, x, 1, 6); } // 近くにしか落ちない
    place(b, 0, 0, 1); b.players[0].dir = 'E';
    b.lift(0); run(b, 0.3);
    b.lift(0);
    let t = 0;
    while (d.state === 'falling' && t < 5) { b.update(1 / 60); t += 1 / 60; }
    times.push(t);
  }
  assert.ok(Math.abs(times[0] - times[1]) < 0.05, times.join(','));
});

test('沈みかけの1段目から、沈みかけのジャンボへ移れる', () => {
  const b = vs();
  b.dropJumbo(0, 2); run(b, 2);
  const j = [...b.dice.values()].find((d) => d.jumbo);
  j.state = 'sinking'; j.h = 0.8;
  const nx = j.x + 2 < 6 ? j.x + 2 : j.x - 1;
  const s0 = put(b, nx, j.z, 5); s0.state = 'sinking'; s0.h = 0.4;
  place(b, 0, nx, j.z);
  assert.ok(b.move(0, nx > j.x ? 'W' : 'E'));
});

function lowJumbo(b, h) {
  // (2,1)〜(3,2)に沈みかけのジャンボを置く
  const j = { id: b.nextId++, x: 2, z: 1, t: 3, n: 2, e: 1, jumbo: true, state: 'sinking', h, chain: 1, owner: 0, anim: null };
  b.dice.set(j.id, j);
  for (const [x, z] of b.footprint(j)) b.stack(x, z).push(j.id, j.id);
  return j;
}
function carry(b, pi, t) {
  // ダイスを持たせる
  const p = b.players[pi];
  const d = b.addDie(p.x, p.z, 'idle', 1); Object.assign(d, { t, n: t === 2 || t === 5 ? 1 : 2 });
  d.e = [1, 2, 3, 4, 5, 6].find((v) => v !== d.t && v !== 7 - d.t && v !== d.n && v !== 7 - d.n);
  b.removeFromCell(d); d.state = 'carried'; d.carrier = pi; p.carry = d.id;
  return d;
}

test('沈みかけのジャンボの上から、隣のダイスを持ち上げられる', () => {
  const b = vs();
  lowJumbo(b, 0.8);
  const d = put(b, 4, 1, 4);
  place(b, 0, 3, 1); b.players[0].dir = 'E';
  assert.ok(b.lift(0));
  assert.equal(d.state, 'carried');
});

test('1段目の高さまで沈んだジャンボの上にダイスを置ける。ジャンボが沈みきると床に降りる', () => {
  const b = vs();
  const j = lowJumbo(b, 0.9);
  put(b, 4, 1, 6);
  place(b, 0, 4, 1); // 隣の1段目のダイスの上から
  const d = carry(b, 0, 4);
  assert.equal(b.placeCarry(b.players[0], 'W'), false); // まだ2段分の高さなので置けない
  j.h = 0.5;
  assert.ok(b.placeCarry(b.players[0], 'W'));
  assert.equal(b.stack(3, 1).length, 3);
  assert.ok(Math.abs(b.baseHeight(d) - 1) < 0.01);
  assert.ok(Math.abs(b.topHeight(3, 1) - 2) < 0.01);
  run(b, 10);
  assert.equal(b.dice.has(j.id), false);
  assert.equal(b.levelOf(d), 0); // 床に降りた
});

test('1段目の高さまで沈んだジャンボの上へ投げられる', () => {
  const b = vs();
  lowJumbo(b, 0.4);
  for (let x = 4; x < 12; x++) { put(b, x, 1, 6); put(b, x, 1, 6); } // ジャンボより奥は埋まっている
  place(b, 0, 0, 1); b.players[0].dir = 'E';
  const d = carry(b, 0, 4);
  assert.ok(b.lift(0));
  assert.equal(d.x, 3);
  run(b, 1.6);
  assert.equal(b.stack(3, 1)[2], d.id);
});

test('2段目の消えかけは、転がして・押して入れても上書きしてすぐ消える', () => {
  // 転がす: 2段目のダイスに乗って、隣の消えかけの2段目へ
  const b = vs();
  put(b, 1, 1, 6); const r = put(b, 1, 1, 3);
  put(b, 2, 1, 6); const f = put(b, 2, 1, 5); f.state = 'fading'; f.fade = 0.9;
  place(b, 0, 1, 1);
  assert.ok(b.move(0, 'E'));
  assert.equal(b.dice.has(f.id), false);
  assert.equal(r.x, 2); assert.equal(b.levelOf(r), 1);
  // 押す: 1段目の上から、隣の2段目を押して消えかけの2段目へ
  const c = vs();
  put(c, 0, 1, 6); put(c, 1, 1, 6); const q = put(c, 1, 1, 3);
  put(c, 2, 1, 6); const g = put(c, 2, 1, 5); g.state = 'fading'; g.fade = 0.9;
  place(c, 0, 0, 1);
  assert.ok(c.move(0, 'E'));
  assert.equal(c.dice.has(g.id), false);
  assert.equal(q.x, 2); assert.equal(c.levelOf(q), 1);
});

test('その場ジャンプの直後(すぐ)の方向は同時入力、少し後なら乗り上げ', () => {
  for (const [wait, expectX] of [[0.03, 3], [0.15, 2]]) {
    const b = vs();
    const s = put(b, 1, 1, 6); put(b, 2, 1, 6); put(b, 2, 1, 6);
    place(b, 0, 1, 1);
    assert.ok(b.jump(0, null)); run(b, wait);
    assert.ok(b.move(0, 'E'));
    assert.equal(b.players[0].x, expectX);
  }
});

test('ダイスに乗ったまま、実体のある沈みかけのダイスの上へ転がって乗れる(実質2段目)', () => {
  const b = vs();
  const r = put(b, 1, 1, 3);
  const k = put(b, 2, 1, 5); k.state = 'sinking'; k.h = 0.8; k.chain = 1; k.owner = 0;
  place(b, 0, 1, 1);
  assert.ok(b.move(0, 'E'));
  assert.equal(r.x, 2); assert.equal(b.levelOf(r), 1);
  assert.equal(b.players[0].x, 2);
  run(b, 0.5);
  assert.equal(r.state, 'idle'); // 下が消えるまでは判定しない
});

test('ダイスに乗ったまま、ジャンプ移動でも実体のある沈みかけの上へ乗れる', () => {
  // 同時入力: 2マス先へ跳べないとき
  const b = vs();
  const r = put(b, 1, 1, 3);
  const k = put(b, 2, 1, 5); k.state = 'sinking'; k.h = 0.8; k.chain = 1; k.owner = 0;
  put(b, 3, 1, 6); put(b, 3, 1, 6);
  place(b, 0, 1, 1);
  assert.ok(b.jump(0, 'E'));
  assert.equal(r.x, 2); assert.equal(b.levelOf(r), 1);
  // ジャンプ→横入力: 2マス先が空いていても、隣の沈みかけへ
  const c = vs();
  const r2 = put(c, 1, 1, 3);
  const k2 = put(c, 2, 1, 5); k2.state = 'sinking'; k2.h = 0.8; k2.chain = 1; k2.owner = 0;
  place(c, 0, 1, 1);
  assert.ok(c.jump(0, null)); run(c, 0.15);
  assert.ok(c.move(0, 'E'));
  assert.equal(r2.x, 2); assert.equal(c.levelOf(r2), 1);
});

test('床から投げると、その方向の2段積みの手前で止まる', () => {
  const b = vs();
  const d = put(b, 1, 1, 4);
  put(b, 4, 1, 6); put(b, 4, 1, 6);
  place(b, 0, 0, 1); b.players[0].dir = 'E';
  assert.ok(b.lift(0)); run(b, 0.3);
  assert.ok(b.lift(0));
  assert.equal(d.x, 3);
  // 目の前が2段積みなら、自分の上に落ちてくる
  const c = vs();
  const e = put(c, 0, 0, 4); put(c, 1, 1, 6); put(c, 1, 1, 6);
  place(c, 0, 0, 1); c.players[0].dir = 'N';
  assert.ok(c.lift(0)); run(c, 0.3);
  c.players[0].dir = 'E';
  assert.ok(c.lift(0));
  assert.equal(e.x, 0); assert.equal(e.z, 1);
});

test('1段目の沈みかけ(透明になったものも)から、隣の1段目のダイスへ移れる', () => {
  for (const h of [0.8, 0.3]) {
    const b = vs();
    const k = put(b, 1, 1, 5); k.state = 'sinking'; k.h = h; k.chain = 1; k.owner = 0;
    put(b, 2, 1, 6);
    place(b, 0, 1, 1);
    assert.ok(b.move(0, 'E'), String(h));
    assert.equal(b.players[0].x, 2);
  }
});

test('持ち上げ → 置く(目はそのまま)', () => {
  const b = vs();
  const d = put(b, 1, 1, 4);
  place(b, 0, 0, 1);
  b.players[0].dir = 'E';
  assert.ok(b.lift(0));
  assert.equal(b.stack(1, 1).length, 0);
  assert.equal(d.state, 'carried');
  run(b, 0.3);
  assert.ok(b.move(0, 'N')); // 北の(0,0)に置く
  assert.equal(d.x, 0); assert.equal(d.z, 0); assert.equal(d.t, 4);
  assert.equal(d.state, 'idle');
  assert.equal(b.players[0].x, 0); assert.equal(b.players[0].z, 1); // 自分は動かない
});

test('持ち上げ → 投げる(向いている方向のいちばん奥まで飛び、着地する)', () => {
  const b = vs();
  const d = put(b, 1, 1, 4);
  put(b, 11, 1, 6); put(b, 11, 1, 6); // いちばん奥は2段で埋まっている
  place(b, 0, 0, 1);
  b.players[0].dir = 'E';
  b.lift(0);
  run(b, 0.3);
  assert.ok(b.lift(0));
  assert.equal(d.x, 10); // 置ける中でいちばん奥
  run(b, 3);
  assert.equal(d.state, 'idle');
  assert.equal(b.stack(10, 1)[0], d.id);
});

test('投げたダイスは境界の向こうへも飛ばせる', () => {
  const b = vs();
  const d = put(b, 4, 1, 4);
  place(b, 0, 3, 1);
  b.players[0].dir = 'E';
  b.lift(0);
  run(b, 0.3);
  assert.ok(b.lift(0));
  assert.equal(d.x, 11);
  assert.equal(b.region(d.x, d.z), 1);
});

test('スナップショットに特殊ダイス・持っているダイス・気絶が入る', () => {
  const b = vs(['ghost', 'iron']);
  put(b, 1, 1, 4, 'ghost'); put(b, 2, 2, 5, 'iron');
  const d = put(b, 1, 3, 6, 'magnet');
  place(b, 0, 0, 3); b.players[0].dir = 'E'; b.lift(0);
  b.players[1].stun = 2;
  const c = Board.fromSnapshot(JSON.parse(JSON.stringify(b.snapshot())));
  assert.equal(c.die(b.stack(1, 1)[0]).kind, 'ghost');
  assert.equal(c.die(d.id).state, 'carried');
  assert.equal(c.die(d.id).carrier, 0);
  assert.equal(c.players[0].carry, d.id);
  assert.equal(c.players[1].stun, 2);
  assert.equal(c.players[0].type, 'ghost');
});

test('氷ダイス: 氷にぶつかると止まり、ぶつかられた氷が同じ方向へ滑り出す', () => {
  const b = vs();
  const a = put(b, 1, 1, 4, 'ice'), c = put(b, 4, 1, 5, 'ice');
  place(b, 0, 0, 1);
  assert.ok(b.move(0, 'E'));
  run(b, 2);
  assert.equal(a.x, 3); assert.equal(c.x, 11); // c は端まで
  assert.equal(a.t, 4); assert.equal(c.t, 5);
  // 隣り合っている氷を押すと、手前は動かず奥だけが滑る
  const e = vs();
  const f = put(e, 1, 1, 4, 'ice'), g = put(e, 2, 1, 5, 'ice');
  place(e, 0, 0, 1);
  assert.ok(e.move(0, 'E')); run(e, 2);
  assert.equal(f.x, 1); assert.equal(g.x, 11); assert.equal(e.players[0].x, 0);
});

test('磁石ダイス: 動く向きと垂直に隣り合う磁石も、いっしょに転がる・滑る', () => {
  for (const ride of [true, false]) {
    const b = vs();
    const m = [0, 1, 2].map((z) => put(b, 2, z, 4, 'magnet'));
    const far = put(b, 1, 0, 4, 'magnet'); // 動く向きの後ろの磁石はくっつかない
    place(b, 0, ride ? 2 : 1, 1);
    const want = ride ? rollOrientation(m[0], 'E').t : 4;
    assert.ok(b.move(0, 'E')); run(b, 1);
    assert.deepEqual(m.map((d) => d.x), [3, 3, 3]);
    assert.ok(m.every((d) => d.t === want));
    assert.equal(far.x, 1);
  }
});

test('磁石ダイス: 動けない磁石(鉄にくっついている)はその場に残る', () => {
  const b = vs();
  const m = put(b, 2, 1, 4, 'magnet'), stuck = put(b, 2, 2, 4, 'magnet');
  put(b, 2, 3, 5, 'iron');
  place(b, 0, 1, 1);
  assert.ok(b.move(0, 'E')); run(b, 1);
  assert.equal(m.x, 3); assert.equal(stuck.x, 2);
});

test('チェインすると、つながっている1段目の沈みかけが0.9秒ぶん浮き上がる', () => {
  const b = vs();
  for (let i = 0; i < 3; i++) put(b, i, 0, 3);
  b.settle(b.die(b.stack(2, 0)[0]), 0);
  run(b, 2);
  const s = b.die(b.stack(2, 0)[0]);
  assert.ok(Math.abs(s.h - 0.75) < 0.01);
  b.settle(put(b, 3, 0, 3), 0);
  assert.ok(Math.abs(s.h - (0.75 + 0.9 / 8)) < 0.01);
});

test('ハッピーワンの1は、沈まずに2秒で消える。上に乗っていたダイスは床に降りる', () => {
  const b = vs();
  const k = put(b, 0, 0, 5); k.state = 'sinking'; k.h = 0.9; k.chain = 1; k.owner = 0;
  const one = put(b, 1, 0, 1), other = put(b, 4, 2, 1), top = put(b, 4, 2, 6);
  b.settle(one, 0);
  assert.equal(one.state, 'fading'); assert.equal(other.state, 'fading');
  run(b, 1.9);
  assert.equal(b.topHeight(1, 0), 1);
  run(b, 0.2);
  assert.ok(!b.dice.has(one.id) && !b.dice.has(other.id));
  assert.equal(b.levelOf(top), 0);
});

test('沈みきったダイス1個ごとに相手へ普通のダイスを1個送る(ハッピーワンの1は送らない)', () => {
  const b = vs();
  for (let i = 0; i < 4; i++) put(b, i, 0, 4);
  b.settle(b.die(b.stack(3, 0)[0]), 0); // CS 16 は攻撃なし
  put(b, 5, 3, 1); b.settle(put(b, 4, 0, 1), 0);
  run(b, 7.9);
  assert.equal(b.events.filter((e) => e.type === 'sendOne').length, 0);
  run(b, 0.2);
  assert.deepEqual(b.events.filter((e) => e.type === 'sendOne').map((e) => [e.from, e.to]), [[0, 1], [0, 1], [0, 1], [0, 1]]);
});

test('踏みつぶしたダイス1個ごとに、だれが消したものでも、踏みつぶした人が1個送る', () => {
  const b = vs();
  const k = put(b, 2, 1, 5); k.state = 'sinking'; k.h = 0.4; k.chain = 1; k.owner = 1;
  put(b, 1, 1, 3); place(b, 0, 1, 1);
  assert.ok(b.move(0, 'E'));
  assert.ok(!b.dice.has(k.id));
  assert.deepEqual(b.events.filter((e) => e.type === 'sendOne').map((e) => [e.from, e.to]), [[0, 1]]);
});

test('沈みきったぶんのダイスは、1段目が空いていれば地面から生え、ふさがっていれば上から降る', () => {
  const b = vs();
  b.sendOne(0);
  assert.equal(b.ojama[1].length, 0);
  assert.equal(b.warnings.filter((w) => b.region(w.x, w.z) === 1).length, 1);
  const c = vs();
  for (let z = 0; z < 4; z++) for (let x = 6; x < 12; x++) put(c, x, z, 6);
  c.sendOne(0); c.sendOne(0);
  assert.deepEqual(c.incoming(1).list.map((o) => o[2]), [1, 1]); // 1個ずつ別の列
  assert.equal(c.warnings.length, 0);
});

test('列の一部しか降らせる場所がなければ、残りは同じ列のまま持ち越す', () => {
  const b = vs(); b.checkLose = () => {};
  for (let z = 0; z < 4; z++) for (let x = 6; x < 12; x++) { put(b, x, z, 6); if (x !== 9 || z !== 2) put(b, x, z, 6); }
  b.sendAttack(0, 3, 9); b.sendAttack(0, 5, 60);
  run(b, 3);
  assert.deepEqual(b.incoming(1).list.map((o) => o[2]), [1, 0, 1]);
});

test('2段目の氷を持ち上げたら、隣の2段目にも、1段目の上に乗っていれば床にも置ける', () => {
  for (const onDie of [1, 2]) { // 1段目の上から / 2段目の上から
    const b = vs();
    for (const [x, z] of [[1, 1], [2, 1], [1, 0], [0, 1], [1, 2]]) put(b, x, z, 6);
    if (onDie === 2) put(b, 1, 1, 5);
    const ice = put(b, 2, 1, 4, 'ice');
    place(b, 0, 1, 1); b.players[0].dir = 'E';
    assert.ok(b.lift(0)); run(b, 0.3);
    assert.ok(b.move(0, 'N'));
    assert.equal(ice.x, 1); assert.equal(ice.z, 0); assert.equal(b.levelOf(ice), 1); assert.equal(ice.t, 4);
  }
  const c = vs(); // 床が空いていれば床にも置ける
  put(c, 1, 1, 6); put(c, 2, 1, 6); const ice = put(c, 2, 1, 4, 'ice');
  place(c, 0, 1, 1); c.players[0].dir = 'E';
  assert.ok(c.lift(0)); run(c, 0.3);
  assert.ok(c.move(0, 'N')); assert.equal(c.levelOf(ice), 0);
});

test('2段目から持ち上げた氷は、奥が1段で埋まっていても投げられる', () => {
  const b = vs();
  for (let x = 1; x < 12; x++) put(b, x, 1, 6);
  const ice = put(b, 2, 1, 4, 'ice');
  place(b, 0, 1, 1); b.players[0].dir = 'E';
  assert.ok(b.lift(0)); run(b, 0.3);
  assert.ok(b.lift(0)); run(b, 2);
  assert.equal(ice.x, 11); assert.equal(b.levelOf(ice), 1);
});

test('消すたびの攻撃は、必ず攻撃表の個数(0〜3個)どおり', () => {
  for (const [type, v, n, want] of [['allround', 2, 2, 3], ['allround', 4, 4, 0], ['ice', 3, 3, 0], ['magnet', 5, 5, 2], ['ghost', 6, 6, 1], ['iron', 2, 2, 0]]) {
    const b = vs([type, 'allround']);
    let last; for (let i = 0; i < n; i++) last = put(b, i % 6, Math.floor(i / 6), v);
    b.settle(last, 0);
    assert.equal(b.ojama[1].length, want, type + v);
  }
});

test('沈みかけの上の消えかけへ転がすと、消えかけは上書きされて3段に重ならない', () => {
  const b = vs();
  const k = put(b, 2, 1, 5); k.state = 'sinking'; k.h = 0.8; k.chain = 1; k.owner = 0;
  const f = put(b, 2, 1, 4); f.state = 'fading'; f.fade = 0.9; f.chain = 1; f.owner = 0;
  put(b, 1, 1, 3); place(b, 0, 1, 1);
  if (b.move(0, 'E')) assert.ok(!b.dice.has(f.id));
  assert.ok(b.stack(2, 1).length <= 2);
});

console.log(`\n${passed} tests passed`);
