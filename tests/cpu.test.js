// node tests/cpu.test.js
import assert from 'node:assert/strict';
import { Board, Field, vsRegions, VS_W, VS_D } from '../src/shared/field.js';
import { Cpu, CPU_LEVELS } from '../src/shared/cpu.js';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok -', name); }

test('目の前で消せるときは、消す手を選ぶ', () => {
  const f = new Field({ seed: 1, initialDice: 0 });
  f.spawnTimer = 9999; f.spawnInterval = () => 9999;
  const put = (x, z, o) => { const d = f.addDie(x, z, 'idle', 1); Object.assign(d, o); return d; };
  put(2, 3, { t: 3, n: 1, e: 2 }); put(3, 3, { t: 3, n: 1, e: 2 });
  put(4, 4, { t: 2, n: 4, e: 6 }); // 北へ転がすと3になって3個つながる
  f.player.x = 4; f.player.z = 4;
  const cpu = new Cpu('strong', () => 0.5);
  assert.equal(cpu.plan(f, 0), 'N');
});

test('先読みしても元の盤面は変わらない', () => {
  const b = new Board({ seed: 9, width: VS_W * 2, depth: VS_D * 2, regions: vsRegions(4), initialDice: 10 });
  const before = JSON.stringify(b.snapshot());
  new Cpu('strong').plan(b, 2);
  assert.equal(JSON.stringify(b.snapshot()), before);
});

test('CPUだけで対戦させても止まらずに進み、スコアが入る', () => {
  for (const level of Object.keys(CPU_LEVELS)) {
    const b = new Board({ seed: 3, width: VS_W * 2, depth: VS_D * 2, regions: vsRegions(4), initialDice: 8 });
    const cpus = b.players.map(() => new Cpu(level));
    const t0 = Date.now();
    for (let i = 0; i < 30 * 60 && b.players.filter((p) => p.alive).length > 1; i++) {
      b.players.forEach((p, pi) => { if (!p.alive) return; const d = cpus[pi].think(b, pi, 1 / 30); if (d) b.move(pi, d); });
      b.update(1 / 30);
      b.events.length = 0;
    }
    const total = b.players.reduce((s, p) => s + p.score, 0);
    const ms = Date.now() - t0;
    console.log(`   ${CPU_LEVELS[level].label}: 60秒ぶんで合計スコア ${total}、計算 ${ms}ms`);
    assert.ok(total > 0);
  }
});

console.log(`\n${passed} tests passed`);
