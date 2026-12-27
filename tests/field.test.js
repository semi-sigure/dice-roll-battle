// node tests/field.test.js
import assert from 'node:assert/strict';
import { Field, rollOrientation, SIZE, TIMING } from '../src/shared/field.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}

// 空のフィールドに好きなダイスを置くヘルパー
function emptyField() {
  const f = new Field({ seed: 1, initialDice: 0 });
  f.spawnTimer = 9999;
  f.spawnInterval = () => 9999;
  f.dropInterval = () => 9999;
  return f;
}
function put(f, x, z, t, n = null) {
  // t を上に、n は t と隣り合う面
  const nn = n ?? (t === 2 || t === 5 ? 1 : 2);
  const e = [1, 2, 3, 4, 5, 6].find((v) => v !== t && v !== 7 - t && v !== nn && v !== 7 - nn);
  const d = f.addDie(x, z, 'idle', 1);
  Object.assign(d, { t, n: nn, e });
  return d;
}
function run(f, sec) {
  const step = 1 / 60;
  for (let i = 0; i < Math.round(sec / step); i++) f.update(step);
}

test('向きの回転は4回で元に戻り、反対の面の和は常に7', () => {
  for (const dir of ['N', 'S', 'E', 'W']) {
    let o = { t: 1, n: 2, e: 3 };
    for (let i = 0; i < 4; i++) {
      o = rollOrientation(o, dir);
      assert.notEqual(o.t, o.n); assert.notEqual(o.t, 7 - o.n);
      assert.notEqual(o.t, o.e); assert.notEqual(o.n, o.e);
    }
    assert.deepEqual(o, { t: 1, n: 2, e: 3 });
  }
  // 東に転がすと西の面(7-e)が上に来る
  assert.equal(rollOrientation({ t: 1, n: 2, e: 3 }, 'E').t, 4);
  assert.equal(rollOrientation({ t: 1, n: 2, e: 3 }, 'S').t, 2);
});

test('ダイスの上で空きマスへ動くと転がる', () => {
  const f = emptyField();
  const d = put(f, 2, 2, 1, 2); // e=3
  f.player.x = 2; f.player.z = 2;
  assert.ok(f.move('E'));
  assert.equal(d.x, 3);
  assert.equal(d.t, 4);
  assert.equal(f.player.x, 3);
});

test('床から押すとスライドし、目は変わらない', () => {
  const f = emptyField();
  const d = put(f, 1, 0, 5);
  f.player.x = 0; f.player.z = 0;
  assert.ok(f.move('E'));
  assert.equal(d.x, 2); assert.equal(d.t, 5); assert.equal(f.player.x, 1);
});

test('床からは、押せないダイスに移動で乗れない', () => {
  const f = emptyField();
  put(f, 1, 0, 5); put(f, 2, 0, 3);
  f.player.x = 0; f.player.z = 0;
  assert.equal(f.move('E'), false);
});

test('床から1段目へは、沈みかけのダイスへ歩いて移れる(半分以上残っていても)', () => {
  const f = emptyField();
  put(f, 1, 0, 2); const b = put(f, 2, 0, 2);
  f.settle(b, true);
  run(f, 0.5);
  assert.ok(b.h > 0.5);
  f.player.x = 3; f.player.z = 0;
  assert.ok(f.move('W'));
  assert.equal(f.player.x, 2);
});

test('床からはジャンプでも1段目に上がれない', () => {
  const f = emptyField();
  put(f, 1, 0, 5); put(f, 2, 0, 3);
  f.player.x = 0; f.player.z = 0;
  f.jump(0, 'E'); // 2マス先も隣もダイス → 跳べない
  assert.equal(f.player.x, 0);
});

test('同じ高さのダイスへは歩いて渡る', () => {
  const f = emptyField();
  const a = put(f, 0, 0, 2); const b = put(f, 1, 0, 6);
  f.player.x = 0; f.player.z = 0;
  f.move('E');
  assert.equal(a.x, 0); assert.equal(b.x, 1); assert.equal(f.player.x, 1);
});

test('目の数以上つなげるとバニッシュ(3を3個)。スコア=3×3×1', () => {
  const f = emptyField();
  put(f, 0, 0, 3); put(f, 1, 0, 3);
  const d = put(f, 2, 1, 3, 2); // 北に転がすと 7-n=5 が上…なので向きを調整
  // 北へ転がすと上は 7-n になる。上を3にしたいので n=4 で置く
  Object.assign(d, { t: 2, n: 4, e: 6 }); // 2の向き → 北へ転がすと 3
  assert.equal(rollOrientation(d, 'N').t, 3);
  f.player.x = 2; f.player.z = 1;
  f.move('N');
  run(f, TIMING.roll + 0.05);
  const sinking = [...f.dice.values()].filter((o) => o.state === 'sinking');
  assert.equal(sinking.length, 3);
  assert.equal(f.score, 9);
});

test('足りないと消えない', () => {
  const f = emptyField();
  put(f, 0, 0, 4); put(f, 1, 0, 4); put(f, 2, 0, 4);
  const d = put(f, 0, 2, 4);
  f.settle(d, true);
  assert.equal([...f.dice.values()].filter((o) => o.state === 'sinking').length, 0);
});

test('沈みかけに同じ目をつなげるとチェイン。マニュアルの例 3×3×1 + 3×4×2 = 33', () => {
  const f = emptyField();
  const a = put(f, 0, 0, 3), b = put(f, 1, 0, 3), c = put(f, 2, 0, 3);
  f.settle(c, true);
  assert.equal(f.score, 9);
  const d = put(f, 3, 0, 3);
  f.settle(d, true);
  assert.equal(d.state, 'sinking');
  assert.equal(d.chain, 2);
  assert.equal(f.score, 33);
  assert.equal(f.maxChain, 2);
});

test('沈みきるとダイスは消える', () => {
  const f = emptyField();
  put(f, 0, 0, 2); const b = put(f, 1, 0, 2);
  f.settle(b, true);
  run(f, TIMING.sink + 0.1);
  assert.equal(f.dice.size, 0);
});

test('ハッピーワン: 沈みかけに1をつなげると、足元以外の1が全部消える', () => {
  const f = emptyField();
  put(f, 0, 0, 2); const b = put(f, 1, 0, 2);
  f.settle(b, true);
  const one = put(f, 2, 0, 1);
  const otherOnes = [put(f, 5, 5, 1), put(f, 4, 3, 1)];
  f.player.x = 2; f.player.z = 0;
  f.settle(one, true);
  assert.equal(one.state, 'idle'); // 足元の1は残る
  for (const o of otherOnes) assert.equal(o.state, 'sinking');
  assert.equal(f.score, 2 * 2 * 1 + 2);
});

test('1はふつうの方法では消えない', () => {
  const f = emptyField();
  const a = put(f, 0, 0, 1); put(f, 1, 0, 1);
  f.settle(a, true);
  assert.equal(a.state, 'idle');
});

test('半分沈んだ1段目は透明になり、転がしてきたダイスで潰せる(同じ目ならチェイン)', () => {
  const f = emptyField();
  put(f, 0, 0, 2); const b = put(f, 1, 0, 2);
  f.settle(b, true);
  run(f, TIMING.sink * 0.55);
  assert.ok(b.h <= 0.5);
  const r = put(f, 2, 0, 5);
  Object.assign(r, { t: 5, n: 1, e: 2 }); // 西へ転がすと上は 2
  f.player.x = 2; f.player.z = 0;
  const before = f.score;
  assert.ok(f.move('W'));
  assert.ok(!f.dice.has(b.id)); // 潰された
  assert.equal(f.stack(1, 0)[0], r.id);
  run(f, 0.3);
  assert.equal(r.state, 'sinking'); // (0,0) の沈みかけの2とつながってチェイン
  assert.equal(r.chain, 2);
  assert.equal(f.score - before, 2 * 2 * 2);
});

test('沈みかけの上のダイスは、透明になったとき自動で落ちて下を潰す。条件を満たせば予約チェイン(チェイン数+2)', () => {
  const f = emptyField();
  put(f, 0, 0, 2); const b = put(f, 1, 0, 2);
  f.settle(b, true);
  const top = f.addDie(1, 0, 'idle', 1);
  Object.assign(top, { t: 2, n: 1, e: 3 });
  const before = f.score;
  run(f, TIMING.sink * 0.55);
  assert.ok(!f.dice.has(b.id));
  assert.equal(f.levelOf(top), 0);
  assert.equal(top.state, 'sinking');
  assert.equal(f.score - before, 2 * 2 * 3); // 目2 × リンク2 × 3チェイン(1 + 2)
});

test('落ちたダイスが条件を満たさなければ、チェインにならずに残る', () => {
  const f = emptyField();
  put(f, 0, 0, 2); const b = put(f, 1, 0, 2);
  f.settle(b, true);
  const top = f.addDie(1, 0, 'idle', 1);
  Object.assign(top, { t: 5, n: 1, e: 3 });
  run(f, TIMING.sink * 0.55);
  assert.equal(f.levelOf(top), 0);
  assert.equal(top.state, 'idle');
});

test('沈みかけが実体のあるうちでも、乗っているダイスごと上に転がって乗れる', () => {
  const f = emptyField();
  put(f, 0, 0, 2); const b = put(f, 1, 0, 2);
  f.settle(b, true);
  run(f, 0.5); // まだ高い
  put(f, 2, 0, 5);
  f.player.x = 2; f.player.z = 0;
  f.move('W');
  assert.equal(f.stack(1, 0).length, 2);
});

test('1段目が全部埋まるとゲームオーバー', () => {
  const f = emptyField();
  for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) f.addDie(x, z, 'idle', 1);
  f.update(0.01);
  assert.ok(f.gameOver);
});

test('せり上がりはプレイヤーのいるマスには出ない', () => {
  const f = new Field({ seed: 42, initialDice: 0 });
  f.player.x = 0; f.player.z = 0;
  for (let i = 0; i < 200; i++) {
    const c = f.randomEmptyCell();
    assert.ok(!(c.x === 0 && c.z === 0));
  }
});

test('2段目は、予兆のあと自動で上から降ってくる', () => {
  const f = emptyField();
  const base = put(f, 2, 2, 5);
  f.regions[0].dropTimer = 0;
  f.dropInterval = () => 9999;
  f.update(0.01);
  const w = f.warnings.find((q) => q.kind === 'drop');
  assert.ok(w && w.x === 2 && w.z === 2);
  run(f, TIMING.dropWarn + 3);
  assert.equal(f.stack(2, 2).length, 2);
  assert.equal(f.topHeight(2, 2), 2);
  assert.equal(f.stack(2, 2)[0], base.id);
});

test('自動の落下は、1段だけのダイスの上にしか予兆を出さない(床や2段の上には出さない)', () => {
  const f = emptyField();
  put(f, 0, 0, 5); put(f, 0, 0, 6);
  f.regions[0].dropTimer = 0;
  f.update(0.01);
  assert.equal(f.warnings.filter((q) => q.kind === 'drop').length, 0);
});

test('せり上がりで同じ目がそろっても、それだけでは消えない(プレイヤーが動かすと消える)', () => {
  const f = emptyField();
  put(f, 0, 0, 3); put(f, 1, 0, 3);
  const r = f.addDie(2, 0, 'rising', 0.9);
  Object.assign(r, { t: 3, n: 2, e: 1 });
  run(f, 1);
  assert.equal(r.state, 'idle');
  assert.equal([...f.dice.values()].filter((d) => d.state === 'sinking').length, 0);
  // プレイヤーがその場ジャンプで関わると消える
  f.player.x = 2; f.player.z = 0;
  f.jump(0, null);
  run(f, 0.6);
  assert.equal(r.state, 'sinking');
});

test('同じシードなら同じ盤面になる', () => {
  const a = new Field({ seed: 7 }), b = new Field({ seed: 7 });
  run(a, 20); run(b, 20);
  const sig = (f) => [...f.dice.values()].map((d) => `${d.x},${d.z},${d.t}`).join('|');
  assert.equal(sig(a), sig(b));
});

test('せり上がりの前に雷の予兆が出て、そのあとダイスが出る', () => {
  const f = new Field({ seed: 3, initialDice: 0 });
  f.spawnTimer = 0;
  f.update(0.01);
  assert.equal(f.warnings.length, 1);
  assert.equal(f.dice.size, 0);
  const w = { ...f.warnings[0] };
  f.spawnTimer = 999; f.spawnInterval = () => 999;
  run(f, TIMING.warn + 0.05);
  assert.equal(f.dice.size, 1);
  const d = [...f.dice.values()][0];
  assert.equal(d.x, w.x); assert.equal(d.z, w.z); assert.equal(d.state, 'ghost');
  assert.equal(f.stack(d.x, d.z).length, 0); // 透明なあいだはマスに入っていない
  run(f, TIMING.rise * TIMING.ghost + 0.05);
  assert.equal(d.state, 'rising');
  assert.equal(f.stack(d.x, d.z).length, 1);
  run(f, TIMING.rise);
  assert.equal(d.state, 'idle');
});

test('透明なせり上がりの上は歩いて通れる', () => {
  const f = emptyField();
  const g = f.addGhost(1, 0);
  g.h = 0.2;
  f.player.x = 0; f.player.z = 0;
  assert.ok(f.move('E'));
  assert.equal(f.player.x, 1);
  assert.ok(f.topHeight(1, 0) < 0.01);
});

test('透明なせり上がりの上にダイスを転がして乗せると出現中止', () => {
  const f = emptyField();
  const g = f.addGhost(1, 0);
  g.h = 0.2;
  put(f, 2, 0, 3);
  f.player.x = 2; f.player.z = 0;
  assert.ok(f.move('W'));
  run(f, 0.05);
  assert.ok(!f.dice.has(g.id));
  assert.equal(f.dice.size, 1);
});

test('実体化したときにプレイヤーが立っていると持ち上がる', () => {
  const f = emptyField();
  const g = f.addGhost(1, 0);
  g.h = 0.25;
  f.player.x = 1; f.player.z = 0;
  run(f, TIMING.rise);
  assert.equal(g.state, 'idle');
  assert.equal(f.topHeight(1, 0), 1);
});

test('予兆のマスにダイスを押し込むと、せり上がりは取りやめ', () => {
  const f = emptyField();
  f.warnings.push({ x: 2, z: 0, t: TIMING.warn });
  put(f, 1, 0, 5);
  f.player.x = 0; f.player.z = 0;
  assert.ok(f.move('E'));
  run(f, TIMING.warn + 0.05);
  assert.equal(f.dice.size, 1);
});

test('せり上がり中のダイスからは床に降りられないが、隣のダイスへは移れる', () => {
  const f = emptyField();
  const r = f.addDie(1, 1, 'rising', 0.4);
  put(f, 2, 1, 3);
  f.player.x = 1; f.player.z = 1;
  assert.equal(f.move('W'), false); // 床へは降りられない
  assert.equal(f.player.x, 1);
  assert.ok(f.move('E')); // 高さが違っても隣のダイスへは移れる
  assert.equal(f.player.x, 2);
});

test('ひとり練習: 画面と同じ move(0, 方向) の呼び方でも動ける', () => {
  const f = new Field({ seed: 1, initialDice: 0 });
  f.player.x = 2; f.player.z = 2;
  assert.ok(f.move(0, 'E'));
  assert.equal(f.player.x, 3);
});

console.log(`\n${passed} tests passed`);
