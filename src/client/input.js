// キーボードとコントローラーの入力。割り当てはブラウザに保存して、人ごとに変えられる。

export const ACTIONS = [
  ['up', '移動 上(画面の右上)'],
  ['down', '移動 下(画面の左下)'],
  ['left', '移動 左(画面の左上)'],
  ['right', '移動 右(画面の右下)'],
  ['jump', 'ジャンプ(方向を押しながらで、その方向へ)'],
  ['lift', '持ち上げ・投げる(持ったまま方向で置く)'],
  ['turn', '向き変え(押しながら方向で、その場で向きだけ変える)'],
  ['camL', '視点 左回転'],
  ['camR', '視点 右回転'],
  ['confirm', '決定・スタート'],
  ['pause', 'ポーズ'],
  ['restart', 'やり直し'],
  ['back', '戻る・閉じる(メニュー)'],
];
const DIR_ACTIONS = ['up', 'down', 'left', 'right'];
const MENU_ACTIONS = ['confirm', 'back'];

// 各操作に2つまで割り当てられる
export const DEFAULT_BINDINGS = {
  key: {
    up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    jump: ['Space', 'KeyJ'], lift: ['KeyK', 'ShiftLeft'], turn: ['KeyF', 'KeyL'],
    camL: ['KeyQ', null], camR: ['KeyE', null], confirm: ['Enter', 'Space'], pause: ['KeyP', null], restart: ['KeyR', null],
    back: ['Escape', 'Backspace'],
  },
  // b = ボタン番号、a = スティックの軸(標準配置のコントローラー)
  pad: {
    up: ['b12', 'a1-'], down: ['b13', 'a1+'], left: ['b14', 'a0-'], right: ['b15', 'a0+'],
    jump: ['b1', null], lift: ['b2', null], turn: ['b7', 'b6'],
    camL: ['b4', null], camR: ['b5', null], confirm: ['b1', null], pause: ['b9', null], restart: ['b8', null],
    back: ['b0', 'b3'],
  },
};

const STORAGE_KEY = 'dice-roll-battle.bindings.v6';
export { DIR_ACTIONS };
const AXIS_ON = 0.5;

const KEY_NAMES = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'スペース', Enter: 'Enter', Escape: 'Esc', ShiftLeft: '左Shift', ShiftRight: '右Shift', ControlLeft: '左Ctrl', ControlRight: '右Ctrl', Tab: 'Tab', Backspace: 'BS' };
const PAD_NAMES = {
  b0: '× / A', b1: '○ / B', b2: '□ / X', b3: '△ / Y', b4: 'L1 / LB', b5: 'R1 / RB', b6: 'L2 / LT', b7: 'R2 / RT',
  b8: 'SHARE / VIEW', b9: 'OPTIONS / MENU', b10: 'L3', b11: 'R3', b12: '十字 ↑', b13: '十字 ↓', b14: '十字 ←', b15: '十字 →', b16: 'ホーム',
  'a0-': '左スティック ←', 'a0+': '左スティック →', 'a1-': '左スティック ↑', 'a1+': '左スティック ↓',
  'a2-': '右スティック ←', 'a2+': '右スティック →', 'a3-': '右スティック ↑', 'a3+': '右スティック ↓',
};

export function bindingLabel(device, code) {
  if (!code) return '—';
  if (device === 'key') {
    if (KEY_NAMES[code]) return KEY_NAMES[code];
    if (code.startsWith('Key')) return code.slice(3);
    if (code.startsWith('Digit')) return code.slice(5);
    if (code.startsWith('Numpad')) return 'テンキー' + code.slice(6);
    return code;
  }
  if (PAD_NAMES[code]) return PAD_NAMES[code];
  if (code[0] === 'b') return `ボタン${code.slice(1)}`;
  return `軸${code.slice(1)}`;
}

function clone(o) { return JSON.parse(JSON.stringify(o)); }

export class Input {
  constructor() {
    this.bindings = this.load();
    this.keysDown = new Set();
    this.padPrev = new Map(); // パッド番号 → 前回押されていた入力の集合
    this.padActive = new Set(); // 全パッド合計で今押されている入力
    this.edges = []; // このフレームで押された操作
    this.dirSince = {};
    this.capture = null;
    this.padName = '';

    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.keysDown.delete(e.code));
    window.addEventListener('blur', () => this.keysDown.clear());
  }

  load() {
    const b = clone(DEFAULT_BINDINGS);
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved) for (const dev of ['key', 'pad']) for (const [a] of ACTIONS) if (Array.isArray(saved[dev]?.[a])) b[dev][a] = saved[dev][a].slice(0, 2);
    } catch { /* 保存できない環境では毎回初期設定 */ }
    return b;
  }
  save() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.bindings)); } catch { /* 無視 */ } }
  resetDefaults() { this.bindings = clone(DEFAULT_BINDINGS); this.save(); }

  // 割り当て変更: 次に押したキー/ボタンを登録する
  startCapture(device, action, slot, done) { this.capture = { device, action, slot, done }; }
  cancelCapture() { const c = this.capture; this.capture = null; c?.done?.(false); }
  finishCapture(code) {
    const { device, action, slot, done } = this.capture;
    this.capture = null;
    // 同じキーがほかの操作に入っていたら外す(二重割り当て防止)。
    // ただし「メニュー用(決定・戻る)」と「ゲーム中用(ジャンプなど)」は場面が違うので、同じキーを使ってよい
    const group = (a) => (DIR_ACTIONS.includes(a) ? 'dir' : MENU_ACTIONS.includes(a) ? 'menu' : 'game');
    const g = group(action);
    for (const [a] of ACTIONS) {
      if (a !== action && g !== 'dir' && group(a) !== 'dir' && group(a) !== g) continue;
      this.bindings[device][a] = this.bindings[device][a].map((c) => (c === code ? null : c));
    }
    this.bindings[device][action][slot] = code;
    this.save();
    done?.(true);
  }
  clearSlot(device, action, slot) { this.bindings[device][action][slot] = null; this.save(); }

  onKeyDown(e) {
    const tag = e.target?.tagName;
    if (!this.capture && (tag === 'INPUT' || tag === 'TEXTAREA')) {
      if (e.code === 'Escape') { e.target.blur(); this.edges.push('back'); }
      return;
    }
    if (this.capture) {
      e.preventDefault();
      if (this.capture.device !== 'key') { if (e.code === 'Escape') this.cancelCapture(); return; }
      if (e.code === 'Escape') this.cancelCapture();
      else this.finishCapture(e.code);
      return;
    }
    const acts = this.actionsFor('key', e.code);
    if (acts.length) e.preventDefault();
    if (e.repeat) {
      for (const a of acts) if (DIR_ACTIONS.includes(a)) this.edges.push(a);
      return;
    }
    this.keysDown.add(e.code);
    for (const a of acts) this.edges.push(a);
  }

  actionsFor(device, code) {
    const out = [];
    for (const [a] of ACTIONS) if (this.bindings[device][a].includes(code)) out.push(a);
    return out;
  }

  // 毎フレーム呼ぶ
  poll(now) {
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    this.padName = pads[0]?.id ?? '';
    const activeAll = new Set();
    for (const pad of pads) {
      const active = new Set();
      pad.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.5) active.add(`b${i}`); });
      pad.axes.forEach((v, i) => { if (v <= -AXIS_ON) active.add(`a${i}-`); else if (v >= AXIS_ON) active.add(`a${i}+`); });
      const prev = this.padPrev.get(pad.index);
      if (prev) {
        for (const code of active) {
          if (prev.has(code)) continue;
          if (this.capture) {
            if (this.capture.device === 'pad') this.finishCapture(code);
            continue;
          }
          for (const a of this.actionsFor('pad', code)) this.edges.push(a);
        }
      }
      this.padPrev.set(pad.index, active);
      for (const c of active) activeAll.add(c);
    }
    this.padActive = activeAll;

    this.now = now;
    for (const d of DIR_ACTIONS) {
      const held = this.isHeld(d);
      if (held && this.dirSince[d] == null) this.dirSince[d] = now;
      if (!held) this.dirSince[d] = null;
    }
  }

  isHeld(action) {
    if (this.capture) return false;
    const k = this.bindings.key[action], p = this.bindings.pad[action];
    return k.some((c) => c && this.keysDown.has(c)) || p.some((c) => c && this.padActive.has(c));
  }

  // 押している方向のうち、いちばん新しく押したもの
  heldDir() {
    let best = null, t = -1;
    for (const d of DIR_ACTIONS) if (this.dirSince[d] != null && this.dirSince[d] > t) { best = d; t = this.dirSince[d]; }
    return best;
  }

  takeEdges() { const e = this.edges; this.edges = []; return e; }
}
