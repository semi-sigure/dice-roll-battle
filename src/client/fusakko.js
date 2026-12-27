// キャラ「フサっ子」: 座布団の頭巾をかぶった小人。形はコード、模様と表情は img/chars の画像
import * as THREE from 'three';

const DIR = new URL('../../img/chars/', import.meta.url);
const loader = new THREE.TextureLoader();
const texCache = new Map();
const pending = [];
function tex(name) {
  if (!texCache.has(name)) {
    let done;
    pending.push(new Promise((ok) => { done = ok; }));
    const t = loader.load(new URL(`${name}.webp`, DIR).href, done, undefined, done);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = 8;
    texCache.set(name, t);
  }
  return texCache.get(name);
}
export const charsReady = () => Promise.all(pending);
export const typeIcon = (type) => `img/chars/icon_${type}.webp`;

// 頭巾のふちと房の色(trim は [本人の左, 本人の右])。金属の房は matcap の画像
const LOOK = {
  allround: { trim: ['#ff9d3f', '#ff9d3f'], ball: '#fff0d2' },
  ice: { trim: ['#8fd0f7', '#8fd0f7'], ball: '#d5f1ff' },
  ghost: { trim: ['#a78bf0', '#a78bf0'], ball: '#d3c2ff' },
  magnet: { trim: ['#2f7bf0', '#ec2f2f'], matcap: 'matcap_silver' },
  iron: { trim: ['#5b626e', '#5b626e'], matcap: 'matcap_iron' },
};
const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.7, ...o });
const looks = Object.fromEntries(Object.entries(LOOK).map(([type, L]) => {
  const cloth = std({ map: tex(`cloth_${type}`) });
  return [type, {
    cloth,
    cape: type === 'ghost' ? std({ map: tex('cape_ghost'), alphaTest: 0.5, side: THREE.DoubleSide }) : cloth,
    trim: L.trim.map((color) => std({ color })),
    ball: L.matcap ? new THREE.MeshMatcapMaterial({ matcap: tex(L.matcap) }) : std({ color: L.ball, roughness: 1 }),
  }];
}));
export const FACES = ['normal', 'blink', 'effort', 'happy', 'stun', 'sad'];
const faceMats = Object.fromEntries(FACES.map((n) => [n, new THREE.MeshBasicMaterial({ map: tex(`face_${n}`), transparent: true })]));
const skinMat = std({ color: '#ffeed2', emissive: '#ffeed2', emissiveIntensity: 0.32 });

// 形(全員で使い回す)
const HY = 0.52, R = 0.27, HOOD = R + 0.045, OPEN = 0.92, FACE = 1.85;
const geo = {
  head: new THREE.SphereGeometry(R, 32, 24),
  face: new THREE.SphereGeometry(R + 0.004, 32, 24, Math.PI / 2 - FACE / 2, FACE, Math.PI / 2 - FACE / 2, FACE),
  hood: new THREE.SphereGeometry(HOOD, 48, 24, 0, Math.PI * 2, OPEN, Math.PI - OPEN).rotateX(Math.PI / 2).rotateZ(Math.PI / 2),
  rims: [0, 1].map((s) => new THREE.TorusGeometry(HOOD * Math.sin(OPEN), 0.035, 12, 24, Math.PI).rotateZ(-Math.PI / 2 + s * Math.PI)),
  ball: new THREE.SphereGeometry(0.105, 20, 16),
  cape: new THREE.CylinderGeometry(0.13, 0.25, 0.27, 32, 1, true),
  hand: new THREE.SphereGeometry(0.05, 12, 10),
  foot: new THREE.SphereGeometry(0.07, 12, 10),
  ring: new THREE.TorusGeometry(0.34, 0.03, 8, 40).rotateX(Math.PI / 2),
};

export const CHAR_HEIGHT = 0.82; // 房のてっぺんまで。持ち上げたダイスはこの上に置く

export function makeFusakko(type = 'allround', color = '#ffffff') {
  const root = new THREE.Group();
  const g = new THREE.Group();
  g.scale.setScalar(0.92);
  root.add(g);
  const add = (geometry, x = 0, y = 0, z = 0, mat = skinMat) => {
    const m = new THREE.Mesh(geometry, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  add(geo.head, 0, HY, 0);
  const face = add(geo.face, 0, HY, 0, faceMats.normal);
  face.castShadow = false;
  const hood = add(geo.hood, 0, HY, -0.01);
  const rims = geo.rims.map((r) => add(r, 0, HY, HOOD * Math.cos(OPEN) - 0.01));
  const balls = [-1, 1].map((s) => add(geo.ball, s * 0.235, HY + 0.255, -0.03));
  const cape = add(geo.cape, 0, 0.2, 0);
  const hands = [-1, 1].map((s) => add(geo.hand, s * 0.24, 0.2, 0.06));
  for (const s of [-1, 1]) add(geo.foot, s * 0.09, 0.045, 0.04).scale.set(1, 0.65, 1.3);
  // 足元の輪: 服の色はタイプなので、だれの操作かは輪の色で見分ける
  const ring = new THREE.Mesh(geo.ring, new THREE.MeshBasicMaterial({ color }));
  ring.position.y = 0.035;
  root.add(ring);

  const api = {
    setType(t) {
      const L = looks[t] ?? looks.allround;
      if (api.type === t) return;
      api.type = t;
      hood.material = L.cloth;
      cape.material = L.cape;
      rims.forEach((m, i) => { m.material = L.trim[i]; });
      balls.forEach((m) => { m.material = L.ball; });
    },
    setColor(c) { ring.material.color.set(c); },
    setFace(n) { face.material = faceMats[n] ?? faceMats.normal; api.faceName = n; },
    // 持ち上げているあいだは両手を上げる
    setHandsUp(up) { hands.forEach((h, i) => h.position.set((i ? 1 : -1) * (up ? 0.36 : 0.24), up ? 0.78 : 0.2, up ? 0 : 0.06)); },
  };
  api.setType(type);
  api.setFace('normal');
  root.userData.char = api;
  return root;
}
