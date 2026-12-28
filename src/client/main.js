import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Field, Board, DIRS, TIMING, vsRegions, vsSize, TYPES, TYPE_KEYS, DICE_LABELS } from '../shared/field.js';
import { Input, ACTIONS, DIR_ACTIONS, bindingLabel } from './input.js';
import { Net } from './net.js';
import { MEMBERS, memberById, memberImg } from '../shared/members.js';
import { Cpu, CPU_LEVELS } from '../shared/cpu.js';
import { makeFusakko, typeIcon, CHAR_HEIGHT } from './fusakko.js';

const PLAYER_COLORS = ['#ff8a3d', '#4fb3ff', '#6fdc7a', '#ff6fb5'];
const REGION_TINTS = [['#6a4fa8', '#5a4196'], ['#43589e', '#384b8c'], ['#3f6c79', '#355d69'], ['#7a4a8a', '#6a3d79']];

// ---------- ダイスの面 ----------
// 面の色: 1白、2黄、3青、4水色、5緑、6ピンク
const FACE_COLORS = { 1: '#ffffff', 2: '#ffe45c', 3: '#7aa2ff', 4: '#a8ecff', 5: '#9fe58f', 6: '#ffaed3' };
const PIPS = {
  1: [[0.5, 0.5]],
  2: [[0.27, 0.27], [0.73, 0.73]],
  3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
  4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]],
  5: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.5], [0.25, 0.75], [0.75, 0.75]],
  6: [[0.27, 0.22], [0.73, 0.22], [0.27, 0.5], [0.73, 0.5], [0.27, 0.78], [0.73, 0.78]],
};

const faceCanvases = {};
function drawFace(v, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = FACE_COLORS[v];
  g.fillRect(0, 0, size, size);
  for (const [px, py] of PIPS[v]) {
    g.beginPath();
    g.arc(px * size, py * size, v === 1 ? size * 0.16 : size * 0.085, 0, Math.PI * 2);
    g.fillStyle = v === 1 ? '#e8243c' : '#2a2246';
    g.fill();
  }
  return c;
}
const faceMaterials = {};
for (let v = 1; v <= 6; v++) {
  faceCanvases[v] = drawFace(v);
  const tex = new THREE.CanvasTexture(faceCanvases[v]);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  faceMaterials[v] = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.0 });
}
const ghostMaterials = {};
for (let v = 1; v <= 6; v++) {
  ghostMaterials[v] = faceMaterials[v].clone();
  Object.assign(ghostMaterials[v], { transparent: true, opacity: 0.32, depthWrite: false, emissive: new THREE.Color('#7fe8ff'), emissiveIntensity: 0.25 });
}
// 特殊ダイス: 種類ごとに専用の面(模様と、隅の漢字)を描いて一目で分かるようにする
const KIND_LOOK = {
  ice: { mark: '氷', pip: '#0b4f8a', one: '#e8243c', markColor: '#0b6fb8' },
  ghost: { mark: '霊', pip: '#4b2a86', one: '#e8243c', markColor: '#6b3fc0' },
  magnet: { mark: '磁', pip: '#ffffff', one: '#ffffff', markColor: '#ffffff' },
  iron: { mark: '鉄', pip: '#e6e9ee', one: '#ff5a5a', markColor: '#ffffff' },
};
function drawKindFace(v, kind, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const L = KIND_LOOK[kind];
  if (kind === 'ice') {
    const gr = g.createLinearGradient(0, 0, size, size);
    gr.addColorStop(0, '#e9fbff'); gr.addColorStop(1, '#8fdcff');
    g.fillStyle = gr; g.fillRect(0, 0, size, size);
    // 霜の模様
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 2;
    for (const [x0, y0, x1, y1] of [[0, 30, 40, 0], [0, 70, 70, 0], [60, size, size, 60], [100, size, size, 100], [10, 110, 30, 128]]) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
    g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.strokeRect(3, 3, size - 6, size - 6);
  } else if (kind === 'ghost') {
    g.fillStyle = '#efe4ff'; g.fillRect(0, 0, size, size);
    // ゆらゆらした模様
    g.fillStyle = 'rgba(150,110,230,0.35)';
    g.beginPath(); g.moveTo(0, size);
    for (let x = 0; x <= size; x += 16) g.quadraticCurveTo(x + 8, size - 26, x + 16, size - 12);
    g.lineTo(size, size); g.fill();
    g.setLineDash([8, 6]); g.strokeStyle = '#9c7ae0'; g.lineWidth = 5; g.strokeRect(4, 4, size - 8, size - 8); g.setLineDash([]);
  } else if (kind === 'magnet') {
    // 赤と青の2色(磁石のN極・S極)
    g.fillStyle = '#e8343c'; g.fillRect(0, 0, size, size);
    g.fillStyle = '#2f5be0'; g.beginPath(); g.moveTo(size, 0); g.lineTo(size, size); g.lineTo(0, size); g.fill();
    g.strokeStyle = '#1a1a24'; g.lineWidth = 6; g.strokeRect(3, 3, size - 6, size - 6);
  } else if (kind === 'iron') {
    const gr = g.createLinearGradient(0, 0, 0, size);
    gr.addColorStop(0, '#5d6470'); gr.addColorStop(1, '#383d46');
    g.fillStyle = gr; g.fillRect(0, 0, size, size);
    // ヘアライン
    g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 1;
    for (let y = 2; y < size; y += 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(size, y); g.stroke(); }
    // 四隅のリベット
    for (const [x, y] of [[12, 12], [size - 12, 12], [12, size - 12], [size - 12, size - 12]]) {
      g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fillStyle = '#9aa2ad'; g.fill();
    }
    g.strokeStyle = '#22262d'; g.lineWidth = 5; g.strokeRect(2.5, 2.5, size - 5, size - 5);
  }
  for (const [px, py] of PIPS[v]) {
    g.beginPath();
    g.arc(px * size, py * size, v === 1 ? size * 0.15 : size * 0.08, 0, Math.PI * 2);
    g.fillStyle = v === 1 ? L.one : L.pip;
    g.fill();
  }
  // 隅に種類の漢字
  g.font = `bold ${size * 0.3}px "Hiragino Sans","Yu Gothic UI","Meiryo",sans-serif`;
  g.textAlign = 'right'; g.textBaseline = 'bottom';
  g.lineWidth = 4; g.strokeStyle = kind === 'iron' || kind === 'magnet' ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.9)';
  g.strokeText(L.mark, size - 8, size - 4);
  g.fillStyle = L.markColor; g.fillText(L.mark, size - 8, size - 4);
  return c;
}
const KIND_MAT = {
  ice: { roughness: 0.12, metalness: 0.05, opacity: 0.88, emissive: '#5fd0ff', ei: 0.12 },
  ghost: { roughness: 0.5, metalness: 0, opacity: 0.55, emissive: '#b090ff', ei: 0.25 },
  magnet: { roughness: 0.35, metalness: 0.3 },
  iron: { roughness: 0.3, metalness: 0.8 },
};
const kindMaterials = {};
for (const kind of Object.keys(KIND_LOOK)) {
  kindMaterials[kind] = {};
  for (let v = 1; v <= 6; v++) {
    const tex = new THREE.CanvasTexture(drawKindFace(v, kind));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const st = KIND_MAT[kind];
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: st.roughness, metalness: st.metalness });
    if (st.emissive) { m.emissive = new THREE.Color(st.emissive); m.emissiveIntensity = st.ei; }
    if (st.opacity) { m.transparent = true; m.opacity = st.opacity; m.depthWrite = st.opacity > 0.7; }
    kindMaterials[kind][v] = m;
  }
}
// 消えかけのダイスは、消した人の色に染める
const tintCache = new Map();
function tintedMaterials(o, color, clear) {
  const key = `${o.t}${o.n}${o.e}|${color}|${clear ? 1 : 0}`;
  let m = tintCache.get(key);
  if (!m) {
    const base = new THREE.Color(color);
    const make = (v) => {
      const mat = faceMaterials[v].clone();
      mat.color = new THREE.Color('#ffffff').lerp(base, 0.55);
      mat.emissive = base.clone(); mat.emissiveIntensity = 0.45;
      if (clear) { mat.transparent = true; mat.opacity = 0.42; mat.depthWrite = false; }
      return mat;
    };
    const F = {}; for (let v = 1; v <= 6; v++) F[v] = make(v);
    m = [F[o.e], F[7 - o.e], F[o.t], F[7 - o.t], F[7 - o.n], F[o.n]];
    tintCache.set(key, m);
  }
  return m;
}
const matCache = new Map();
function materialsFor(o, ghost = false, kind = null) {
  const key = `${o.t}${o.n}${o.e}${ghost ? 'g' : ''}${kind || ''}`;
  let m = matCache.get(key);
  if (!m) {
    const F = ghost ? ghostMaterials : kind ? kindMaterials[kind] : faceMaterials;
    // BoxGeometry の面の順: +x, -x, +y, -y, +z, -z
    m = [F[o.e], F[7 - o.e], F[o.t], F[7 - o.t], F[7 - o.n], F[o.n]];
    matCache.set(key, m);
  }
  return m;
}

// ---------- シーン ----------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
renderer.setClearColor(0x000000, 0); // 背景は CSS(#game の img/sky.webp)
scene.fog = new THREE.Fog('#14122b', 22, 44);

const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 120);

scene.add(new THREE.HemisphereLight('#d9d4ff', '#3a2f63', 1.1));
const sun = new THREE.DirectionalLight('#ffffff', 2.0);
sun.position.set(-6, 14, 7);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 40 });
sun.shadow.bias = -0.0005;
scene.add(sun);

let W = 6, D = 6;
const wx = (x) => x - (W - 1) / 2;
const wz = (z) => z - (D - 1) / 2;

function slotColor(i) {
  const r = roster.find((x) => x.slot === i);
  if (r) return memberById(r.id).color;
  return PLAYER_COLORS[i];
}

// 床(盤面の形が変わったら作り直す)
let floorGroup = null, floorKey = '';
const tileGeo = new THREE.BoxGeometry(0.97, 0.3, 0.97);
// マスは座布団。白っぽい布の画像に、陣地ごとの色を掛ける
const cushionTex = new THREE.TextureLoader().load('img/cushion.webp');
cushionTex.colorSpace = THREE.SRGBColorSpace; cushionTex.anisotropy = 8;
const tileMat = (color) => new THREE.MeshStandardMaterial({ color, map: cushionTex, roughness: 0.95 });
const tileMats = REGION_TINTS.map(([a, b]) => [tileMat(a), tileMat(b)]);
const baseMat = new THREE.MeshStandardMaterial({ color: '#2a2358', roughness: 0.9 });

function buildFloor(board) {
  const key = `${board.width}x${board.depth}:${board.regions.map((r, i) => `${r.x0},${r.z0},${r.w},${r.d},${slotColor(i)}`).join('|')}:${board.players.length}`;
  if (key === floorKey) return;
  floorKey = key;
  if (floorGroup) { scene.remove(floorGroup); floorGroup.traverse((o) => { if (o.geometry && o.geometry !== tileGeo) o.geometry.dispose(); }); }
  W = board.width; D = board.depth;
  floorGroup = new THREE.Group();
  const multi = board.regions.length > 1;
  board.regions.forEach((r, i) => {
    const mats = multi ? tileMats[i] : [tileMat('#5b4fb0'), tileMat('#4a3f99')];
    for (let z = r.z0; z < r.z0 + r.d; z++) for (let x = r.x0; x < r.x0 + r.w; x++) {
      const t = new THREE.Mesh(tileGeo, mats[(x + z) % 2]);
      t.position.set(wx(x), -0.15, wz(z));
      t.receiveShadow = true;
      floorGroup.add(t);
    }
    const base = new THREE.Mesh(new THREE.BoxGeometry(r.w + 0.2, 1.2, r.d + 0.2), baseMat);
    base.position.set(wx(r.x0) + (r.w - 1) / 2, -0.92, wz(r.z0) + (r.d - 1) / 2);
    floorGroup.add(base);
    // ふち(プレイヤーの色)
    const color = multi ? slotColor(i) : '#ff7ac8';
    const rimMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35 });
    const cx = wx(r.x0) + (r.w - 1) / 2, cz = wz(r.z0) + (r.d - 1) / 2;
    for (const [sx, sz, w, d] of [[0, -1, r.w + 0.2, 0.08], [0, 1, r.w + 0.2, 0.08], [-1, 0, 0.08, r.d + 0.2], [1, 0, 0.08, r.d + 0.2]]) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), rimMat);
      rim.position.set(cx + sx * (r.w / 2 + 0.06), -0.27, cz + sz * (r.d / 2 + 0.06));
      floorGroup.add(rim);
    }
  });
  scene.add(floorGroup);
}

// ---------- プレイヤー(キャラ「フサっ子」) ----------
// 表情の状態。happy / effort は表示を続ける時刻、outAt は脱落した時刻
const newMood = () => ({ happy: 0, effort: 0, wasAlive: false, outAt: null, blinkSeed: Math.random() * 4 });
const OUT_SHOW = 1.6; // 脱落したあと、泣き顔で消えていくまでの秒数
function setMood(slot, kind, sec) { const m = playerMeshes[slot]?.userData.mood; if (m) m[kind] = performance.now() / 1000 + sec; }
function faceFor(p, m, nowSec, winner) {
  if (!p.alive) return 'sad';
  if (p.stun > 0) return 'stun';
  if (p.carry != null || nowSec < m.effort) return 'effort';
  if (winner || nowSec < m.happy) return 'happy';
  return (nowSec + m.blinkSeed) % 4 < 0.14 ? 'blink' : 'normal';
}
function makePlayer(color) {
  const g = makeFusakko('allround', color);
  // 頭の上の顔アイコン(オンライン対戦のとき)
  const face = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
  face.scale.set(0.62, 0.62, 1); face.position.y = 1.3; face.visible = false;
  g.add(face);
  // 気絶したときに頭の上で回る星
  const stars = new THREE.Group();
  for (let k = 0; k < 4; k++) {
    const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), new THREE.MeshBasicMaterial({ color: '#ffeb6b' }));
    st.position.set(Math.cos(k * Math.PI / 2) * 0.28, 0, Math.sin(k * Math.PI / 2) * 0.28);
    stars.add(st);
  }
  stars.position.y = 0.95; stars.visible = false;
  g.add(stars);
  Object.assign(g.userData, { face, facing: 0, stars, mood: newMood() });
  return g;
}
const playerMeshes = PLAYER_COLORS.map((c) => { const m = makePlayer(c); m.visible = false; scene.add(m); return m; });
const texLoader = new THREE.TextureLoader();
const faceTex = new Map();
function faceTexture(id) {
  if (!faceTex.has(id)) { const t = texLoader.load(memberImg(id)); t.colorSpace = THREE.SRGBColorSpace; faceTex.set(id, t); }
  return faceTex.get(id);
}
// ラウンドの席に合わせて、足元の輪の色と頭の上の顔を変える
function dressPlayers() {
  playerMeshes.forEach((mesh, i) => {
    const r = roster.find((x) => x.slot === i);
    mesh.userData.char.setColor(slotColor(i));
    mesh.userData.mood = newMood();
    const f = mesh.userData.face;
    if (r) { f.material.map = faceTexture(r.id); f.material.needsUpdate = true; f.visible = true; }
    else f.visible = false;
  });
}

// ---------- ダイスの表示 ----------
const dieGeo = new RoundedBoxGeometry(0.94, 0.94, 0.94, 3, 0.09);
const jumboGeo = new RoundedBoxGeometry(1.92, 1.92, 1.92, 4, 0.16);
const outlineGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.99, 0.99, 0.99));
const jumboOutlineGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.98, 1.98, 1.98));
const CHAIN_COLORS = ['#6bf3ff', '#6bf3ff', '#ffeb6b', '#ff9a4f', '#ff5fbf'];
const dieViews = new Map();

function getView(d) {
  let v = dieViews.get(d.id);
  if (!v) {
    const mesh = new THREE.Mesh(d.jumbo ? jumboGeo : dieGeo, materialsFor(d, false, d.kind));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const outline = new THREE.LineSegments(d.jumbo ? jumboOutlineGeo : outlineGeo, new THREE.LineBasicMaterial({ color: '#6bf3ff', transparent: true }));
    outline.visible = false;
    mesh.add(outline);
    scene.add(mesh);
    v = { mesh, outline };
    dieViews.set(d.id, v);
  }
  return v;
}
function clearDice() { for (const v of dieViews.values()) { scene.remove(v.mesh); v.outline.material.dispose(); } dieViews.clear(); }

const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();

function updateDice(board, now) {
  const alive = new Set();
  for (const d of board.dice.values()) {
    alive.add(d.id);
    const v = getView(d);
    const m = v.mesh;
    m.scale.setScalar(1);
    m.castShadow = d.state !== 'ghost';

    if (d.jumbo) {
      m.material = materialsFor(d, false, d.kind);
      m.quaternion.identity();
      m.position.set(wx(d.x) + 0.5, d.state === 'falling' ? d.y + 1 : 2 * d.h - 1, wz(d.z) + 0.5);
      if (d.state === 'fading') m.scale.setScalar(Math.max(0.01, d.fade));
    } else if (d.anim && d.anim.type === 'roll') {
      const a = d.anim, f = a.from, dir = DIRS[a.dir];
      const t = easeInOut(Math.min(1, a.elapsed / a.dur));
      const baseY = board.baseHeight(d);
      tmpQ.setFromAxisAngle(tmpV.set(dir.dz, 0, -dir.dx).normalize(), (Math.PI / 2) * t);
      const off = new THREE.Vector3(-dir.dx * 0.5, 0.5, -dir.dz * 0.5).applyQuaternion(tmpQ);
      m.material = materialsFor(f, false, d.kind);
      m.quaternion.copy(tmpQ);
      m.position.set(wx(f.x) + dir.dx * 0.5 + off.x, f.base + off.y + (baseY - f.base) * t, wz(f.z) + dir.dz * 0.5 + off.z);
    } else if (d.anim && d.anim.type === 'slide') {
      const a = d.anim, f = a.from;
      const t = easeInOut(Math.min(1, a.elapsed / a.dur));
      m.material = materialsFor(d, false, d.kind);
      m.quaternion.identity();
      m.position.set(wx(f.x + (d.x - f.x) * t), f.base + 0.5 + (board.baseHeight(d) - f.base) * t, wz(f.z + (d.z - f.z) * t));
    } else if (d.anim && d.anim.type === 'hopRoll') {
      // ダイスごと跳んで1段上に積む: 跳びながら転がる
      const a = d.anim, f = a.from, dir = DIRS[a.dir];
      const t = Math.min(1, a.elapsed / a.dur);
      const e = easeInOut(t);
      tmpQ.setFromAxisAngle(tmpV.set(dir.dz, 0, -dir.dx).normalize(), (Math.PI / 2) * (a.rolls || 1) * e); // 1つ飛ばしは2回転(裏側の面に)
      m.material = materialsFor(f, false, d.kind);
      m.quaternion.copy(tmpQ);
      const amp = Math.max(0.7, (a.clear ?? 0) - (f.base + board.baseHeight(d)) / 2); // 間のダイスに触れない高さ
      m.position.set(wx(f.x + (d.x - f.x) * e), 0.5 + f.base + (board.baseHeight(d) - f.base) * e + Math.sin(t * Math.PI) * amp, wz(f.z + (d.z - f.z) * e));
    } else if (d.anim && d.anim.type === 'hop') {
      // ダイスといっしょにジャンプ
      const a = d.anim, f = a.from;
      const t = Math.min(1, a.elapsed / a.dur);
      const e = easeInOut(t);
      m.material = materialsFor(d, false, d.kind);
      m.quaternion.identity();
      m.position.set(wx(f.x + (d.x - f.x) * e), 0.5 + f.base + (board.baseHeight(d) - f.base) * e + Math.sin(t * Math.PI) * 0.7, wz(f.z + (d.z - f.z) * e));
    } else if (d.state === 'carried') {
      // 位置は updatePlayers で頭の上に合わせる
      m.material = materialsFor(d, false, d.kind);
      m.quaternion.identity();
    } else {
      // せり上がり前半は透明。消えかけは消した人の色に染め、半分以上沈んだ1段目(潰せる)は透明にする
      const vanishing = (d.state === 'sinking' || d.state === 'fading') && !d.jumbo;
      const clear = d.state === 'ghost' || (d.state === 'sinking' && !d.jumbo && d.h <= 0.5);
      if (vanishing) m.material = tintedMaterials(d, d.owner != null ? slotColor(d.owner) : '#6bf3ff', clear);
      else m.material = materialsFor(d, clear, clear ? null : d.kind);
      m.quaternion.identity();
      let y = d.state === 'falling' ? d.y + 0.5 : board.baseHeight(d) + d.h - 0.5;
      if (d.kind === 'ghost' && d.state === 'idle') y += 0.04 + Math.sin(now * 3 + d.id) * 0.04; // ゆうれいはふわふわ
      if (d.state === 'falling' && d.flight) {
        // 投げたダイスは、放物線を描いて飛んでいく
        const f = d.flight, k = Math.min(1, f.t / f.dur);
        const ty = d.y + 0.5;
        m.position.set(wx(f.fx + (d.x - f.fx) * k), f.fy + (ty - f.fy) * k + Math.sin(k * Math.PI) * 3.0, wz(f.fz + (d.z - f.fz) * k));
        m.rotation.set(k * Math.PI * 2, 0, k * Math.PI);
      } else m.position.set(wx(d.x), y, wz(d.z));
      if (d.state === 'fading') m.scale.setScalar(d.jumbo ? Math.max(0.01, d.fade) : Math.max(0.01, Math.min(1, d.fade / 0.2)));
    }

    if (d.state === 'sinking' || (d.state === 'fading' && d.chain)) {
      v.outline.visible = true;
      v.outline.material.color.set(d.owner != null ? slotColor(d.owner) : CHAIN_COLORS[Math.min(d.chain || 1, CHAIN_COLORS.length - 1)]);
      v.outline.material.opacity = 0.55 + 0.45 * Math.sin(now * 10 + d.id);
    } else v.outline.visible = false;
  }
  for (const [id, v] of dieViews) if (!alive.has(id)) { scene.remove(v.mesh); v.outline.material.dispose(); dieViews.delete(id); }
}

// ---------- 雷の予兆 ----------
const warnViews = new Map();
const ringGeo = new THREE.RingGeometry(0.28, 0.46, 32);
const boltMat = new THREE.MeshBasicMaterial({ color: '#fff7a0', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
const flashes = [];

function makeBolt(color = '#fff7a0') {
  const g = new THREE.Group();
  let px = 0, pz = 0, py = 9;
  const pts = [[px, py, pz]];
  while (py > 0.05) {
    py = Math.max(0, py - (0.6 + Math.random() * 0.8));
    px = (Math.random() - 0.5) * 0.5 * (py / 9);
    pz = (Math.random() - 0.5) * 0.5 * (py / 9);
    pts.push([px, py, pz]);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = new THREE.Vector3(...pts[i]), b = new THREE.Vector3(...pts[i + 1]);
    const len = a.distanceTo(b);
    for (const [w, op] of [[0.05, 1], [0.16, 0.35]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, w), boltMat.clone());
      m.material.opacity = op;
      m.material.color.set(color);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      g.add(m);
    }
  }
  return g;
}
function disposeGroup(g) { g.traverse((o) => { if (o.geometry && o.geometry !== ringGeo) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }

function updateWarnings(board, now, dt) {
  const alive = new Set();
  for (const w of board.warnings) {
    const drop = w.kind === 'drop';
    const key = `${w.x},${w.z},${drop ? 'd' : 'r'}`;
    alive.add(key);
    let v = warnViews.get(key);
    if (!v) {
      const group = new THREE.Group();
      // せり上がりは黄色、2段目に降ってくるのはオレンジ
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: drop ? '#ff8a3d' : '#ffeb6b', transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      group.add(ring);
      scene.add(group);
      v = { group, ring, bolt: null, boltAge: 0 };
      warnViews.set(key, v);
    }
    v.group.position.set(wx(w.x), (drop ? board.topHeight(w.x, w.z) : 0) + 0.02, wz(w.z));
    const k = 1 - w.t / (drop ? TIMING.dropWarn : TIMING.warn);
    v.ring.material.opacity = 0.35 + 0.55 * Math.abs(Math.sin(now * (6 + k * 18)));
    v.ring.scale.setScalar(1.25 - 0.35 * k);
    const flicker = k > 0.75 || Math.sin(now * 23 + w.x * 3) > 0.82;
    if (flicker) {
      if (!v.bolt || now - v.boltAge > 0.07) {
        if (v.bolt) { v.group.remove(v.bolt); disposeGroup(v.bolt); }
        v.bolt = makeBolt(drop ? '#ffb36b' : '#fff7a0');
        v.bolt.scale.setScalar(k > 0.75 ? 1 : 0.6);
        v.boltAge = now;
        v.group.add(v.bolt);
      }
    } else if (v.bolt) { v.group.remove(v.bolt); disposeGroup(v.bolt); v.bolt = null; }
  }
  for (const [key, v] of warnViews) {
    if (alive.has(key)) continue;
    scene.remove(v.group); disposeGroup(v.group); v.ring.material.dispose();
    warnViews.delete(key);
  }
  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i];
    f.t -= dt;
    f.light.intensity = Math.max(0, f.t) * 40;
    if (f.t <= 0) { scene.remove(f.light); flashes.splice(i, 1); }
  }
}
function clearWarnings() { for (const v of warnViews.values()) { scene.remove(v.group); disposeGroup(v.group); } warnViews.clear(); }

function strikeFlash(x, z) {
  const light = new THREE.PointLight('#fff3a0', 30, 4);
  light.position.set(wx(x), 1.2, wz(z));
  scene.add(light);
  flashes.push({ light, t: 0.6 });
}

// ---------- プレイヤーの表示 ----------
function updatePlayers(board, nowSec) {
  const winner = board.players.length > 1 && board.players.filter((p) => p.alive).length === 1;
  playerMeshes.forEach((mesh, i) => {
    const p = board.players[i];
    const mood = mesh.userData.mood, char = mesh.userData.char;
    if (p?.alive) { mood.wasAlive = true; mood.outAt = null; }
    else if (p && mood.wasAlive && mood.outAt == null) mood.outAt = nowSec;
    const outT = p && !p.alive && mood.outAt != null ? (nowSec - mood.outAt) / OUT_SHOW : null;
    mesh.visible = !!p && (p.alive || (outT != null && outT < 1));
    if (!mesh.visible) return;
    // 脱落したら、泣き顔をしばらく見せてから小さくなって消える
    mesh.scale.setScalar(outT == null ? 1 : Math.min(1, Math.max(0.01, (1 - outT) / 0.35)));
    char.setType(p.type);
    char.setFace(faceFor(p, mood, nowSec, winner));
    char.setHandsUp(p.carry != null);
    const top = board.topHeight(p.x, p.z);
    let x = wx(p.x), z = wz(p.z), y = top;
    if (p.action) {
      const a = p.action;
      const t = Math.min(1, a.elapsed / a.dur);
      const riding = a.ridingId != null ? dieViews.get(a.ridingId) : null;
      if (riding) {
        x = riding.mesh.position.x; z = riding.mesh.position.z;
        y = riding.mesh.position.y + 0.5 + Math.sin(t * Math.PI) * (a.jump ? 0.3 : 0.22);
      } else {
        const e = easeInOut(t);
        x = wx(a.fromX + (p.x - a.fromX) * e);
        z = wz(a.fromZ + (p.z - a.fromZ) * e);
        // 飛び越えるときは、間のダイスに触れない高さ(a.clear)まで上がる
        const amp = a.jump ? Math.max(0.9, (a.clear ?? 0) - (a.fromY + top) / 2) : 0.18;
        y = a.fromY + (top - a.fromY) * e + Math.sin(t * Math.PI) * amp;
      }
      const dx = p.x - a.fromX, dz = p.z - a.fromZ;
      if (dx || dz) mesh.userData.facing = Math.atan2(dx, dz);
    }
    mesh.position.set(x, y, z);
    // 向き(止まっているときも、最後に押した方向を向く)
    if (!p.action && p.dir && DIRS[p.dir]) mesh.userData.facing = Math.atan2(DIRS[p.dir].dx, DIRS[p.dir].dz);
    // 持ち上げているダイスは頭の上
    if (p.carry != null) { const v = dieViews.get(p.carry); if (v) { v.mesh.scale.setScalar(0.62); v.mesh.position.set(x, y + CHAR_HEIGHT + 0.31, z); } }
    const stars = mesh.userData.stars;
    stars.visible = p.stun > 0;
    if (stars.visible) stars.rotation.y += 0.12;
    mesh.userData.face.position.y = p.carry != null ? 1.8 : 1.3;
    mesh.userData.face.visible = roster.length > 0 && countdown > 0; // 頭の上の顔は、最初の3カウントのあいだだけ
    let diff = mesh.userData.facing - mesh.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    mesh.rotation.y += diff * 0.35;
  });
}

// ---------- カメラ ----------
let camIndex = 0;
let camAngle = Math.PI / 4;
const camFocus = new THREE.Vector3();
function camTargetAngle() { return Math.PI / 4 + camIndex * (Math.PI / 2); }
function updateCamera(board, snap = false) {
  // 自分のフィールドを中心に、盤面全体が入るように映す
  let fx = 0, fz = 0, dist = 10.5;
  if (board && board.regions.length > 1) {
    const r = board.regions[me];
    if (r) { fx = (wx(r.x0) + (r.w - 1) / 2) * 0.35; fz = (wz(r.z0) + (r.d - 1) / 2) * 0.35; }
    dist = board.depth > 6 ? 14.5 : 12;
  }
  const target = camTargetAngle();
  const k = snap ? 1 : 0.15;
  camAngle += (target - camAngle) * (snap ? 1 : 0.18);
  camFocus.x += (fx - camFocus.x) * k;
  camFocus.z += (fz - camFocus.z) * k;
  camFocus.y += (dist - camFocus.y) * k; // y にカメラ距離を入れておく
  const dd = camFocus.y;
  camera.position.set(camFocus.x + Math.sin(camAngle) * dd, dd, camFocus.z + Math.cos(camAngle) * dd);
  camera.lookAt(camFocus.x, -0.2, camFocus.z);
}

// 画面上の方向 → フィールドの方向(上 = 画面の右上)
function screenToDir(key) {
  const phi = camTargetAngle();
  const fwd = [-Math.sin(phi), -Math.cos(phi)];
  const right = [Math.cos(phi), -Math.sin(phi)];
  const up = [fwd[0] + right[0], fwd[1] + right[1]];
  const rt = [right[0] - fwd[0], right[1] - fwd[1]];
  const v = { up, down: [-up[0], -up[1]], right: rt, left: [-rt[0], -rt[1]] }[key];
  if (Math.abs(v[0]) > Math.abs(v[1])) return v[0] > 0 ? 'E' : 'W';
  return v[1] > 0 ? 'S' : 'N';
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------- HUD ----------
const $ = (id) => document.getElementById(id);
const footCtx = $('footDie').getContext('2d');
let lastFoot = -1;
function updateHud(board) {
  updateCorners(board);
  if (roster.length) updateRoster(board);
  const p = board.players[me];
  for (const c of ['score', 'stats', 'foot']) document.querySelector(`.panel.${c}`).style.display = p ? '' : 'none';
  if (!p) return;
  $('score').textContent = p.score.toLocaleString();
  const t = Math.floor(board.time);
  $('time').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  let chain = 0;
  for (const d of board.dice.values()) if ((d.state === 'sinking' || d.state === 'fading') && (board.players.length === 1 || d.owner === me)) chain = Math.max(chain, d.chain || 0);
  $('chain').textContent = chain;
  $('mcs').textContent = p.bestChainScore;
  $('vanished').textContent = p.vanished;
  const fd = p.alive ? board.footDie(me) : null;
  const v = fd ? fd.t : 0;
  if (v !== lastFoot) {
    lastFoot = v;
    footCtx.clearRect(0, 0, 64, 64);
    if (v) footCtx.drawImage(faceCanvases[v], 4, 4, 56, 56);
    else { footCtx.strokeStyle = 'rgba(255,255,255,0.3)'; footCtx.setLineDash([4, 4]); footCtx.strokeRect(6, 6, 52, 52); }
  }
}

function displayName(id, cpu) { return memberById(id).name + (cpu ? '(CPU)' : ''); }
function typeOfSlot(slot) { return board?.players[slot]?.type ?? 'allround'; }
// ---------- 対戦中: 四隅にキャラと攻撃の予告 ----------
const CORNERS = [['tl', -Math.PI * 3 / 4], ['tr', -Math.PI / 4], ['br', Math.PI / 4], ['bl', Math.PI * 3 / 4]];
const cornerCanvases = new Map();
let cornerKey = '';
function perms(a) { if (a.length <= 1) return [a]; return a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])); }
function assignCorners(board) {
  // 各フィールドの中心を画面に映して、いちばん近い隅に割り当てる
  const w = window.innerWidth, h = window.innerHeight;
  const ang = board.regions.map((r) => {
    const v = new THREE.Vector3(wx(r.x0) + (r.w - 1) / 2, 0, wz(r.z0) + (r.d - 1) / 2).project(camera);
    return Math.atan2(-v.y * h, v.x * w);
  });
  let best = null, bestCost = Infinity;
  for (const pm of perms([0, 1, 2, 3]).map((q) => q.slice(0, ang.length))) {
    let c = 0;
    pm.forEach((ci, i) => { let d = Math.abs(ang[i] - CORNERS[ci][1]); if (d > Math.PI) d = 2 * Math.PI - d; c += d; });
    if (c < bestCost) { bestCost = c; best = pm; }
  }
  return best;
}
// おじゃまダイスの一覧に使う、面の小さな絵
const iconCache = {};
function faceIcon(v, kind) {
  const k = `${v}:${kind || ''}`;
  if (!iconCache[k]) iconCache[k] = (kind ? drawKindFace(v, kind, 48) : drawFace(v, 48)).toDataURL();
  return iconCache[k];
}
// 降ってくる予定のおじゃまダイスを、降る順に並べる(max 個まで)
function forecastHtml(inc, max = 14) {
  if (!inc) return '<span class="none">予告なし</span>';
  let html = '';
  if (inc.jumbo) html += `<i class="jumbo">${inc.jumbo}</i>`;
  const list = inc.list || [];
  // 攻撃1回ぶん(1〜3個)を縦1列にまとめる。左の列から順に降る
  const cols = [];
  for (const [v, k, head] of list.slice(0, max)) {
    if (head || !cols.length) cols.push('');
    cols[cols.length - 1] += `<img class="od" src="${faceIcon(v, k || null)}" alt="${v}">`;
  }
  html += cols.map((c) => `<span class="ocol">${c}</span>`).join('');
  if (list.length > max) html += `<span class="none">+${list.length - max}</span>`;
  return html || '<span class="none">予告なし</span>';
}
// 自分に降ってくるおじゃまダイスの一覧(画面の上の真ん中に大きく。左の列から順に降る)
let myOjamaKey = '';
function updateMyOjama(board, vs) {
  let el = $('myOjama');
  if (!el) { el = document.createElement('div'); el.id = 'myOjama'; $('hud').appendChild(el); }
  const inc = vs && me >= 0 && board.players[me]?.alive ? board.incoming(me) : null;
  const key = JSON.stringify(inc);
  if (key === myOjamaKey) return;
  myOjamaKey = key;
  const has = !!inc && (inc.list?.length || inc.jumbo);
  el.classList.toggle('hidden', !has);
  if (has) el.innerHTML = forecastHtml(inc, 30);
}
function updateCorners(board) {
  const box = $('corners');
  const vs = roster.length > 0;
  $('hud').classList.toggle('vs', vs);
  updateMyOjama(board, vs);
  if (!vs) { if (box.innerHTML) box.innerHTML = ''; cornerKey = ''; return; }
  const asg = assignCorners(board);
  const rows = roster.map((r) => {
    const p = board.players[r.slot];
    return { r, alive: !!p?.alive, inc: board.incoming(r.slot), type: p?.type, corner: CORNERS[asg[r.slot]][0] };
  });
  const key = JSON.stringify(rows.map((x) => [x.r.id, x.r.wins, x.alive, x.inc, x.type, x.corner]));
  if (key !== cornerKey) {
    cornerKey = key;
    box.innerHTML = rows.map(({ r, alive, inc, type, corner }) => {
      const m = memberById(r.id);
      return `<div class="corner ${corner} ${r.slot === me ? 'me' : ''} ${alive ? '' : 'out'}" style="--c:${m.color}">
        <img class="face" src="${memberImg(r.id, alive ? '' : 'low')}" alt="">
        <div class="info"><div class="nm">${esc(r.name)}<span class="stars">${'★'.repeat(r.wins || 0)}</span></div>
        <div class="sub">${TYPES[type] ? `<img class="ticon" src="${typeIcon(type)}" alt="">${TYPES[type].label}` : ''}${alive ? '' : ' ・ 脱落'}</div>
        <div class="fc">${forecastHtml(inc)}</div></div>
        ${r.slot === me ? '<canvas class="myfoot" width="64" height="64" title="足元"></canvas>' : ''}</div>`;
    }).join('');
    lastFoot = -1;
  }
  // 自分のパネルに足元のダイス
  const cv = box.querySelector('canvas.myfoot');
  if (cv && board.players[me]?.alive) {
    const fd = board.footDie(me);
    const v = fd ? fd.t : 0;
    if (v !== cv._v) {
      cv._v = v;
      const g = cv.getContext('2d');
      g.clearRect(0, 0, 64, 64);
      if (v) g.drawImage(faceCanvases[v], 4, 4, 56, 56);
    }
  }
}

function nameOf(slot) { return roster.find((r) => r.slot === slot)?.name ?? `P${slot + 1}`; }

let rosterKey = '';
function updateRoster(board) {
  const rows = roster.map((r) => {
    const p = board.players[r.slot];
    return { ...r, alive: p ? p.alive : false, score: p ? p.score : 0 };
  });
  let target = -1;
  if (board.players[me]?.alive) {
    const n = board.players.length;
    for (let k = 1; k < n; k++) { const j = (me + k) % n; if (board.players[j].alive) { target = j; break; } }
  }
  const key = JSON.stringify([rows, target]);
  if (key === rosterKey) return;
  rosterKey = key;
  $('roster').innerHTML = rows.sort((a, b) => a.slot - b.slot).map((r) =>
    `<div class="row ${r.alive ? '' : 'out'} ${r.slot === me ? 'me' : ''}"><img class="face" src="${memberImg(r.id, r.alive ? '' : 'low')}" alt=""><span class="dot" style="background:${memberById(r.id).color}"></span><span class="nm">${esc(r.name)}<small class="tp">${TYPES[typeOfSlot(r.slot)]?.label ?? ''}</small></span><span class="stars">${'★'.repeat(r.wins)}</span><span>${r.score}</span></div>`,
  ).join('') + (target >= 0 ? `<div class="target">狙い → ${esc(nameOf(target))}</div>` : '');
}

function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function popup(text, cls = '') {
  const el = document.createElement('div');
  el.className = `popup ${cls}`;
  el.textContent = text;
  $('popups').appendChild(el);
  setTimeout(() => el.remove(), 1300);
}

function handleEvents(list) {
  for (const e of list) {
    const mine = e.player === me;
    if (e.type === 'score' || e.type === 'happy') setMood(e.player, 'happy', 1.2);
    else if (e.type === 'throw') setMood(e.player, 'effort', 0.35);
    switch (e.type) {
      case 'score': if (mine) popup(e.chain >= 2 ? `${e.chain} CHAIN!  +${e.pts}` : `+${e.pts}`, e.chain >= 2 ? '' : 'small'); break;
      case 'chain': if (mine && e.snatch) popup('スナッチ!', 'happy'); break;
      case 'happy': if (mine) popup(`HAPPY ONE!  ×${e.count}`, 'happy'); break;
      case 'reserve': if (mine) popup('予約チェイン!', 'small'); break;
      case 'cancel': if (e.region === me) popup('出現中止!', 'small'); break;
      case 'bounce': if (mine) popup('跳ね返した!', 'happy'); break;
      case 'strike': strikeFlash(e.x, e.z); break;
      case 'stun': if (e.player === me) popup('気絶!', 'danger'); break;
      case 'stack': if (mine) popup('2段積み!', 'small'); break;
      case 'attack':
        if (e.to === me) popup(`攻撃が来る! ×${e.n}${e.special ? `(${DICE_LABELS[e.kind]}×${e.special})` : ''}`, 'danger');
        else if (e.from === me) popup(`攻撃 ×${e.n} → ${nameOf(e.to)}`, 'small');
        break;
      case 'jumbo':
        if (e.to === me) popup('ジャンボダイスが来る!', 'danger');
        else if (e.from === me) popup(`ジャンボ → ${nameOf(e.to)}`, 'happy');
        break;
      case 'out':
        if (roster.length) popup(e.player === me ? '脱落…' : `${nameOf(e.player)} 脱落`, e.player === me ? 'danger' : 'small');
        if (e.player === me && mode === 'online') $('spectate').classList.remove('hidden');
        break;
      case 'gameover': if (mode === 'practice' && !practiceCfg) showPracticeOver(); break;
    }
  }
}

function showPracticeOver() {
  const p = board.players[0];
  const t = Math.floor(board.time);
  $('practiceResult').innerHTML =
    `スコア <b>${p.score.toLocaleString()}</b><br>` +
    `タイム ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} ・ 最大チェイン ${p.maxChain} ・ MCS ${p.bestChainScore}<br>` +
    `消したダイス ${p.vanished}`;
  show('gameover');
}

// ---------- 画面の切り替え ----------
const OVERLAYS = ['title', 'practice', 'online', 'lobby', 'result', 'gameover', 'pause', 'settings'];
function show(id) {
  for (const o of OVERLAYS) if (o !== 'settings') $(o).classList.toggle('hidden', o !== id);
  setFocus(null);
}
function hideAll() { show(null); }

// ---------- 状態 ----------
const input = new Input();
const net = new Net();
let mode = 'none'; // 'practice' | 'online' | 'none'
let board = null;
let me = 0;
let roster = []; // [{id, name, slot, wins}]
let myId = null;
let paused = false;
let settingsOpen = false;
let lastSentDir = null;
let lastTurnDir = null;
let countdown = 0;

function setBoard(b) {
  const first = !board;
  board = b;
  buildFloor(b);
  if (first) {
    // 自分のフィールドが手前に来る向きから始める
    if (b.regions.length > 1 && b.regions[me]) {
      const r = b.regions[me];
      const rx = wx(r.x0) + (r.w - 1) / 2, rz = wz(r.z0) + (r.d - 1) / 2;
      camIndex = Math.round((Math.atan2(rx, rz) - Math.PI / 4) / (Math.PI / 2));
    } else camIndex = 0;
    updateCamera(b, true);
  }
  $('hud').classList.remove('hidden');
}

let practiceCfg = null; // null = ひとり(スコアアタック)。{ self, count, level } = CPU対戦
let cpus = [];
const PRACTICE_KEY = 'dice-roll-battle.practice';
let pSel = { self: 'yoshiki', count: 3, level: 'normal', type: 'allround' };
try { Object.assign(pSel, JSON.parse(localStorage.getItem(PRACTICE_KEY) || '{}')); } catch { /* */ }

function renderPracticeSetup() {
  const opt = (key, val, html) => `<button data-k="${key}" data-v="${val}" class="${String(pSel[key]) === String(val) ? 'sel' : ''}">${html}</button>`;
  $('pSelf').innerHTML = MEMBERS.map((m) => opt('self', m.id, `<img src="${memberImg(m.id)}" alt="">${esc(m.name)}`)).join('');
  $('pType').innerHTML = TYPE_KEYS.map((k) => opt('type', k, `<img class="ticon" src="${typeIcon(k)}" alt="">${TYPES[k].label}`)).join('');
  const t = TYPES[pSel.type] ?? TYPES.allround;
  $('pTypeInfo').textContent = `攻撃ダイス: ${t.dice ? DICE_LABELS[t.dice] : '普通'} ・ 足の速さ: ${'★'.repeat(t.speed)} ・ 得意目: ${t.strong === 'all' ? '全部' : t.strong.join('・')}`;
  $('pCount').innerHTML = [1, 2, 3].map((n) => opt('count', n, `${n}人`)).join('');
  $('pLevel').innerHTML = Object.entries(CPU_LEVELS).map(([k, v]) => opt('level', k, v.label)).join('');
  document.querySelectorAll('#practice .opts button').forEach((b) => b.addEventListener('click', () => {
    pSel[b.dataset.k] = b.dataset.k === 'count' ? Number(b.dataset.v) : b.dataset.v;
    try { localStorage.setItem(PRACTICE_KEY, JSON.stringify(pSel)); } catch { /* */ }
    const keep = `#practice [data-k="${b.dataset.k}"][data-v="${b.dataset.v}"]`;
    renderPracticeSetup();
    setFocus(document.querySelector(keep));
  }));
}

function startPractice(cfg = practiceCfg) {
  leaveOnline();
  clearDice(); clearWarnings();
  practiceCfg = cfg;
  mode = 'practice';
  board = null;
  floorKey = '';
  if (!cfg) {
    me = 0;
    roster = [];
    cpus = [];
    setBoard(new Field({ seed: (Math.random() * 2 ** 32) >>> 0, type: pSel.type }));
    $('roster').classList.add('hidden');
  } else {
    // 自分 + CPU。CPUは自分以外のメンバーから選び、席はランダム
    const others = MEMBERS.filter((m) => m.id !== cfg.self).sort(() => Math.random() - 0.5).slice(0, cfg.count);
    const ids = [cfg.self, ...others.map((m) => m.id)].sort(() => Math.random() - 0.5);
    roster = ids.map((id, slot) => ({ id, slot, wins: 0, cpu: id !== cfg.self, name: displayName(id, id !== cfg.self) }));
    me = ids.indexOf(cfg.self);
    cpus = ids.map((id) => (id === cfg.self ? null : new Cpu(cfg.level)));
    const n = ids.length;
    // CPUのタイプはランダム
    const types = ids.map((id) => (id === cfg.self ? cfg.type || 'allround' : TYPE_KEYS[Math.floor(Math.random() * TYPE_KEYS.length)]));
    setBoard(new Board({ seed: (Math.random() * 2 ** 32) >>> 0, ...vsSize(n), regions: vsRegions(n), initialDice: 8, types }));
    rosterKey = '';
    $('roster').classList.remove('hidden');
  }
  dressPlayers();
  countdown = cfg ? 3 : 0;
  $('spectate').classList.add('hidden');
  paused = false;
  lastFoot = -1;
  $('popups').innerHTML = '';
  hideAll();
  document.activeElement?.blur?.();
}

function showPracticeVsResult() {
  const alive = board.players.filter((p) => p.alive);
  const won = board.players[me].alive && alive.length === 1;
  const rank = won ? 1 : alive.length + 1;
  $('resultTitle').textContent = won ? '勝ち!' : `負け… ${rank}位`;
  $('resultList').innerHTML = roster.map((r) => {
    const p = board.players[r.slot];
    const m = memberById(r.id);
    const mood = p.alive ? 'high' : 'low';
    return `<div class="mcard ${p.alive && alive.length === 1 ? 'win' : ''}" style="--c:${m.color}"><img src="${memberImg(r.id, mood)}" alt=""><b>${esc(r.name)}</b><small>${p.score}点</small></div>`;
  }).join('');
  $('resultNote').textContent = '';
  $('resultBtns').style.display = '';
  $('resultOk').textContent = 'もう一度';
  $('resultTitleBtn').style.display = '';
  show('result');
}

function toTitle() {
  leaveOnline();
  mode = 'none';
  paused = false;
  $('hud').classList.add('hidden');
  $('spectate').classList.add('hidden');
  $('bigText').classList.add('hidden');
  show('title');
}

function setPaused(v) {
  paused = v;
  if (v) show('pause'); else hideAll();
}

// ---------- オンライン(いつもの4人) ----------
const MY_KEY = 'dice-roll-battle.member';
let lobby = null; // サーバーから届いたロビーの状態
let savedId = null;
try { savedId = localStorage.getItem(MY_KEY); } catch { /* */ }

async function openOnline() {
  show('online');
  $('onlineMsg').textContent = '';
  renderPick();
  if (net.connected) return;
  $('onlineMsg').textContent = 'サーバーに接続中…(しばらく使われていないと、起動に1分ほどかかります)';
  try {
    await net.connect();
    $('onlineMsg').textContent = '';
  } catch {
    $('onlineMsg').textContent = 'サーバーにつながりませんでした。少し待ってからもう一度開いてください';
  }
}

// 開いたとき、前回のメンバーで対戦中なら自動で戻る(再読み込み対策)
if (savedId) net.connect().catch(() => { /* つながらなければ何もしない */ });

function inMatchPhase(ph) { return ph === 'countdown' || ph === 'playing' || ph === 'roundEnd'; }

function renderPick() {
  const ms = lobby?.members ?? MEMBERS.map((m) => ({ id: m.id }));
  const match = lobby && inMatchPhase(lobby.phase);
  $('onlineSub').textContent = match ? '対戦中です。参加している人は自分を選ぶと戻れます。ほかの人は観戦できます' : '自分を選んで入室';
  $('memberPick').innerHTML = ms.map((x) => {
    const m = memberById(x.id);
    const taken = x.online && x.id !== myId;
    const blocked = !lobby || taken || (match && (!x.playing || x.cpu));
    const st = !lobby ? '…' : taken ? '入室中' : match ? (x.cpu ? 'CPUが操作中' : x.playing ? '対戦中(戻る)' : '観戦のみ') : x.cpu ? 'CPUと交代する' : 'ここを選ぶ';
    return `<button class="mcard" data-id="${x.id}" ${blocked ? 'disabled' : ''} style="--c:${m.color}"><img src="${memberImg(x.id)}" alt=""><b>${esc(m.name)}</b><small>${st}</small></button>`;
  }).join('');
  $('memberPick').querySelectorAll('button.mcard').forEach((b) => b.addEventListener('click', () => net.send({ t: 'pick', id: b.dataset.id })));
}

function renderLobby() {
  if (!lobby) return;
  $('lobbyList').innerHTML = lobby.members.map((x) => {
    const m = memberById(x.id);
    const st = x.online ? (x.id === myId ? 'あなた' : '入室中') : x.cpu ? `CPU(${CPU_LEVELS[x.cpu].label})` : '未入室';
    const cpuBtns = x.online ? '' : `<div class="cpubtns">${Object.entries(CPU_LEVELS).map(([k, v]) =>
      `<button data-cpu="${x.id}" data-level="${x.cpu === k ? '' : k}" class="${x.cpu === k ? 'sel' : ''}">${v.label}</button>`).join('')}</div>`;
    const typeRow = x.id === myId
      ? `<div class="cpubtns typebtns">${TYPE_KEYS.map((k) => `<button data-type="${k}" class="${x.type === k ? 'sel' : ''}"><img class="ticon" src="${typeIcon(k)}" alt="">${TYPES[k].label}</button>`).join('')}</div>`
      : `<small class="tp">${x.cpu ? 'タイプ: ランダム' : x.joined && TYPES[x.type] ? `<img class="ticon" src="${typeIcon(x.type)}" alt="">${TYPES[x.type].label}` : ''}</small>`;
    return `<div class="lcard"><div class="mcard ${x.joined ? 'on' : 'off'} ${x.cpu ? 'cpu' : ''}" style="--c:${m.color}"><img src="${memberImg(x.id)}" alt=""><b>${esc(m.name)}</b><small>${st}</small></div>${typeRow}${cpuBtns}</div>`;
  }).join('');
  $('lobbyList').querySelectorAll('[data-cpu]').forEach((b) => b.addEventListener('click', () => {
    const key = `[data-cpu="${b.dataset.cpu}"][data-level="${b.dataset.level}"]`;
    net.send({ t: 'cpu', id: b.dataset.cpu, level: b.dataset.level || null });
    pendingFocus = b.dataset.cpu;
  }));
  $('lobbyList').querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => {
    net.send({ t: 'type', type: b.dataset.type });
    pendingFocus = `type:${b.dataset.type}`;
  }));
  if (pendingFocus && pendingFocus.startsWith('type:')) {
    const b = $('lobbyList').querySelector(`[data-type="${pendingFocus.slice(5)}"]`);
    if (b && !$('lobby').classList.contains('hidden')) setFocus(b);
    pendingFocus = null;
  }
  if (pendingFocus) {
    const b = $('lobbyList').querySelector(`[data-cpu="${pendingFocus}"].sel`) || $('lobbyList').querySelector(`[data-cpu="${pendingFocus}"]`);
    if (b && !$('lobby').classList.contains('hidden')) setFocus(b);
    pendingFocus = null;
  }
  const n = lobby.members.filter((x) => x.joined).length;
  $('startMatchBtn').disabled = n < 2;
  $('startMatchBtn').textContent = `スタート(${n}人)`;
  $('lobbyMsg').textContent = n < 2 ? '2人以上そろったらスタートできます' : '';
}
let pendingFocus = null;

function leaveOnline() {
  if (net.connected) net.send({ t: 'leave' });
  net.close();
  myId = null; lobby = null; roster = [];
  lastSentDir = null;
}

net.onclose = () => {
  const wasOnline = mode === 'online' || ['online', 'lobby', 'result'].some((id) => !$(id).classList.contains('hidden'));
  lobby = null; myId = null;
  if (wasOnline) {
    toTitle();
    show('online');
    renderPick();
    $('onlineMsg').textContent = 'サーバーとの接続が切れました。戻るを押してから、もう一度開いてください';
  }
};

net.on('error', (m) => {
  if (!$('lobby').classList.contains('hidden')) $('lobbyMsg').textContent = m.msg;
  else $('onlineMsg').textContent = m.msg;
});
net.on('you', (m) => {
  myId = m.id;
  try { localStorage.setItem(MY_KEY, m.id); } catch { /* */ }
  savedId = m.id;
});
net.on('lobby', (m) => {
  lobby = m;
  renderPick();
  renderLobby();
  const match = inMatchPhase(m.phase);
  // 対戦中に再読み込みした人は、自動で同じ席に戻す
  if (!myId && match && savedId) {
    const x = m.members.find((q) => q.id === savedId);
    if (x && x.playing && !x.online) net.send({ t: 'pick', id: savedId });
  }
  if (myId && !match && mode !== 'online' && $('result').classList.contains('hidden')) {
    if (!$('online').classList.contains('hidden') || !$('lobby').classList.contains('hidden')) show('lobby');
  }
});
function cpuOf(id) { return lobby?.members.find((x) => x.id === id)?.cpu ?? null; }
net.on('round', (m) => {
  roster = m.players.map((p) => ({ ...p, name: displayName(p.id, cpuOf(p.id)) }));
  me = roster.find((p) => p.id === myId)?.slot ?? -1;
  mode = 'online';
  clearDice(); clearWarnings();
  board = null;
  floorKey = '';
  rosterKey = '';
  lastFoot = -1;
  dressPlayers();
  $('popups').innerHTML = '';
  $('roster').classList.remove('hidden');
  $('spectate').textContent = me < 0 ? '観戦中' : '脱落… 観戦中';
  $('spectate').classList.toggle('hidden', me >= 0);
  hideAll();
  document.activeElement?.blur?.();
});
net.on('snap', (m) => {
  if (mode !== 'online') return;
  setBoard(Board.fromSnapshot(m.s));
  countdown = m.countdown || 0;
});
net.on('go', () => { bigText('GO!', 700); });
net.on('events', (m) => { if (mode === 'online') handleEvents(m.list); });
net.on('roundEnd', (m) => showRoundResult(m, false));
net.on('matchEnd', (m) => showRoundResult(m, true));

function bigText(text, ms) {
  const el = $('bigText');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(bigText.t);
  if (ms) bigText.t = setTimeout(() => el.classList.add('hidden'), ms);
}

function showRoundResult(m, final) {
  roster = m.players.map((p) => ({ ...p, name: displayName(p.id, cpuOf(p.id)) }));
  const top = final ? m.champion : m.winner;
  const w = top ? memberById(top) : null;
  $('resultTitle').textContent = w ? (final ? `🏆 ${w.name} の優勝!` : `${w.name} の勝ち!`) : '引き分け';
  $('resultList').innerHTML = [...m.players].sort((a, b) => b.wins - a.wins || b.score - a.score).map((p) => {
    const mm = memberById(p.id);
    const mood = p.id === top ? 'high' : 'low';
    return `<div class="mcard ${p.id === top ? 'win' : ''}" style="--c:${mm.color}"><img src="${memberImg(p.id, mood)}" alt=""><b>${esc(displayName(p.id, cpuOf(p.id)))}</b><span class="stars">${'★'.repeat(p.wins)}${'☆'.repeat(Math.max(0, 2 - p.wins))}</span></div>`;
  }).join('');
  $('resultNote').textContent = final ? '' : `第${m.round + 1}ラウンドがまもなく始まります(席はランダム)`;
  $('resultBtns').style.display = final ? '' : 'none';
  $('resultOk').textContent = 'ロビーへ';
  $('resultTitleBtn').style.display = 'none';
  $('spectate').classList.add('hidden');
  lastSentDir = null;
  show('result');
}

// ---------- メニューのフォーカス移動(コントローラー・キーボード) ----------
function activeOverlay() {
  if (!$('settings').classList.contains('hidden')) return $('settings');
  for (const id of OVERLAYS) {
    const el = $(id);
    if (!el.classList.contains('hidden')) return el;
  }
  return null;
}
let focused = null;
function setFocus(btn) {
  if (focused) focused.classList.remove('pad-focus');
  focused = btn;
  if (btn) { btn.classList.add('pad-focus'); btn.focus({ preventScroll: true }); btn.scrollIntoView({ block: 'nearest' }); }
}
function buttonsIn(ov) { return [...ov.querySelectorAll('button')].filter((b) => b.offsetParent !== null); }
function ensureFocus(ov) {
  if (focused && ov.contains(focused) && document.contains(focused) && focused.offsetParent !== null) return;
  setFocus(buttonsIn(ov)[0] ?? null);
}
function moveFocus(ov, dir) {
  ensureFocus(ov);
  if (!focused) return;
  const r0 = focused.getBoundingClientRect();
  const c0 = { x: r0.left + r0.width / 2, y: r0.top + r0.height / 2 };
  const v = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
  let best = null, bestScore = Infinity;
  for (const b of buttonsIn(ov)) {
    if (b === focused) continue;
    const r = b.getBoundingClientRect();
    const dx = r.left + r.width / 2 - c0.x, dy = r.top + r.height / 2 - c0.y;
    const along = dx * v[0] + dy * v[1];
    if (along <= 4) continue;
    const score = along + Math.abs(dx * v[1] - dy * v[0]) * 2.5;
    if (score < bestScore) { bestScore = score; best = b; }
  }
  if (best) setFocus(best);
}

function handleActions() {
  for (const a of input.takeEdges()) {
    const ov = activeOverlay();
    if (ov) {
      ensureFocus(ov);
      if (DIR_ACTIONS.includes(a)) moveFocus(ov, a);
      else if (a === 'confirm') focused?.click();
      else if (a === 'back') backFrom(ov.id);
      else if (a === 'pause' && paused && !settingsOpen) setPaused(false);
      continue;
    }
    if (DIR_ACTIONS.includes(a)) continue;
    if (a === 'jump' || a === 'lift') { doAction(a); continue; }
    if (a === 'restart' && mode === 'practice') startPractice();
    else if (a === 'pause' && mode === 'practice' && !board.gameOver) setPaused(!paused);
    else if (a === 'camL') camIndex--;
    else if (a === 'camR') camIndex++;
  }
}

// 持ち上げる前から押しっぱなしの方向では、持ったダイスを置かない(壁に向かって押したまま持って投げられるように)
let carryId = null, carrySince = 0;
function carryDirStale(held, nowSec) {
  const p = board?.players[me];
  if (!p || p.carry == null) { carryId = null; return false; }
  if (p.carry !== carryId) { carryId = p.carry; carrySince = nowSec; }
  const since = input.dirSince[held];
  return since != null && since < carrySince;
}

function doAction(a) {
  if (!board || me < 0 || !board.players[me]?.alive) return;
  const held = input.heldDir();
  const d = held ? screenToDir(held) : null;
  // 方向とジャンプがほぼ同時(TIMING.simul 秒以内)なら「同時入力」。前から押していた方向なら「ジャンプ→横入力」として扱う
  const seq = !!held && input.now - input.dirSince[held] > TIMING.simul;
  if (mode === 'practice' && !paused) {
    if (a === 'jump') board.jump(me, d, seq); else board.lift(me);
  } else if (mode === 'online') {
    net.send({ t: 'act', a, d, seq });
  }
}

function backFrom(id) {
  if (id === 'settings') closeSettings();
  else if (id === 'pause') setPaused(false);
  else if (id === 'online') { leaveOnline(); show('title'); }
  else if (id === 'practice') show('title');
  else if (id === 'result' && mode === 'practice') toTitle();
  else if (id === 'lobby') { net.send({ t: 'leave' }); myId = null; show('online'); }
  else if (id === 'result' && $('resultBtns').style.display !== 'none') $('resultOk').click();
  else if (id === 'gameover') toTitle();
}

function updateHelp() {
  const k = (a) => input.bindings.key[a].filter(Boolean).map((c) => bindingLabel('key', c)).join('/') || '—';
  $('help').textContent = `移動 ${k('up')} ${k('left')} ${k('down')} ${k('right')} ・ ジャンプ ${k('jump')} ・ 持ち上げ/投げ ${k('lift')} ・ 向き変え ${k('turn')}+方向 ・ 視点 ${k('camL')} ${k('camR')} ・ ポーズ ${k('pause')}`;
}

// ボタン設定画面
function renderBindTable() {
  const t = $('bindTable');
  t.innerHTML = '<tr><th>操作</th><th colspan="2">キーボード</th><th colspan="2">コントローラー</th></tr>';
  for (const [a, label] of ACTIONS) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${label}</td>`;
    for (const dev of ['key', 'pad']) for (const slot of [0, 1]) {
      const td = document.createElement('td');
      const b = document.createElement('button');
      const code = input.bindings[dev][a][slot];
      b.className = 'slot' + (code ? '' : ' empty');
      b.dataset.slot = `${dev}.${a}.${slot}`;
      b.textContent = bindingLabel(dev, code);
      b.addEventListener('click', () => {
        if (input.capture) input.cancelCapture();
        b.className = 'slot capturing';
        b.textContent = dev === 'key' ? 'キーを押す…' : 'ボタンを押す…';
        input.startCapture(dev, a, slot, () => { refocusAfter(() => renderBindTable(), b.dataset.slot); updateHelp(); });
      });
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); input.clearSlot(dev, a, slot); renderBindTable(); updateHelp(); });
      td.appendChild(b);
      tr.appendChild(td);
    }
    t.appendChild(tr);
  }
}
function refocusAfter(fn, slotKey) {
  fn();
  const b = slotKey && $('bindTable').querySelector(`[data-slot="${slotKey}"]`);
  if (b) setFocus(b);
}
let focusBeforeSettings = null;
function openSettings() {
  focusBeforeSettings = focused;
  settingsOpen = true;
  renderBindTable();
  $('settings').classList.remove('hidden');
  setFocus(null);
  ensureFocus($('settings'));
}
function closeSettings() {
  if (input.capture) input.cancelCapture();
  settingsOpen = false;
  $('settings').classList.add('hidden');
  setFocus(focusBeforeSettings && document.contains(focusBeforeSettings) ? focusBeforeSettings : null);
}
document.querySelectorAll('[data-open-settings]').forEach((b) => b.addEventListener('click', openSettings));
$('closeSettings').addEventListener('click', closeSettings);
$('resetBinds').addEventListener('click', () => { input.resetDefaults(); renderBindTable(); updateHelp(); setFocus($('resetBinds')); });
$('practiceBtn').addEventListener('click', () => { renderPracticeSetup(); show('practice'); });
$('soloBtn').addEventListener('click', () => startPractice(null));
$('vsCpuBtn').addEventListener('click', () => startPractice({ ...pSel }));
$('practiceBack').addEventListener('click', () => show('title'));
$('resultTitleBtn').addEventListener('click', toTitle);
$('onlineBtn').addEventListener('click', openOnline);
$('onlineBack').addEventListener('click', () => { leaveOnline(); show('title'); });
$('startMatchBtn').addEventListener('click', () => net.send({ t: 'start' }));
$('leaveBtn').addEventListener('click', () => { net.send({ t: 'leave' }); myId = null; show('online'); renderPick(); });
$('resultOk').addEventListener('click', () => { if (mode === 'practice') { startPractice(); return; } mode = 'none'; $('hud').classList.add('hidden'); clearDice(); clearWarnings(); if (myId) { renderLobby(); show('lobby'); } else { show('online'); renderPick(); } });
$('retryBtn').addEventListener('click', () => startPractice());
$('toTitleBtn').addEventListener('click', toTitle);
$('resumeBtn').addEventListener('click', () => setPaused(false));
$('quitBtn').addEventListener('click', toTitle);
updateHelp();

let lastPadName = null;
function updatePadStatus() {
  if (input.padName === lastPadName) return;
  lastPadName = input.padName;
  const txt = input.padName ? `🎮 コントローラー接続中: ${input.padName.replace(/\s*\(.*\)\s*$/, '')}` : '🎮 コントローラーは、つないでからボタンを1回押すと認識されます';
  $('padStatus').textContent = txt;
  $('padStatus2').textContent = txt;
}

// ---------- ループ ----------
let last = performance.now();
let running = true;
function frame(now) {
  if (!running) return;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  step(dt, now / 1000);
  requestAnimationFrame(frame);
}
function step(dt, nowSec) {
  input.poll(nowSec);
  handleActions();
  updatePadStatus();
  const menuOpen = !!activeOverlay();

  if (mode === 'practice' && practiceCfg && countdown > 0 && !paused && !settingsOpen) {
    // CPU対戦の最初の3カウント
    countdown = Math.max(0, countdown - dt);
    if (countdown > 0) bigText(String(Math.ceil(countdown))); else bigText('GO!', 700);
  } else if (mode === 'practice' && board && !paused && !settingsOpen && !board.gameOver && !(practiceCfg && !$('result').classList.contains('hidden'))) {
    const dir = input.heldDir();
    // 向き変えボタンを押しているあいだは、方向でその場で向きだけ変える
    if (dir && input.isHeld('turn')) board.turn(me, screenToDir(dir));
    else if (dir && !carryDirStale(dir, nowSec) && (board.canAct(me) || board.canRedirect(me))) board.move(me, screenToDir(dir));
    cpus.forEach((c, pi) => { if (c && board.players[pi].alive) { const a = c.think(board, pi, dt); if (a) board.doAct(pi, a); } });
    board.update(dt);
    handleEvents(board.events);
    board.events.length = 0;
    if (practiceCfg && (!board.players[me].alive || board.players.filter((p) => p.alive).length <= 1)) showPracticeVsResult();
  } else if (mode === 'online' && board) {
    board.visualUpdate(dt);
    const held = me >= 0 && !menuOpen && board.players[me]?.alive ? input.heldDir() : null;
    const turning = !!held && input.isHeld('turn');
    const dir = held && !turning && !carryDirStale(held, nowSec) ? screenToDir(held) : null;
    if (dir !== lastSentDir) { net.send({ t: 'hold', d: dir }); lastSentDir = dir; }
    const turnDir = turning ? screenToDir(held) : null;
    if (turnDir && turnDir !== lastTurnDir) { net.send({ t: 'turn', d: turnDir }); board.turn(me, turnDir); }
    lastTurnDir = turnDir;
    if (countdown > 0) {
      countdown = Math.max(0, countdown - dt);
      bigText(String(Math.ceil(countdown)));
    } else if ($('bigText').textContent !== 'GO!') $('bigText').classList.add('hidden');
  }

  if (board && mode !== 'none') {
    updateDice(board, nowSec);
    updateWarnings(board, nowSec, dt);
    updatePlayers(board, nowSec);
    updateHud(board);
  }
  updateCamera(board);
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

// 動作確認用(ループを止めて1コマずつ進められる)
window.__game = {
  get board() { return board; },
  get field() { return board; },
  get net() { return net; },
  get me() { return me; },
  start: startPractice,
  stop() { running = false; },
  step(sec, n = 1) { for (let i = 0; i < n; i++) step(sec, performance.now() / 1000); },
  cam(i) { camIndex = i; camAngle = camTargetAngle(); },
};
