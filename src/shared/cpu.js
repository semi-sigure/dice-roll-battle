// CPUの思考。数手先まで盤面をコピーして試し、いちばん良くなる1手目を選ぶ。
// サーバー(オンライン対戦)とブラウザ(練習モード)の両方で使う。

export const CPU_LEVELS = {
  weak: { label: 'よわい', depth: 1, interval: 0.55, random: 0.25 },
  normal: { label: 'ふつう', depth: 2, interval: 0.3, random: 0.08 },
  strong: { label: 'つよい', depth: 3, interval: 0.12, random: 0 },
};

const DIRS = ['N', 'S', 'E', 'W'];
// 先読みで試す手: 移動4方向 + ジャンプ4方向 + 持ち上げ(持っているときは投げる。持っているときの移動は「置く」)
const ACTS = [...DIRS, 'jN', 'jS', 'jE', 'jW', 'jC', 'lift'];

// 盤面の良さ(pi のプレイヤーから見て)
export function evaluate(b, pi, baseScore) {
  const p = b.players[pi];
  if (!p.alive) return -1e6;
  let v = (p.score - baseScore) * 12; // その場で消せたら大きく加点
  const r = b.regions[pi];
  const seen = new Set();
  let filled2 = 0;
  for (let z = r.z0; z < r.z0 + r.d; z++) {
    for (let x = r.x0; x < r.x0 + r.w; x++) {
      const s = b.stack(x, z);
      if (s.length >= 2) filled2++;
      for (const id of s) {
        if (seen.has(id)) continue;
        const d = b.die(id);
        if (!d || d.jumbo || d.state !== 'idle' || d.anim || d.t === 1) continue;
        // 同じ目でつながっているかたまりが、消える個数に近いほど良い
        const comp = b.component(d).filter((o) => o.state === 'idle' && !o.jumbo);
        for (const o of comp) seen.add(o.id);
        const frac = Math.min(1, comp.length / d.t);
        v += frac * frac * d.t * 1.5;
      }
    }
  }
  v -= filled2 * filled2 * 0.15; // 2段目が埋まってくると危ない
  if (b.topHeight(p.x, p.z) >= 0.95) v += 1.5; // ダイスに乗っていると転がせる
  // 自分のフィールドのダイスが少ないほど少し良い(投げて相手に押し付ける動きにつながる)
  let own = 0;
  for (let z = r.z0; z < r.z0 + r.d; z++) for (let x = r.x0; x < r.x0 + r.w; x++) own += b.stack(x, z).length;
  v -= own * 0.08;
  if (p.carry != null) v -= 0.3; // 持ちっぱなしは少しだけ損
  return v;
}

export class Cpu {
  constructor(level = 'normal', rng = Math.random) {
    this.level = CPU_LEVELS[level] ? level : 'normal';
    this.cfg = CPU_LEVELS[this.level];
    this.rng = rng;
    this.cool = this.rng() * this.cfg.interval;
  }

  // 毎フレーム呼ぶ。やる手('N' / 'jN' / 'lift' など)を返す(何もしないときは null)。board.doAct で実行する
  think(board, pi, dt) {
    this.cool -= dt;
    if (this.cool > 0 || !board.canAct(pi)) return null;
    this.cool = this.cfg.interval * (0.8 + this.rng() * 0.4);
    if (this.rng() < this.cfg.random) return DIRS[Math.floor(this.rng() * 4)];
    return this.plan(board, pi);
  }

  plan(board, pi) {
    const base = board.clone();
    const baseScore = base.players[pi].score;
    const stay = evaluate(base, pi, baseScore);
    let best = null, bestV = -Infinity;
    const search = (b, depth, first) => {
      for (const act of ACTS) {
        if (!b.mayAct(pi, act)) continue;
        const c = b.clone();
        if (!c.simMove(pi, act)) continue;
        const f = first ?? act;
        // 早く良くなる手を少し優先し、同点はばらけさせる
        const v = evaluate(c, pi, baseScore) - depth * 0.05 + this.rng() * 0.3;
        if (v > bestV) { bestV = v; best = f; }
        if (depth + 1 < this.cfg.depth) search(c, depth + 1, f);
      }
    };
    search(base, 0, null);
    // 何をしても良くならないときは、うろうろして次の形を探す
    if (best && bestV < stay + 0.4 && this.rng() < 0.5) return DIRS[Math.floor(this.rng() * 4)];
    return best;
  }
}
