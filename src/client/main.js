import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Field, SIZE, DIRS, TIMING } from '../shared/field.js';
import { Input, ACTIONS, DIR_ACTIONS, bindingLabel } from './input.js';

// ---------- ダイスの面 ----------
const FACE_COLORS = { 1: '#ffffff', 2: '#ffc4dd', 3: '#fff1a6', 4: '#bff2c6', 5: '#bfe1ff', 6: '#dcc8ff' };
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
    const r = v === 1 ? size * 0.16 : size * 0.085;
    g.arc(px * size, py * size, r, 0, Math.PI * 2);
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
const matCache = new Map();
function materialsFor(o, ghost = false) {
  const key = `${o.t}${o.n}${o.e}${ghost ? 'g' : ''}`;
  let m = matCache.get(key);
  if (!m) {
    const F = ghost ? ghostMaterials : faceMaterials;
    // BoxGeometry の面の順: +x, -x, +y, -y, +z, -z
    m = [F[o.e], F[7 - o.e], F[o.t], F[7 - o.t], F[7 - o.n], F[o.n]];
    matCache.set(key, m);
  }
  return m;
}

// ---------- シーン ----------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#14122b');
scene.fog = new THREE.Fog('#14122b', 18, 34);

const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);

scene.add(new THREE.HemisphereLight('#d9d4ff', '#3a2f63', 1.1));
const sun = new THREE.DirectionalLight('#ffffff', 2.0);
sun.position.set(-5, 12, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 30 });
sun.shadow.bias = -0.0005;
scene.add(sun);

const HALF = (SIZE - 1) / 2;
const wx = (x) => x - HALF;
const wz = (z) => z - HALF;

// 床
const floor = new THREE.Group();
const tileGeo = new THREE.BoxGeometry(0.97, 0.3, 0.97);
const tileMats = [new THREE.MeshStandardMaterial({ color: '#5b4fb0', roughness: 0.8 }), new THREE.MeshStandardMaterial({ color: '#4a3f99', roughness: 0.8 })];
for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
  const t = new THREE.Mesh(tileGeo, tileMats[(x + z) % 2]);
  t.position.set(wx(x), -0.15, wz(z));
  t.receiveShadow = true;
  floor.add(t);
}
const base = new THREE.Mesh(new THREE.BoxGeometry(SIZE + 0.4, 1.2, SIZE + 0.4), new THREE.MeshStandardMaterial({ color: '#2a2358', roughness: 0.9 }));
base.position.y = -0.92;
floor.add(base);
// 床のふち
const rimMat = new THREE.MeshStandardMaterial({ color: '#ff7ac8', emissive: '#ff4fb0', emissiveIntensity: 0.35 });
for (const [sx, sz, w, d] of [[0, -1, SIZE + 0.4, 0.12], [0, 1, SIZE + 0.4, 0.12], [-1, 0, 0.12, SIZE + 0.4], [1, 0, 0.12, SIZE + 0.4]]) {
  const r = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), rimMat);
  r.position.set(sx * (SIZE / 2 + 0.2), -0.29, sz * (SIZE / 2 + 0.2));
  floor.add(r);
}
scene.add(floor);

// ---------- プレイヤー(オリジナルキャラ) ----------
function makePlayer() {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#ff8a3d', roughness: 0.5 });
  const bellyMat = new THREE.MeshStandardMaterial({ color: '#fff1d6', roughness: 0.6 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#2a2246', roughness: 0.4 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.26, 24, 18), bodyMat);
  body.scale.set(1, 1.08, 1);
  body.position.y = 0.3;
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 14), bellyMat);
  belly.position.set(0, 0.25, 0.14);
  belly.scale.set(1, 1.1, 0.6);
  const earGeo = new THREE.ConeGeometry(0.08, 0.2, 12);
  const earL = new THREE.Mesh(earGeo, bodyMat); earL.position.set(-0.14, 0.58, 0); earL.rotation.z = 0.35;
  const earR = new THREE.Mesh(earGeo, bodyMat); earR.position.set(0.14, 0.58, 0); earR.rotation.z = -0.35;
  const eyeGeo = new THREE.SphereGeometry(0.04, 12, 10);
  const eyeL = new THREE.Mesh(eyeGeo, darkMat); eyeL.position.set(-0.09, 0.4, 0.22);
  const eyeR = new THREE.Mesh(eyeGeo, darkMat); eyeR.position.set(0.09, 0.4, 0.22);
  const footGeo = new THREE.SphereGeometry(0.08, 12, 10);
  const footL = new THREE.Mesh(footGeo, bodyMat); footL.position.set(-0.1, 0.05, 0.05); footL.scale.set(1, 0.6, 1.3);
  const footR = new THREE.Mesh(footGeo, bodyMat); footR.position.set(0.1, 0.05, 0.05); footR.scale.set(1, 0.6, 1.3);
  for (const m of [body, belly, earL, earR, eyeL, eyeR, footL, footR]) { m.castShadow = true; g.add(m); }
  return g;
}
const playerMesh = makePlayer();
scene.add(playerMesh);

// ---------- ダイスの表示 ----------
const dieGeo = new RoundedBoxGeometry(0.94, 0.94, 0.94, 3, 0.09);
const outlineGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.99, 0.99, 0.99));
const CHAIN_COLORS = ['#6bf3ff', '#6bf3ff', '#ffeb6b', '#ff9a4f', '#ff5fbf'];
const dieViews = new Map();

function getView(d) {
  let v = dieViews.get(d.id);
  if (!v) {
    const mesh = new THREE.Mesh(dieGeo, materialsFor(d));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const outline = new THREE.LineSegments(outlineGeo, new THREE.LineBasicMaterial({ color: '#6bf3ff', transparent: true }));
    outline.visible = false;
    mesh.add(outline);
    scene.add(mesh);
    v = { mesh, outline };
    dieViews.set(d.id, v);
  }
  return v;
}

const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();

function updateDice(field, now) {
  const alive = new Set();
  for (const d of field.dice.values()) {
    alive.add(d.id);
    const v = getView(d);
    const m = v.mesh;
    const baseY = field.baseHeight(d);
    m.scale.setScalar(1);

    if (d.anim && d.anim.type === 'roll') {
      const a = d.anim, f = a.from, dir = DIRS[a.dir];
      const t = easeInOut(Math.min(1, a.elapsed / a.dur));
      const axis = tmpV.set(dir.dz, 0, -dir.dx).normalize();
      tmpQ.setFromAxisAngle(axis, (Math.PI / 2) * t);
      const off = new THREE.Vector3(-dir.dx * 0.5, 0.5, -dir.dz * 0.5).applyQuaternion(tmpQ);
      m.material = materialsFor(f);
      m.quaternion.copy(tmpQ);
      m.position.set(wx(f.x) + dir.dx * 0.5 + off.x, f.base + off.y + (baseY - f.base) * t, wz(f.z) + dir.dz * 0.5 + off.z);
    } else if (d.anim && d.anim.type === 'slide') {
      const a = d.anim, f = a.from;
      const t = easeInOut(Math.min(1, a.elapsed / a.dur));
      m.material = materialsFor(d);
      m.quaternion.identity();
      m.position.set(wx(f.x + (d.x - f.x) * t), 0.5, wz(f.z + (d.z - f.z) * t));
    } else {
      const ghost = d.state === 'ghost';
      m.material = materialsFor(d, ghost);
      m.castShadow = !ghost;
      m.quaternion.identity();
      m.position.set(wx(d.x), baseY + d.h - 0.5, wz(d.z));
      if (d.state === 'fading') m.scale.setScalar(Math.max(0.01, d.fade));
    }

    if (d.state === 'sinking') {
      v.outline.visible = true;
      v.outline.material.color.set(CHAIN_COLORS[Math.min(d.chain, CHAIN_COLORS.length - 1)]);
      v.outline.material.opacity = 0.55 + 0.45 * Math.sin(now * 10 + d.id);
    } else {
      v.outline.visible = false;
    }
  }
  for (const [id, v] of dieViews) {
    if (!alive.has(id)) { scene.remove(v.mesh); v.outline.material.dispose(); dieViews.delete(id); }
  }
}

// ---------- 雷の予兆 ----------
const warnViews = new Map(); // "x,z" → { group, ring, bolt, light }
const ringGeo = new THREE.RingGeometry(0.28, 0.46, 32);
const boltMat = new THREE.MeshBasicMaterial({ color: '#fff7a0', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
const flashes = []; // 着弾の光 { light, t }

function makeBolt() {
  // ギザギザの稲妻を細い箱の連なりで作る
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
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      g.add(m);
    }
  }
  return g;
}

function disposeGroup(g) { g.traverse((o) => { if (o.geometry && o.geometry !== ringGeo) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }

function updateWarnings(field, now) {
  const alive = new Set();
  for (const w of field.warnings) {
    const key = `${w.x},${w.z}`;
    alive.add(key);
    let v = warnViews.get(key);
    if (!v) {
      const group = new THREE.Group();
      group.position.set(wx(w.x), 0.02, wz(w.z));
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ffeb6b', transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      group.add(ring);
      scene.add(group);
      v = { group, ring, bolt: null, boltAge: 0 };
      warnViews.set(key, v);
    }
    const k = 1 - w.t / TIMING.warn; // 0→1
    // 予兆の輪: だんだん速く点滅しながら縮む
    v.ring.material.opacity = 0.35 + 0.55 * Math.abs(Math.sin(now * (6 + k * 18)));
    v.ring.scale.setScalar(1.25 - 0.35 * k);
    // 小さな稲妻がときどき走り、最後は太く光り続ける
    const flicker = k > 0.75 || Math.sin(now * 23 + w.x * 3) > 0.82;
    if (flicker) {
      if (!v.bolt || now - v.boltAge > 0.07) {
        if (v.bolt) { v.group.remove(v.bolt); disposeGroup(v.bolt); }
        v.bolt = makeBolt();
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
    f.t -= 1 / 60;
    f.light.intensity = Math.max(0, f.t) * 40;
    if (f.t <= 0) { scene.remove(f.light); flashes.splice(i, 1); }
  }
}

function strikeFlash(x, z) {
  const light = new THREE.PointLight('#fff3a0', 30, 4);
  light.position.set(wx(x), 1.2, wz(z));
  scene.add(light);
  flashes.push({ light, t: 0.6 });
}

let facing = 0;
function updatePlayer(field) {
  const p = field.player;
  const top = field.topHeight(p.x, p.z);
  let x = wx(p.x), z = wz(p.z), y = top;
  if (p.action) {
    const a = p.action;
    const t = Math.min(1, a.elapsed / a.dur);
    const riding = a.ridingId != null ? dieViews.get(a.ridingId) : null;
    if (riding) {
      x = riding.mesh.position.x;
      z = riding.mesh.position.z;
      y = riding.mesh.position.y + 0.5 + Math.sin(t * Math.PI) * 0.22;
    } else {
      const e = easeInOut(t);
      x = wx(a.fromX + (p.x - a.fromX) * e);
      z = wz(a.fromZ + (p.z - a.fromZ) * e);
      y = a.fromY + (top - a.fromY) * e + Math.sin(t * Math.PI) * 0.18;
    }
    const dx = p.x - a.fromX, dz = p.z - a.fromZ;
    if (dx || dz) facing = Math.atan2(dx, dz);
  }
  playerMesh.position.set(x, y, z);
  const cur = playerMesh.rotation.y;
  let diff = facing - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  playerMesh.rotation.y = cur + diff * 0.35;
}

// ---------- カメラ ----------
let camIndex = 0;
let camAngle = Math.PI / 4;
const CAM_DIST = 10.5, CAM_H = 10.5;
function camTargetAngle() { return Math.PI / 4 + camIndex * (Math.PI / 2); }
function updateCamera() {
  const target = camTargetAngle();
  camAngle += (target - camAngle) * 0.18;
  camera.position.set(Math.sin(camAngle) * CAM_DIST, CAM_H, Math.cos(camAngle) * CAM_DIST);
  camera.lookAt(0, -0.2, 0);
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
function updateHud(field) {
  $('score').textContent = field.score.toLocaleString();
  const t = Math.floor(field.time);
  $('time').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  let chain = 0;
  for (const d of field.dice.values()) if (d.state === 'sinking') chain = Math.max(chain, d.chain);
  $('chain').textContent = chain;
  $('mcs').textContent = field.bestChainScore;
  $('vanished').textContent = field.vanished;
  const fd = field.footDie();
  const v = fd ? fd.t : 0;
  if (v !== lastFoot) {
    lastFoot = v;
    footCtx.clearRect(0, 0, 64, 64);
    if (v) footCtx.drawImage(faceCanvases[v], 4, 4, 56, 56);
    else { footCtx.strokeStyle = 'rgba(255,255,255,0.3)'; footCtx.setLineDash([4, 4]); footCtx.strokeRect(6, 6, 52, 52); }
  }
}

function popup(text, cls = '') {
  const el = document.createElement('div');
  el.className = `popup ${cls}`;
  el.textContent = text;
  $('popups').appendChild(el);
  setTimeout(() => el.remove(), 1300);
}

function handleEvents(field) {
  for (const e of field.events) {
    if (e.type === 'score') {
      if (e.chain >= 2) popup(`${e.chain} CHAIN!  +${e.pts}`);
      else popup(`+${e.pts}`, 'small');
    } else if (e.type === 'happy') {
      popup(`HAPPY ONE!  ×${e.count}`, 'happy');
    } else if (e.type === 'reserve') {
      popup('予約チェイン!', 'small');
    } else if (e.type === 'cancel') {
      popup('出現中止!', 'small');
    } else if (e.type === 'strike') {
      strikeFlash(e.x, e.z);
    } else if (e.type === 'gameover') {
      showGameOver(field);
    }
  }
  field.events.length = 0;
}

function showGameOver(field) {
  const t = Math.floor(field.time);
  $('result').innerHTML =
    `スコア <b>${field.score.toLocaleString()}</b><br>` +
    `タイム ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} ・ 最大チェイン ${field.maxChain} ・ MCS ${field.bestChainScore}<br>` +
    `消したダイス ${field.vanished}`;
  $('gameover').classList.remove('hidden');
}

// ---------- 入力 ----------
const input = new Input();
let state = 'title';
let field = null;
let paused = false;
let settingsOpen = false;

function setPaused(v) { paused = v; $('pause').classList.toggle('hidden', !paused); setFocus(null); }

// ---------- メニューのフォーカス移動(コントローラー・キーボード) ----------
function activeOverlay() {
  for (const id of ['settings', 'pause', 'gameover', 'title']) {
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
  if (focused && ov.contains(focused) && document.contains(focused)) return;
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
    const across = Math.abs(dx * v[1] - dy * v[0]);
    const score = along + across * 2.5;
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
      else if (a === 'back') { if (settingsOpen) closeSettings(); else if (paused) setPaused(false); }
      else if (a === 'pause' && paused && !settingsOpen) setPaused(false);
      continue;
    }
    if (DIR_ACTIONS.includes(a)) continue;
    if (a === 'confirm') {
      // オーバーレイが出ていないときの決定は何もしない
    } else if (a === 'restart' && state === 'play') start();
    else if (a === 'pause' && state === 'play' && !field.gameOver) setPaused(!paused);
    else if (a === 'camL') camIndex--;
    else if (a === 'camR') camIndex++;
  }
}

function updateHelp() {
  const k = (a) => input.bindings.key[a].filter(Boolean).map((c) => bindingLabel('key', c)).join('/') || '—';
  $('help').textContent = `移動 ${k('up')} ${k('left')} ${k('down')} ${k('right')} ・ 視点 ${k('camL')} ${k('camR')} ・ ポーズ ${k('pause')} ・ やり直し ${k('restart')}`;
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
$('startBtn').addEventListener('click', () => start());
$('retryBtn').addEventListener('click', () => start());
$('resumeBtn').addEventListener('click', () => setPaused(false));
updateHelp();

let lastPadName = null;
function updatePadStatus() {
  if (input.padName === lastPadName) return;
  lastPadName = input.padName;
  const txt = input.padName ? `🎮 コントローラー接続中: ${input.padName.replace(/\s*\(.*\)\s*$/, '')}` : '🎮 コントローラーは、つないでからボタンを1回押すと認識されます';
  $('padStatus').textContent = txt;
  $('padStatus2').textContent = txt;
}

function start() {
  for (const v of dieViews.values()) scene.remove(v.mesh);
  dieViews.clear();
  field = new Field({ seed: (Math.random() * 2 ** 32) >>> 0 });
  state = 'play';
  paused = false;
  lastFoot = -1;
  $('title').classList.add('hidden');
  $('gameover').classList.add('hidden');
  $('pause').classList.add('hidden');
  $('popups').innerHTML = '';
  setFocus(null);
  document.activeElement?.blur?.();
  for (const [k, v] of warnViews) { scene.remove(v.group); disposeGroup(v.group); }
  warnViews.clear();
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
  if (field && state === 'play' && !paused && !settingsOpen && !field.gameOver) {
    const dir = input.heldDir();
    if (dir && field.canAct()) field.move(screenToDir(dir));
    field.update(dt);
    handleEvents(field);
  }
  if (field) {
    updateDice(field, nowSec);
    updateWarnings(field, nowSec);
    updatePlayer(field);
    updateHud(field);
  }
  updateCamera();
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

// 動作確認用(ループを止めて1コマずつ進められる)
window.__game = {
  get field() { return field; },
  start,
  stop() { running = false; },
  step(sec, n = 1) { for (let i = 0; i < n; i++) step(sec, performance.now() / 1000); },
  move(dir) { return field.move(dir); },
  cam(i) { camIndex = i; camAngle = camTargetAngle(); },
};
