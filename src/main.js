import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BUILDING as B, PODIUM as PD, START, ZONES } from './config.js';
import { PRODUCTS } from './products.js';
import { buildSurroundings } from './surroundings.js';
import { addSnowCover, createSnowfall, buildChristmas } from './winter.js';
import { mergeStatic } from './optimize.js';

// ───────────────────────── renderer / scene ─────────────────────────
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
const TOUCH = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
renderer.setPixelRatio(Math.min(devicePixelRatio, TOUCH ? 1.25 : 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.05, 600);
camera.rotation.order = 'YXZ';
const EYE = 1.65;

const pmrem = new THREE.PMREMGenerator(renderer);
// 실내용 반사: 실제 매장 HDRI(Poly Haven, CC0). 못 받으면 RoomEnvironment로 대체
const envRoom = await new RGBELoader().loadAsync('assets/textures/phone_shop_512.hdr')
  .then((h) => { h.mapping = THREE.EquirectangularReflectionMapping; const e = pmrem.fromEquirectangular(h).texture; h.dispose(); return e; })
  .catch(() => pmrem.fromScene(new RoomEnvironment(), 0.04).texture);
scene.environment = envRoom;
scene.environmentIntensity = 0.45;
scene.fog = new THREE.Fog(0x55627d, 45, 380); // 눈 내리는 저녁 공기

// sky + sun — 겨울 저녁(해 질 녘). 해는 매장 뒤편 지평선 바로 위
const sky = new Sky();
sky.scale.setScalar(450);
scene.add(sky);
const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90.4), Math.PI + 0.45);
sky.material.uniforms.turbidity.value = 9;
sky.material.uniforms.rayleigh.value = 2.6;
sky.material.uniforms.mieCoefficient.value = 0.004;
sky.material.uniforms.mieDirectionalG.value = 0.86;
sky.material.uniforms.sunPosition.value.copy(sunDir);
// 실외용 반사: 같은 하늘을 큐브맵으로 구워 금속·유리에 하늘이 비치게
const envSky = (() => {
  const es = new THREE.Scene();
  const s2 = new Sky();
  s2.scale.setScalar(50);
  for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) s2.material.uniforms[k].value = sky.material.uniforms[k].value;
  s2.material.uniforms.sunPosition.value.copy(sunDir);
  es.add(s2);
  const g = new THREE.Mesh(new THREE.CircleGeometry(40, 32), new THREE.MeshBasicMaterial({ color: 0x9aa3b4 }));
  g.rotation.x = -Math.PI / 2; g.position.y = -0.5; es.add(g); // 아래쪽은 지면 색
  return pmrem.fromScene(es, 0, 0.1, 100).texture;
})();

const sun = new THREE.DirectionalLight(0xff9d63, 0.45);
sun.position.copy(sunDir).multiplyScalar(80);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(TOUCH ? 2048 : 4096);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 240 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun);
scene.add(new THREE.HemisphereLight(0x7186b8, 0x2b2c36, 0.75));

// ───────────────────────── helpers ─────────────────────────
const colliders = []; // {minX,maxX,minZ,maxZ}
const interactables = [];
function addCollider(x0, x1, z0, z1) {
  colliders.push({ minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1) });
}

function scaleBoxUV(g, w, h, d, u) {
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++)
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * dims[f][0] / u, uv.getY(k) * dims[f][1] / u);
    }
}

let boxParent = scene; // 절차적 외관을 따로 묶기 위해 기본 부모를 바꿀 수 있게 함
function box(w, h, d, mat, { x = 0, y = 0, z = 0, parent = boxParent, collide = false, cast = false, receive = false, uv = 0 } = {}) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (uv) scaleBoxUV(g, w, h, d, uv);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = receive;
  parent.add(m);
  if (collide) addCollider(x - w / 2, x + w / 2, z - d / 2, z + d / 2);
  return m;
}

function canvasTex(w, h, draw, { repeat = true, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

function noise(ctx, w, h, amount, alpha) {
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
    img.data[i + 3] = alpha ?? img.data[i + 3];
  }
  ctx.putImageData(img, 0, 0);
}

function textTex(text, { w = 1024, h = 256, font = '800 170px Helvetica Neue, Arial, sans-serif', color = '#fff', bg = null, letter = 0 } = {}) {
  return canvasTex(w, h, (x) => {
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
    x.fillStyle = color; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
    if ('letterSpacing' in x) x.letterSpacing = `${letter}px`;
    x.fillText(text, w / 2, h / 2 + h * 0.03);
  }, { repeat: false });
}

// ───────────────────────── PBR 텍스처 (Poly Haven, CC0) ─────────────────────────
const pbrLoader = new THREE.TextureLoader();
const ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());
function pbr(name, { srgb = false, rep = [1, 1] } = {}) {
  const t = pbrLoader.load(`assets/textures/${name}.webp`);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); t.anisotropy = ANISO;
  return t;
}

// ───────────────────────── materials ─────────────────────────
const T = {
  concrete: canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#9d9fa1'; x.fillRect(0, 0, w, h); noise(x, w, h, 26);
    x.strokeStyle = 'rgba(60,60,60,.35)'; x.lineWidth = 3;
    for (let i = 0; i <= 2; i++) { x.beginPath(); x.moveTo(i * 256, 0); x.lineTo(i * 256, h); x.moveTo(0, i * 256); x.lineTo(w, i * 256); x.stroke(); }
  }),
  panel: canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#c4c7cb'; x.fillRect(0, 0, w, h); noise(x, w, h, 8);
    for (let i = 0; i < 4; i++) {
      x.fillStyle = 'rgba(80,85,92,.45)'; x.fillRect(0, i * 128, w, 3);
      x.fillStyle = 'rgba(255,255,255,.35)'; x.fillRect(0, i * 128 + 3, w, 2);
    }
    x.fillStyle = 'rgba(80,85,92,.3)'; x.fillRect(0, 0, 2, h); x.fillRect(256, 0, 2, h);
  }),
  floor: canvasTex(1024, 1024, (x, w, h) => {
    x.fillStyle = '#bdbab5'; x.fillRect(0, 0, w, h); noise(x, w, h, 14);
    x.globalAlpha = 0.06;
    for (let i = 0; i < 40; i++) { x.fillStyle = Math.random() > .5 ? '#000' : '#fff'; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, 20 + Math.random() * 120, 0, 7); x.fill(); }
    x.globalAlpha = 1; x.strokeStyle = 'rgba(0,0,0,.12)'; x.lineWidth = 2; x.strokeRect(0, 0, w, h);
  }),
  fabric: canvasTex(128, 128, (x, w, h) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); noise(x, w, h, 30); }, { srgb: false }),
};

const M = {
  ground: new THREE.MeshStandardMaterial({ map: T.concrete, roughness: 0.92 }),
  panel: new THREE.MeshStandardMaterial({ map: T.panel, roughness: 0.55, metalness: 0.15 }),
  red: new THREE.MeshStandardMaterial({ color: 0x9e0c22, roughness: 0.42, metalness: 0.35 }),
  rib: new THREE.MeshStandardMaterial({ color: 0xb8122b, roughness: 0.36, metalness: 0.4 }),
  trim: new THREE.MeshStandardMaterial({ color: 0xe2132f, roughness: 0.3, metalness: 0.3 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x8fa9b8, roughness: 0.04, metalness: 0.6, transparent: true, opacity: 0.28, depthWrite: false }),
  mullion: new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.4, metalness: 0.7 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.55, metalness: 0.4 }),
  white: new THREE.MeshStandardMaterial({ color: 0xf3f2ef, roughness: 0.6 }),
  ceiling: new THREE.MeshStandardMaterial({ color: 0x2c2d30, roughness: 0.9 }),
  // 폴리싱 콘크리트 바닥: UV 1 = 6 m → 2 m 타일
  floor: new THREE.MeshStandardMaterial({ map: pbr('floor_c', { srgb: true, rep: [3, 3] }), normalMap: pbr('floor_n', { rep: [3, 3] }), normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap: pbr('floor_r', { rep: [3, 3] }), roughness: 0.42, metalness: 0.0 }),
  // 실내 벽: 은은한 플라스터 질감 (box uv: 3 → 3 m 타일)
  wall: new THREE.MeshStandardMaterial({ color: 0xe2dfda, map: pbr('plaster_c', { srgb: true }), normalMap: pbr('plaster_n'), normalScale: new THREE.Vector2(0.25, 0.25), roughness: 0.82 }),
  // 화이트 오크 무늬목 (box uv: 1.2 → 1.2 m 타일)
  wood: new THREE.MeshStandardMaterial({ map: pbr('oak_c', { srgb: true }), normalMap: pbr('oak_n'), normalScale: new THREE.Vector2(0.4, 0.4),
    roughnessMap: pbr('oak_r'), roughness: 0.9, color: 0xf2e6d8 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xd9dbde, roughness: 0.15, metalness: 1 }),
  skin: new THREE.MeshStandardMaterial({ color: 0xf1efeb, roughness: 0.25 }),
  lightStrip: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6ea, emissiveIntensity: 0.85 }),
  hit: new THREE.MeshBasicMaterial({ visible: false }),
};
const fabricCache = new Map();
function fabric(color) {
  if (!fabricCache.has(color)) fabricCache.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.92, roughnessMap: T.fabric, bumpMap: T.fabric, bumpScale: 0.6 }));
  return fabricCache.get(color);
}

// 상품 이미지 액자 / 상품 색상
const texLoader = new THREE.TextureLoader();
const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c || '');
function colorsOf(p, pal) {
  const c = (p?.colors || []).filter(isHex);
  return c.length ? c : pal;
}
function productFrame(parent, p, w, x, y, z, ry = 0) {
  if (!p?.image) return null;
  const tex = texLoader.load(p.image);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const h = w * 1.48;
  const g = new THREE.Group();
  box(w + 0.03, h + 0.03, 0.012, M.dark, { z: -0.008, parent: g });
  const img = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.18 }));
  g.add(img);
  g.position.set(x, y, z);
  g.rotation.y = ry;
  parent.add(g);
  return g;
}

// ───────────────────────── ground / exterior site ─────────────────────────
let surroundings = null;
function flat(w, d, mat, x, z, y = 0, uvUnit = 0) {
  const g = new THREE.PlaneGeometry(w, d);
  if (uvUnit) g.attributes.uv.array.forEach((v, i, a) => (a[i] = v * (i % 2 ? d : w) / uvUnit));
  const m = new THREE.Mesh(g, mat);
  m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true;
  scene.add(m);
  return m;
}
{
  const grassTex = canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#5d6f45'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { x.fillStyle = `hsl(${80 + Math.random() * 30},${25 + Math.random() * 20}%,${22 + Math.random() * 22}%)`; x.fillRect(Math.random() * w, Math.random() * h, 2, 3 + Math.random() * 4); }
  });
  const paverTex = canvasTex(1024, 1024, (x, w, h) => {
    // 0.6 x 0.3m 블록 (텍스처 1장 = 2.4m), 지그재그 줄눈 + 색 편차
    x.fillStyle = '#6d6c69'; x.fillRect(0, 0, w, h);
    const bw = 256, bh = 128;
    for (let r = 0; r < h / bh; r++) for (let c = -1; c < w / bw + 1; c++) {
      const ox = (r % 2) * bw / 2, l = 58 + Math.random() * 14;
      x.fillStyle = `hsl(30, ${3 + Math.random() * 4}%, ${l}%)`;
      x.fillRect(c * bw + ox + 4, r * bh + 4, bw - 8, bh - 8);
    }
    noise(x, w, h, 18);
  });
  const tileTex = canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#7a7b7c'; x.fillRect(0, 0, w, h);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { x.fillStyle = `hsl(210, 3%, ${62 + Math.random() * 8}%)`; x.fillRect(c * 128 + 3, r * 128 + 3, 122, 122); }
    noise(x, w, h, 16);
  });
  const asphaltTex = canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#3d3f42'; x.fillRect(0, 0, w, h); noise(x, w, h, 34); });
  const grass = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 });
  const pavers = new THREE.MeshStandardMaterial({ map: paverTex, bumpMap: paverTex, bumpScale: 1.2, roughness: 0.9 });
  const tiles = new THREE.MeshStandardMaterial({ map: tileTex, bumpMap: tileTex, bumpScale: 0.8, roughness: 0.92 });
  const asphalt = new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.95 });
  const paint = new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.7 });
  const curb = new THREE.MeshStandardMaterial({ color: 0xa6a5a1, roughness: 0.85 });

  addSnowCover(grass, 1.3); addSnowCover(pavers, 0.85); addSnowCover(tiles, 0.8); addSnowCover(asphalt, 0.32); addSnowCover(curb, 1.1);
  const PH = PD.height, SZ1 = PD.z1 + PD.stair.run * PD.stair.steps;
  flat(900, 900, grass, 0, 0, -PH - 0.01, 3);
  flat(PD.x1 - PD.x0, PD.z1 - PD.z0, pavers, (PD.x0 + PD.x1) / 2, (PD.z0 + PD.z1) / 2, 0.0, 2.4);  // 단 위 광장
  const ROAD = { s0: SZ1, s1: 34, r1: 44, f1: 50 };      // 보도 / 도로 / 건너편 보도 경계(z)
  flat(200, ROAD.s1 - ROAD.s0, tiles, 0, (ROAD.s0 + ROAD.s1) / 2, -PH, 2);
  flat(200, ROAD.r1 - ROAD.s1, asphalt, 0, (ROAD.s1 + ROAD.r1) / 2, -PH, 4);
  flat(200, ROAD.f1 - ROAD.r1, tiles, 0, (ROAD.r1 + ROAD.f1) / 2, -PH, 2);
  for (const z of [ROAD.s1, ROAD.r1]) box(200, 0.14, 0.25, curb, { x: 0, y: -PH + 0.07, z, receive: true });
  const rc = (ROAD.s1 + ROAD.r1) / 2;
  for (let x = -98; x < 100; x += 6) flat(3, 0.15, paint, x, rc, -PH + 0.004);
  for (const z of [ROAD.s1 + 0.6, ROAD.r1 - 0.6]) flat(200, 0.12, paint, 0, z, -PH + 0.004);
  for (let i = 0; i < 7; i++) flat(0.5, 3.4, paint, -3 + i * 1.0, rc, -PH + 0.005);  // 횡단보도 (계단 앞)
  surroundings = buildSurroundings(scene, { PH, road: ROAD });

  // 먼 산 (안개로 흐려짐)
  const hg = new THREE.CylinderGeometry(330, 330, 1, 160, 1, true);
  const pos = hg.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > 0) {
      const a = Math.atan2(pos.getZ(i), pos.getX(i));
      const hgt = 18 + 26 * (0.5 + 0.5 * Math.sin(a * 3.1 + 1)) * (0.6 + 0.4 * Math.sin(a * 7.3)) + 8 * Math.sin(a * 17.9);
      pos.setY(i, Math.max(6, hgt));
    } else pos.setY(i, -PH - 2);
  }
  hg.computeVertexNormals();
  scene.add(new THREE.Mesh(hg, new THREE.MeshStandardMaterial({ color: 0x5f7356, roughness: 1, side: THREE.BackSide })));
}

// ───────────────────────── building ─────────────────────────
const W = B.width, D = B.depth, H0 = B.baseHeight, H1 = B.totalHeight, t = B.wall;
const xL = -W / 2, xR = W / 2, zB = -D / 2, zF = D / 2;

// Blender 외관 모델(assets/models/exterior.glb). 없거나 실패하면 아래 절차적 외관을 그대로 보여준다.
const extGLB = await new GLTFLoader().loadAsync('assets/models/exterior.glb').then((g) => g.scene).catch((e) => {
  console.warn('exterior.glb 로드 실패 — 절차적 외관 사용', e);
  return null;
});
if (extGLB) {
  extGLB.updateMatrixWorld(true);
  const bb = new THREE.Box3();
  extGLB.traverse((o) => {
    if (!o.isMesh) return;
    if (o.name.startsWith('COL_')) { // Blender에서 만든 충돌 박스
      bb.setFromObject(o);
      addCollider(bb.min.x, bb.max.x, bb.min.z, bb.max.z);
      o.visible = false;
      return;
    }
    o.castShadow = true;
    o.receiveShadow = true;
    const m = o.material;
    if (m.transparent) { m.depthWrite = false; o.castShadow = false; }
  });
  scene.add(extGLB);
}
// Blender 고디테일 마네킹 (씬라이트 후드 푸퍼 착장, Draco 압축). 실패하면 기존 단순 마네킹 사용
const ASSET_V = '20261210'; // 모델을 바꾸면 올려서 브라우저 캐시 무효화
const draco = new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
const mannequinGLB = await new GLTFLoader().setDRACOLoader(draco).loadAsync(`assets/models/mannequin_puffer_hood.glb?v=${ASSET_V}`)
  .then((g) => g.scene).catch((e) => { console.warn('마네킹 GLB 로드 실패 — 단순 마네킹 사용', e); return null; });
// Blender 진열용 옷 (행거 옷 8종 + 개어 놓은 옷 2종). 인스턴싱으로 종류별 한 번에 그림
const garmentGLB = await new GLTFLoader().setDRACOLoader(draco).loadAsync(`assets/models/garments.glb?v=${ASSET_V}`)
  .then((g) => g.scene).catch((e) => { console.warn('garments.glb 로드 실패 — 상자 옷 사용', e); return null; });
// Blender 실사 집기 (행거 랙 / 진열 테이블 / 벽면 집기). 실패하면 예전 상자 집기
const fixturesGLB = await new GLTFLoader().setDRACOLoader(draco).loadAsync(`assets/models/fixtures.glb?v=${ASSET_V}`)
  .then((g) => g.scene).catch((e) => { console.warn('fixtures.glb 로드 실패 — 상자 집기 사용', e); return null; });
M.steel = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.42, metalness: 0.55 });
M.led = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0dc, emissiveIntensity: 1.6 });
const FX_MAT = { steel: M.steel, oak: M.wood, panel: M.wall, led: M.led };
function fixture(kind, parent) {
  if (!fixturesGLB) return false;
  fixturesGLB.traverse((o) => {
    if (!o.isMesh || !o.name.startsWith(`FX_${kind}_`)) return;
    const m = new THREE.Mesh(o.geometry, FX_MAT[o.name.split('_')[2]] ?? M.steel);
    m.castShadow = m.receiveShadow = true; parent.add(m);
  });
  return true;
}
// 바닥 접지 그림자 · 벽 조명 스캘럽 · 천장 스팟: 자리만 모아 두었다가 종류별 인스턴싱으로 한 번에 그림
const DECALS = { contact: [], wash: [], can: [] };
function decal(kind, parent, x, y, z, sx, sy, ry = 0) {
  const o = new THREE.Object3D(); o.position.set(x, y, z); o.rotation.y = ry;
  if (kind === 'contact') o.scale.set(sx, 1, sy); else o.scale.set(sx, sy, kind === 'can' ? sx : 1);
  parent.add(o); DECALS[kind].push(o);
}
// 지금까지 만든 바깥 물체(지면·주변·외관)에 눈 쌓임 적용 — 실내는 이 뒤에 만들어져 제외됨
scene.traverse((o) => {
  if (!o.isMesh || o.isInstancedMesh && o.count > 500 && false) return;
  for (const m of [].concat(o.material)) {
    if (!m?.isMeshStandardMaterial || m.transparent) continue;
    if (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0 && m.emissiveIntensity > 0.05) continue;
    addSnowCover(m, 1);
  }
});
const procExt = new THREE.Group(); // 절차적 외관 (충돌 박스는 어느 쪽이든 등록됨)
if (!extGLB) scene.add(procExt);
boxParent = procExt;

// 기단 벽 (외부 회색 패널) + 내부 흰 마감
box(t, H0, D, M.panel, { x: xL + t / 2, y: H0 / 2, collide: true, cast: true, receive: true, uv: 4 });
box(t, H0, D, M.panel, { x: xR - t / 2, y: H0 / 2, collide: true, cast: true, receive: true, uv: 4 });
box(W, H0, t, M.panel, { z: zB + t / 2, y: H0 / 2, collide: true, cast: true, receive: true, uv: 4 });
boxParent = scene;
box(0.04, B.ceiling, D - 2 * t, M.wall, { x: xL + t + 0.02, y: B.ceiling / 2, uv: 3 });
box(0.04, B.ceiling, D - 2 * t, M.wall, { x: xR - t - 0.02, y: B.ceiling / 2, uv: 3 });
box(W - 2 * t, B.ceiling, 0.04, M.wall, { z: zB + t + 0.02, y: B.ceiling / 2, uv: 3 });
boxParent = procExt;

// 정면: 양끝 솔리드 + 유리 쇼윈도 + 입구
const gx0 = B.glass.x0, gx1 = B.glass.x1, dx0 = B.door.x0, dx1 = B.door.x1, gh = B.ceiling;
box(gx0 - xL, H0, t, M.panel, { x: (xL + gx0) / 2, y: H0 / 2, z: zF - t / 2, collide: true, cast: true, receive: true, uv: 4 });
box(xR - gx1, H0, t, M.panel, { x: (xR + gx1) / 2, y: H0 / 2, z: zF - t / 2, collide: true, cast: true, receive: true, uv: 4 });
box(gx1 - gx0, H0 - gh, t, M.panel, { y: (H0 + gh) / 2, z: zF - t / 2, cast: true, uv: 4 }); // 유리 위 헤더
for (const [a, b] of [[gx0, dx0], [dx1, gx1]]) {
  box(b - a, gh, 0.03, M.glass, { x: (a + b) / 2, y: gh / 2, z: zF - t / 2 });
  addCollider(a, b, zF - t, zF);
  const n = Math.round((b - a) / 2.2);
  for (let i = 0; i <= n; i++) box(0.08, gh, 0.14, M.mullion, { x: a + (b - a) * i / n, y: gh / 2, z: zF - t / 2 });
  box(b - a, 0.08, 0.14, M.mullion, { x: (a + b) / 2, y: 0.04, z: zF - t / 2 });
}
// 공식 로고(SVG, spao.com)를 흰색으로 래스터화해 간판 재질에 적용 (로드 전까지는 임시 글자)
const logoMats = [];
fetch('assets/spao-logo.svg').then((r) => r.text()).then((svg) => {
  const white = svg.replace(/fill='#DA0E2B'/gi, "fill='#FFFFFF'").replace(/fill="#DA0E2B"/gi, 'fill="#FFFFFF"');
  const img = new Image();
  img.onload = () => {
    const tex = canvasTex(1024, 300, (x, w, h) => {
      const s = Math.min(w * 0.9 / 100, h * 0.8 / 30);
      x.drawImage(img, (w - 100 * s) / 2, (h - 30 * s) / 2, 100 * s, 30 * s);
    }, { repeat: false });
    for (const m of logoMats) { m.map = tex; m.emissiveMap = tex; m.needsUpdate = true; }
  };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(white);
}).catch(() => {});

// 입구 상단 유리 + 문틀 + 캐노피
box(dx1 - dx0, gh - B.door.height, 0.03, M.glass, { y: (gh + B.door.height) / 2, z: zF - t / 2 });
box(dx1 - dx0, 0.1, 0.16, M.mullion, { y: B.door.height, z: zF - t / 2 });
const canopy = box(dx1 - dx0 + 3, 0.35, 2.2, M.dark, { y: B.door.height + 0.55, z: zF + 1.0, cast: true });
{
  const tex = textTex('SPAO', { w: 512, h: 128, font: '900 92px Helvetica Neue, Arial Black, sans-serif' });
  const cm = new THREE.MeshStandardMaterial({ map: tex, transparent: true, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.2 });
  logoMats.push(cm);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.6), cm);
  m.position.set(0, canopy.position.y, zF + 2.11);
  procExt.add(m);
}
// 입구 매트
boxParent = scene;
box(dx1 - dx0, 0.01, 2.4, new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 1 }), { y: 0.005, z: zF - 1.4, receive: true });

// 빨간 박스 (2~3층 볼륨)
boxParent = procExt;
const ow = W + B.overhang * 2, od = D + B.overhang * 2, rh = H1 - H0, ry = H0 + rh / 2;
box(ow, rh, od, M.red, { y: ry, cast: true, receive: true });
{
  // 세로 골강판 (InstancedMesh)
  const pitch = 0.34, ribW = 0.13, ribD = 0.12;
  const faces = [
    { len: ow, pos: (s) => [s, ry, od / 2 + ribD / 2], rot: 0 },
    { len: ow, pos: (s) => [s, ry, -od / 2 - ribD / 2], rot: 0 },
    { len: od, pos: (s) => [ow / 2 + ribD / 2, ry, s], rot: Math.PI / 2 },
    { len: od, pos: (s) => [-ow / 2 - ribD / 2, ry, s], rot: Math.PI / 2 },
  ];
  const total = faces.reduce((n, f) => n + Math.floor(f.len / pitch), 0);
  const ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(ribW, rh - 0.5, ribD), M.rib, total);
  ribs.castShadow = true; ribs.receiveShadow = true;
  const o = new THREE.Object3D(); let k = 0;
  for (const f of faces) {
    const n = Math.floor(f.len / pitch);
    for (let i = 0; i < n; i++) {
      const s = -f.len / 2 + pitch * (i + 0.5) + (f.len - n * pitch) / 2;
      o.position.set(...f.pos(s)); o.rotation.set(0, f.rot, 0); o.updateMatrix();
      ribs.setMatrixAt(k++, o.matrix);
    }
  }
  procExt.add(ribs);
  // 하단·상단 밝은 빨간 테두리
  for (const y of [H0 + 0.18, H1 - 0.12]) {
    const h = y < ry ? 0.36 : 0.24, e = 0.3;
    box(ow + e, h, 0.3, M.trim, { y, z: od / 2 + 0.12, cast: true });
    box(ow + e, h, 0.3, M.trim, { y, z: -od / 2 - 0.12, cast: true });
    box(0.3, h, od + e, M.trim, { y, x: ow / 2 + 0.12, cast: true });
    box(0.3, h, od + e, M.trim, { y, x: -ow / 2 - 0.12, cast: true });
  }
  // 세로 모서리
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    box(0.3, rh, 0.3, M.trim, { x: sx * (ow / 2 + 0.12), z: sz * (od / 2 + 0.12), y: ry, cast: true });

  // 로고 (실제 BI 파일로 교체 예정)
  const logo = textTex('SPAO', { w: 1024, h: 300, font: '900 250px Helvetica Neue, Arial Black, sans-serif', letter: 6 });
  const lm = new THREE.MeshStandardMaterial({ map: logo, transparent: true, emissive: 0xffffff, emissiveMap: logo, emissiveIntensity: 0.35, roughness: 0.4 });
  logoMats.push(lm);
  const put = (w, x, y, z, ry_) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 300 / 1024), lm); m.position.set(x, y, z); m.rotation.y = ry_; procExt.add(m); };
  put(9, 4, H1 - 2.4, od / 2 + ribD + 0.25, 0);
  put(7, ow / 2 + ribD + 0.25, H1 - 2.4, 0, Math.PI / 2);
  put(7, -ow / 2 - ribD - 0.25, H1 - 2.4, 0, -Math.PI / 2);
}

// 옆 회색 별관 / 뒤쪽 낮은 건물 (사진의 주변 맥락)
boxParent = scene;
if (!extGLB) {
  box(12, 12, 20, M.panel, { x: xL - B.overhang - 6.4, y: 6, z: -4, collide: true, cast: true, receive: true, uv: 4 });
  box(16, 6, 18, M.panel, { x: xR + B.overhang + 9, y: 3, z: -5, collide: true, cast: true, receive: true, uv: 4 });
}

// 1층 바닥·천장
{
  const f = new THREE.Mesh(new THREE.PlaneGeometry(W - 2 * t, D - 2 * t), M.floor);
  f.geometry.attributes.uv.array.forEach((v, i, a) => (a[i] = v * (i % 2 ? (D - 2 * t) / 6 : (W - 2 * t) / 6)));
  f.rotation.x = -Math.PI / 2; f.position.y = 0.01; f.receiveShadow = true; scene.add(f);
  const c = new THREE.Mesh(new THREE.PlaneGeometry(W - 2 * t, D - 2 * t), M.ceiling);
  c.rotation.x = Math.PI / 2; c.position.y = B.ceiling; scene.add(c);
  box(W - 0.02, H0 - B.ceiling - 0.03, D - 0.02, M.dark, { y: (H0 + B.ceiling + 0.03) / 2, cast: true }); // 슬래브 (천장면과 겹치지 않게)
}

// 광장: 펜스, 가로등, 나무 (Blender 모델이 있으면 모델 쪽 것을 사용)
if (!extGLB) {
  const rail = (x0, x1, z) => {
    const len = x1 - x0, cx = (x0 + x1) / 2;
    box(len, 0.05, 0.05, M.chrome, { x: cx, y: 1.05, z });
    box(len, 0.04, 0.04, M.chrome, { x: cx, y: 0.55, z });
    for (let x = x0; x <= x1 + 0.01; x += 1.6) box(0.05, 1.1, 0.05, M.chrome, { x, y: 0.55, z, cast: true });
    addCollider(x0, x1, z - 0.15, z + 0.15);
  };
  rail(-34, -4, 27); rail(4, 34, 27);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3dc, emissiveIntensity: 2 });
  for (const x of [-9, 9]) {
    box(0.14, 4.2, 0.14, M.dark, { x, y: 2.1, z: 22, collide: true, cast: true });
    box(0.5, 0.18, 0.5, lampMat, { x, y: 4.25, z: 22 });
  }
  const leaf = new THREE.MeshStandardMaterial({ color: 0x4c6b3a, roughness: 0.9 });
  const trunk = new THREE.MeshStandardMaterial({ color: 0x5a4636, roughness: 1 });
  for (const [x, z] of [[-27, 20], [-31, 30], [27, 21], [30, 31]]) {
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 2.4), trunk);
    tr.position.set(x, 1.2, z); tr.castShadow = true; scene.add(tr);
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9 + Math.random() * 0.5, 1), leaf);
      s.position.set(x + (Math.random() - .5) * 1.4, 3 + Math.random() * 1.2, z + (Math.random() - .5) * 1.4);
      s.castShadow = true; scene.add(s);
    }
    addCollider(x - 0.3, x + 0.3, z - 0.3, z + 0.3);
  }
}

// ───────────────────────── fixtures ─────────────────────────
const pick = (arr, i) => arr[i % arr.length];

function hitbox(group, w, h, d, y, product, zone) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M.hit);
  m.position.y = y;
  m.userData = { product, zone };
  group.add(m);
  interactables.push(m);
}

// ── 진열 옷: 자리만 잡아두고(빈 Object3D) 마지막에 종류별 InstancedMesh 로 모아 그림 ──
const GARMENT_SLOTS = [];
let garmentScale = 1;                      // 키즈 구역은 작게
const HANG_BY_CAT = { '아우터': ['Puffer'], '맨투맨/후드': ['Hoodie', 'Sweat'], '가디건/니트': ['Knit'], '티셔츠': ['Tee'], '상의': ['Tee', 'Sweat'],
  '셔츠': ['Shirt'], '셔츠/블라우스': ['Shirt'], '팬츠': ['Pants'], '하의': ['Pants'], '스커트/원피스': ['Dress'], '상하의 세트': ['Sweat', 'Pants'],
  '파자마': ['Shirt', 'Pants'], '홈웨어': ['Sweat', 'Pants'] };
const hangTypes = (p) => HANG_BY_CAT[p?.category] ?? ['Tee', 'Sweat', 'Shirt'];
const foldType = (p) => (/팬츠|하의/.test(p?.category ?? '') ? 'FoldPants' : 'FoldTop');
function slot(parent, type, color, x, y, z, ry = 0) {
  if (!garmentGLB) return false;
  const o = new THREE.Object3D(); o.position.set(x, y, z); o.rotation.y = ry; o.scale.setScalar(garmentScale);
  parent.add(o); GARMENT_SLOTS.push({ o, type, color });
  return true;
}
// 컬러칩(순색)을 실제 원단 느낌으로: 채도 살짝 낮추고 극단적인 흑백은 조금 띄움
function fabricTone(c) {
  const hsl = c.getHSL({});
  return c.setHSL(hsl.h, hsl.s * 0.78, 0.06 + hsl.l * 0.88);
}
function buildGarmentInstances() {
  if (!garmentGLB || !GARMENT_SLOTS.length) return;
  scene.updateMatrixWorld(true);
  const geo = {}; garmentGLB.traverse((o) => { if (o.isMesh) geo[o.name] = o.geometry; });
  // 옷 종류별 원단 (Poly Haven CC0 원단 스캔 → 흰색 디테일맵 × 인스턴스 색)
  const FAB = { Tee: 'jersey', FoldTop: 'jersey', Sweat: 'melange', Hoodie: 'melange', Knit: 'knit', Shirt: 'poplin', Puffer: 'satin', Pants: 'denim', FoldPants: 'denim', Dress: 'georgette' };
  const FAB_OPT = { satin: { roughness: 0.6, ns: 0.6 }, denim: { roughness: 1, ns: 1 }, knit: { roughness: 1, ns: 1.2 } };
  const fabMats = {};
  const fabMat = (type) => {
    const f = FAB[type] || 'jersey';
    if (!fabMats[f]) {
      const o = FAB_OPT[f] || { roughness: 1, ns: 0.8 };
      const r = f === 'knit' || f === 'denim' ? 2 : 2.5; // 옷 UV 1 ≈ 0.3 m → 원단 한 장 ≈ 12~15 cm
      fabMats[f] = new THREE.MeshStandardMaterial({ color: 0xffffff, map: pbr(`fab_${f}_c`, { srgb: true, rep: [r, r] }), normalMap: pbr(`fab_${f}_n`, { rep: [r, r] }),
        normalScale: new THREE.Vector2(o.ns, o.ns), roughnessMap: pbr(`fab_${f}_r`, { rep: [r, r] }), roughness: o.roughness, sheen: 0 });
    }
    return fabMats[f];
  };
  const hangerMat = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.45, metalness: 0.2 });
  const byType = new Map();
  for (const s of GARMENT_SLOTS) { if (!byType.has(s.type)) byType.set(s.type, []); byType.get(s.type).push(s); }
  const col = new THREE.Color();
  for (const [type, list] of byType) {
    for (const [part, mat] of [['cloth', fabMat(type)], ['hanger', hangerMat]]) {
      const g = geo[`G_${type}_${part}`]; if (!g) continue;
      const im = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach((s, i) => { im.setMatrixAt(i, s.o.matrixWorld); if (part === 'cloth') im.setColorAt(i, fabricTone(col.set(s.color))); });
      im.castShadow = part === 'cloth'; im.receiveShadow = true; im.computeBoundingSphere();
      scene.add(im);
    }
  }
  for (const s of GARMENT_SLOTS) s.o.removeFromParent();
}

function buildDecals() {
  scene.updateMatrixWorld(true);
  // 접지 그림자: 가장자리가 부드러운 둥근 사각형
  const shadowTex = canvasTex(128, 128, (x, w, h) => {
    x.filter = 'blur(13px)'; x.fillStyle = '#000';
    x.beginPath(); x.roundRect(26, 26, w - 52, h - 52, 18); x.fill();
  }, { repeat: false });
  // 벽 스캘럽: 위쪽이 밝고 아래로 포물선 모양으로 퍼지며 사라짐
  const washTex = canvasTex(128, 256, (x, w, h) => {
    const img = x.createImageData(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const v = j / h, u = (i / w - 0.5) * 2;
      const spread = 0.18 + v * 0.95, edge = Math.max(0, 1 - Math.abs(u) / spread);
      const a = Math.pow(edge, 1.6) * Math.pow(1 - v, 1.3) * Math.min(1, v * 9) * 255;
      const k = (j * w + i) * 4; img.data[k] = 255; img.data[k + 1] = 236; img.data[k + 2] = 205; img.data[k + 3] = a;
    }
    x.putImageData(img, 0, 0);
  }, { repeat: false });
  const kinds = {
    contact: [new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })],
    wash: [new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0),
      new THREE.MeshBasicMaterial({ map: washTex, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false })],
    can: [new THREE.CylinderGeometry(0.055, 0.055, 0.16, 20).translate(0, -0.08, 0), M.steel],
  };
  for (const [k, list] of Object.entries(DECALS)) {
    if (!list.length) continue;
    const [geo, mat] = kinds[k];
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((o, i) => { im.setMatrixAt(i, o.matrixWorld); o.removeFromParent(); });
    im.computeBoundingSphere(); scene.add(im);
    if (k === 'contact') im.renderOrder = 3; // 구역 바닥 톤(투명) 위에 그리기
    if (k === 'wash') im.renderOrder = 4;
    if (k === 'can') { // 스팟 렌즈 (빛나는 원판)
      const lens = new THREE.InstancedMesh(new THREE.CircleGeometry(0.042, 20).rotateX(Math.PI / 2).translate(0, -0.161, 0), M.led, list.length);
      for (let i = 0; i < list.length; i++) { const m = new THREE.Matrix4(); im.getMatrixAt(i, m); lens.setMatrixAt(i, m); }
      lens.computeBoundingSphere(); scene.add(lens);
    }
  }
}

function makeRack(pal, seed, p) {
  const g = new THREE.Group();
  if (!fixture('Rack', g)) {
    for (const x of [-0.85, 0.85]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.55), M.chrome); p.position.set(x, 0.78, 0); g.add(p);
      box(0.06, 0.03, 0.55, M.chrome, { x, y: 0.015, parent: g });
    }
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.8), M.chrome);
    r.rotation.z = Math.PI / 2; r.position.y = 1.55; g.add(r);
  }
  const types = hangTypes(p), thick = types[0] === 'Puffer' ? 9 : 11;
  for (let i = 0; i < thick; i++) {
    const c = pick(pal, Math.floor((i + seed) / 3)), x = -0.72 + i * 1.44 / (thick - 1);
    if (slot(g, types[(i + seed) % types.length], c, x, 1.55, 0, (Math.random() - 0.5) * 0.12)) continue;
    const h = 0.75 + ((i * 7 + seed) % 5) * 0.06;
    const m = box(0.045, h, 0.5, fabric(c), { x, y: 1.5 - h / 2, parent: g });
    m.rotation.y = (Math.random() - 0.5) * 0.08; m.castShadow = true;
  }
  return g;
}

function makeTable(pal, seed, p) {
  const g = new THREE.Group();
  if (fixture('Table', g)) {
    // 하단 선반: 개어 놓은 옷 3더미
    for (let sx = 0; sx < 3; sx++) {
      const col = pick(pal, sx + seed + 2), ft = foldType(p), hh = ft === 'FoldPants' ? 0.048 : 0.042;
      for (let k = 0; k < 3; k++) slot(g, ft, col, -0.52 + sx * 0.52, 0.175 + k * hh, 0, (Math.random() - 0.5) * 0.05);
    }
  } else {
    box(1.8, 0.05, 1.0, M.wood, { y: 0.78, parent: g, receive: true, uv: 1.2 });
    box(1.7, 0.7, 0.9, M.white, { y: 0.4, parent: g });
  }
  for (let sx = 0; sx < 3; sx++) for (let sz = 0; sz < 2; sz++) {
    const col = pick(pal, sx + sz * 3 + seed), n = 4 + ((sx + sz + seed) % 4);
    for (let k = 0; k < n; k++) {
      const ft = foldType(p), hh = ft === 'FoldPants' ? 0.048 : 0.042;
      const x = -0.56 + sx * 0.56 + (Math.random() - .5) * 0.02, z = -0.22 + sz * 0.44;
      if (slot(g, ft, col, x, 0.805 + k * hh, z, (Math.random() - 0.5) * 0.05)) continue;
      const m = box(0.34, 0.045, 0.3, fabric(col), { x, y: 0.83 + k * 0.047, z, parent: g });
      m.castShadow = true;
    }
  }
  return g;
}

// 실사 마네킹: GLB 를 복제하고 겉감 색만 바꿈 (형상은 공유). 안감·지퍼는 겉감 톤에 맞춤
const THIN_PUFFER = Object.values(PRODUCTS).flat().find((q) => q.id === '2607013428');
const MANNEQUIN_COLORS = ['#cfceca', '#2a2b2e', '#e7a3bd', '#f2f1ec', '#8d6447', '#cfceca', '#b8bab9', '#2a2b2e'];
let realCount = 0;
const realMatCache = new Map();
function realMats(hex) {
  if (realMatCache.has(hex)) return realMatCache.get(hex);
  const c = new THREE.Color(hex), out = {};
  const dark = c.getHSL({}).l < 0.25;
  const tone = (f) => (dark ? c.clone().offsetHSL(0, 0, 0.08 * f) : c.clone().multiplyScalar(f));
  mannequinGLB.traverse((o) => {
    if (!o.isMesh || out[o.material.name]) return;
    const m = o.material.clone();
    if (m.name === 'shell') m.color.copy(c);
    else if (m.name === 'lining') m.color.copy(tone(0.78));
    else if (m.name === 'tape' || m.name === 'coil' || m.name === 'stitch') m.color.copy(tone(0.84));
    else if (m.name === 'slider') m.color.copy(tone(0.92));
    else if (m.name === 'pants') { m.roughness = 0.95; if ('sheen' in m) m.sheen = 0; m.color.set('#34353a'); }
    out[m.name] = m;
  });
  realMatCache.set(hex, out);
  return out;
}
function makeRealMannequin(hex) {
  const g = mannequinGLB.clone(true), mats = realMats(hex);
  g.traverse((o) => { if (o.isMesh) { o.material = mats[o.material.name] ?? o.material; o.castShadow = true; o.receiveShadow = true; } });
  const w = new THREE.Group(); w.add(g); w.userData.dynamic = true; // 병합 제외 (형상 공유 유지)
  return w;
}

function makeMannequin(pal, seed) {
  const g = new THREE.Group();
  const top = fabric(pick(pal, seed)), bottom = fabric(pick(pal, seed + 3));
  const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.12, 40), M.white); pod.position.y = 0.06; g.add(pod);
  for (const x of [-0.1, 0.1]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.06, 0.88, 16), bottom); l.position.set(x, 0.56, 0); l.castShadow = true; g.add(l); }
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.42, 8, 20), top); torso.position.y = 1.26; torso.scale.z = 0.68; torso.castShadow = true; g.add(torso);
  for (const s of [-1, 1]) { const a = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.62, 12), top); a.position.set(s * 0.27, 1.16, 0); a.rotation.z = s * 0.1; g.add(a); }
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.12, 12), M.skin); neck.position.y = 1.66; g.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 16), M.skin); head.position.y = 1.8; head.scale.y = 1.18; g.add(head);
  return g;
}

// 벽면 집기 1칸 (2m, +z를 바라봄)
function makeWallBay(pal, seed, p) {
  const g = new THREE.Group();
  const fx = fixture('Bay', g);
  if (!fx) {
    box(2, 2.7, 0.04, M.white, { y: 1.35, z: -0.23, parent: g });
    box(2, 0.12, 0.5, M.white, { y: 0.06, parent: g });
  }
  // 천장 스팟이 벽을 비추는 빛 무늬(스캘럽) 2개 + 스팟 기구
  for (const sx of [-0.5, 0.5]) {
    decal('wash', g, sx, 2.75, -0.205, 1.25, 2.9);
    decal('can', g, sx, B.ceiling, 0.55, 1, 1);
  }
  for (const y of [1.95, 2.4]) {
    if (!fx) box(1.96, 0.03, 0.42, M.wood, { y, z: -0.02, parent: g, uv: 1.2 });
    for (let s = 0; s < 4; s++) {
      const n = 3 + ((s + seed + y * 10) % 3);
      for (let k = 0; k < n; k++) {
        const c = pick(pal, s + seed + (y > 2 ? 2 : 0));
        if (slot(g, 'FoldTop', c, -0.7 + s * 0.47, y + 0.015 + k * 0.042, -0.02, (Math.random() - 0.5) * 0.05)) continue;
        box(0.32, 0.045, 0.28, fabric(c), { x: -0.7 + s * 0.47, y: y + 0.04 + k * 0.047, z: -0.02, parent: g });
      }
    }
  }
  if (!fx) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.9), M.chrome); r.rotation.z = Math.PI / 2; r.position.set(0, 1.6, -0.05); g.add(r); }
  const wt = hangTypes(p).filter((t) => t !== 'Pants' && t !== 'Dress'), types = wt.length ? wt : ['Shirt'];
  for (let i = 0; i < 12; i++) {
    const c = pick(pal, Math.floor(i / 4) + seed);
    if (slot(g, types[i % types.length], c, -0.8 + i * 0.145, 1.6, -0.05, (Math.random() - 0.5) * 0.1)) continue;
    const h = 0.85 + (i % 3) * 0.05;
    box(0.045, h, 0.42, fabric(c), { x: -0.8 + i * 0.145, y: 1.56 - h / 2, z: -0.02, parent: g });
  }
  return g;
}

// 그룹을 배치하고 회전(0/90°) 기준 충돌 박스를 등록
function place(group, x, z, rotY, fw, fd, cans = 0) {
  decal('contact', group, 0, 0.017, 0, fw + 0.4, fd + 0.4);
  const k = 1 / group.scale.y; // 키즈 마네킹처럼 축소된 그룹도 천장 높이·크기 유지
  for (let i = 0; i < cans; i++) decal('can', group, cans === 1 ? 0 : (i / (cans - 1) - 0.5) * fw * 0.6, B.ceiling * k, 0, k, k);
  group.position.set(x, 0, z);
  group.rotation.y = rotY;
  scene.add(group);
  const swap = Math.abs(Math.sin(rotY)) > 0.5;
  const hw = (swap ? fd : fw) / 2, hd = (swap ? fw : fd) / 2;
  addCollider(x - hw, x + hw, z - hd, z + hd);
}

function signBoard(text, x, y, z, w = 3.4) {
  const tex = textTex(text, { w: 1024, h: 256, font: '800 120px Helvetica Neue, Arial, sans-serif', bg: '#141414', letter: 18 });
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.6 });
  for (const r of [0, Math.PI]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), mat);
    m.position.set(x, y, z + (r ? -0.01 : 0.01)); m.rotation.y = r; scene.add(m);
  }
  for (const s of [-1, 1]) box(0.012, B.ceiling - y - w / 8, 0.012, M.chrome, { x: x + s * w * 0.4, y: (B.ceiling + y + w / 8) / 2, z });
}

// ───────────────────────── zones ─────────────────────────
function buildZone(zone) {
  const { x0, x1, z0, z1, palette: pal } = zone;
  const cx = (x0 + x1) / 2;
  const prods = PRODUCTS[zone.id] ?? [];
  let pi = 0;
  const next = () => (prods.length ? prods[pi++ % prods.length] : null);
  const inAisle = (x, hw) => zone.aisle && x + hw > zone.aisle[0] && x - hw < zone.aisle[1];

  // 바닥 톤
  const fm = new THREE.MeshStandardMaterial({ color: zone.floor, roughness: 0.3, transparent: true, opacity: 0.35 });
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0 - 0.6, z1 - z0 - 1.2), fm);
  fl.rotation.x = -Math.PI / 2; fl.position.set(cx, 0.014, (z0 + z1) / 2 - 0.3); fl.receiveShadow = true; scene.add(fl);

  // 사인 + 조명
  signBoard(`${zone.label}`, cx, 3.55, 1.5);
  for (const z of [7, -3]) {
    const L = new THREE.PointLight(0xfff1e0, 42, 20, 2); L.position.set(cx, B.ceiling - 0.4, z); scene.add(L);
  }
  for (const sx of [-0.3, 0, 0.3]) box(0.16, 0.05, z1 - z0 - 3, M.lightStrip, { x: cx + sx * (x1 - x0), y: B.ceiling - 0.03, z: (z0 + z1) / 2 - 0.5 });

  // 쇼윈도 마네킹
  const nM = Math.max(2, Math.floor((x1 - x0) / 3.6));
  for (let i = 0; i < nM; i++) {
    const x = x0 + (i + 0.5) * (x1 - x0) / nM;
    if (inAisle(x, 0.5)) continue;
    let p = next(), g;
    if (mannequinGLB) {
      p = THIN_PUFFER ?? p;                                   // 입힌 옷 = 씬라이트 후드 재킷
      g = makeRealMannequin(MANNEQUIN_COLORS[realCount++ % MANNEQUIN_COLORS.length]);
      if (zone.id === 'kids') g.scale.setScalar(0.74);        // 키즈 구역은 아동 비율
    } else g = makeMannequin(colorsOf(p, pal), 0);
    hitbox(g, 0.8, 1.9, 0.8, 0.95, p, zone);
    place(g, x, z1 - 1.6, Math.PI * (Math.random() * 0.2 - 0.1), 0.9, 0.9, 1);
  }

  // 그리드 집기
  const margin = 1.6, spacing = 3.1;
  const usable = x1 - x0 - margin * 2;
  const cols = Math.max(1, Math.floor((usable + 1.2) / spacing));
  let n = 0;
  for (let z = z1 - 5.2; z > z0 + 1.6; z -= 3.0) {
    for (let c = 0; c < cols; c++) {
      const x = x0 + margin + (cols === 1 ? usable / 2 : usable * c / (cols - 1));
      const kind = zone.fixtures === 'mixed' ? ((c + Math.round(z)) % 2 ? 'rack' : 'table') : zone.fixtures === 'tables' ? 'table' : 'rack';
      const fw = kind === 'rack' ? 1.9 : 1.9, fd = kind === 'rack' ? 0.62 : 1.1;
      if (inAisle(x, fw / 2 + 0.4)) continue;
      const p = next();
      const cols_ = colorsOf(p, pal);
      const g = kind === 'rack' ? makeRack(cols_, n, p) : makeTable(cols_, n, p);
      if (kind === 'rack') {
        box(0.012, 0.42, 0.012, fixturesGLB ? M.steel : M.chrome, { y: 1.75, parent: g });
        productFrame(g, p, 0.3, 0, 2.18, 0.012);
        productFrame(g, p, 0.3, 0, 2.18, -0.012, Math.PI);
      } else {
        { const f = productFrame(g, p, 0.24, 0, 1.06, 0.06); if (f) f.rotation.x = -0.12; }
        { const f = productFrame(g, p, 0.24, 0, 1.06, -0.06, Math.PI); if (f) f.rotation.x = 0.12; }
      }
      hitbox(g, fw, kind === 'rack' ? 1.3 : 0.6, fd, kind === 'rack' ? 1.0 : 0.95, p, zone);
      place(g, x, z, 0, fw, fd, 2);
      n++;
    }
  }

  // 옆 벽면 집기
  if (zone.wallRail) {
    const left = zone.wallRail === 'left';
    const wx = left ? xL + t + 0.3 : xR - t - 0.3;
    for (let z = z1 - 4; z > z0 + 0.5; z -= 2.05) {
      const p = next();
      const g = makeWallBay(colorsOf(p, pal), Math.round(z), p);
      productFrame(g, p, 0.7, 0, 3.35, -0.2);
      hitbox(g, 2, 1.4, 0.5, 1.3, p, zone);
      place(g, wx, z, left ? Math.PI / 2 : -Math.PI / 2, 2, 0.5);
    }
  }
}
ZONES.forEach((zn) => { garmentScale = zn.id === 'kids' ? 0.74 : 1; buildZone(zn); garmentScale = 1; });

// 후면: 벽면 집기, 계산대, 피팅룸
{
  const pal = ['#e9e7e1', '#1f2b3d', '#c7b5a1', '#7c8873', '#5b6470', '#f2c94c'];
  const backProds = Object.values(PRODUCTS).flat();
  let bi = 0;
  for (let x = xL + 1.6; x < 11; x += 2.05) {
    const zone = ZONES.find((zn) => x >= zn.x0 && x < zn.x1) ?? null;
    const zp = zone ? PRODUCTS[zone.id] : backProds;
    const p = zp[(bi++ * 5) % zp.length];
    const g = makeWallBay(colorsOf(p, pal), Math.round(x), p);
    productFrame(g, p, 0.7, 0, 3.35, -0.2);
    hitbox(g, 2, 1.4, 0.5, 1.3, p, zone);
    place(g, x, zB + t + 0.3, 0, 2, 0.5);
  }
  // 계산대
  box(4.4, 1.0, 0.8, M.white, { x: 0, y: 0.5, z: -10.9, collide: true, cast: true });
  box(4.5, 0.05, 0.9, M.wood, { x: 0, y: 1.02, z: -10.9, uv: 1.2 });
  box(0.3, 0.25, 0.22, M.dark, { x: -1.2, y: 1.17, z: -10.9 });
  signBoard('CASHIER', 0, 3.4, -10.9, 2.4);
  // 피팅룸
  const curtain = new THREE.MeshStandardMaterial({ color: 0x3a3b3f, roughness: 1 });
  const fx0 = 12.4, fx1 = xR - t, fz0 = zB + t, fz1 = -11.6;
  box(fx1 - fx0, 2.5, 0.06, M.white, { x: (fx0 + fx1) / 2, y: 1.25, z: fz1 + 0.3 });
  for (let i = 0; i <= 4; i++) box(0.06, 2.5, fz1 - fz0, M.white, { x: fx0 + (fx1 - fx0) * i / 4, y: 1.25, z: (fz0 + fz1) / 2 });
  for (let i = 0; i < 4; i++) box((fx1 - fx0) / 4 - 0.15, 2.0, 0.03, curtain, { x: fx0 + (fx1 - fx0) * (i + 0.5) / 4, y: 1.2, z: fz1 + 0.36 });
  addCollider(fx0, fx1, fz0, fz1 + 0.4);
  signBoard('FITTING ROOM', (fx0 + fx1) / 2, 3.4, fz1 + 1.0, 2.8);
  for (const x of [-12, 0, 13]) { const L = new THREE.PointLight(0xfff1e0, 35, 14, 2); L.position.set(x, B.ceiling - 0.4, -11.5); scene.add(L); }
  // 입구 앞 웰컴 조명
  const L = new THREE.PointLight(0xfff1e0, 40, 14, 2); L.position.set(0, B.ceiling - 0.4, 11.5); scene.add(L);
}

buildGarmentInstances();
buildDecals();

// ───────────────────────── controls / movement ─────────────────────────
const controls = new PointerLockControls(camera, document.body);
const overlay = document.getElementById('overlay');
const card = document.getElementById('card');
let cardOpen = false;

// 데스크톱: 포인터 잠금 / 모바일: 터치 조작 (가상 조이스틱 + 드래그로 시점)
const touchUI = document.getElementById('touch-ui');
let touchActive = false;
const isActive = () => controls.isLocked || touchActive;
function showPause() {
  if (cardOpen) return;
  document.getElementById('overlay-sub').textContent = '일시정지됨';
  overlay.style.display = 'grid';
}
function engage() {
  if (TOUCH) { touchActive = true; overlay.style.display = 'none'; touchUI.style.display = 'block'; }
  else controls.lock();
}
function disengage() {
  if (TOUCH) { touchActive = false; touchUI.style.display = 'none'; joy.active = false; look.id = null; showPause(); }
  else controls.unlock();
}
overlay.addEventListener('click', engage);
controls.addEventListener('lock', () => { overlay.style.display = 'none'; });
controls.addEventListener('unlock', showPause);
if (TOUCH) document.body.classList.add('touch');

// 걷는 바닥 높이: 단 위 0, 계단은 한 단씩, 그 밖은 -PH
function groundY(x, z) {
  const st = PD.stair, sz1 = PD.z1 + st.run * st.steps;
  if (x > st.x0 && x < st.x1 && z >= PD.z1 && z < sz1) return -st.rise * (Math.floor((z - PD.z1) / st.run) + 1);
  if (x >= PD.x0 && x <= PD.x1 && z >= PD.z0 && z <= PD.z1) return 0;
  return -PD.height;
}
let footY = 0;
function teleport(x, z, yaw = 0) {
  footY = groundY(x, z);
  camera.position.set(x, footY + EYE, z);
  camera.rotation.set(0, yaw, 0);
  vel.set(0, 0, 0);
}
const vel = new THREE.Vector3();
teleport(START.x, START.z, START.yaw);

const keys = {};
addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (cardOpen && (e.code === 'Escape' || e.code === 'KeyE')) { closeCard(); return; }
  if (!isActive()) return;
  if (e.code === 'KeyE') tryInteract();
  if (e.code === 'Digit0') teleport(START.x, START.z, START.yaw);
  const zi = Number(e.key) - 1;
  if (zi >= 0 && zi < ZONES.length) goZone(zi);
});
function goZone(i) {
  if (i < 0) return teleport(START.x, START.z, START.yaw);
  const zn = ZONES[i];
  teleport((zn.x0 + zn.x1) / 2, zn.z1 - 3.3, 0);
}
addEventListener('keyup', (e) => (keys[e.code] = false));
document.addEventListener('mousedown', (e) => { if (controls.isLocked && e.button === 0) tryInteract(); });

const R = 0.32;
function blocked(x, z) {
  if (Math.abs(x) > 80 || z > 90 || z < -60) return true;
  for (const c of colliders) if (x > c.minX - R && x < c.maxX + R && z > c.minZ - R && z < c.maxZ + R) return true;
  return false;
}

const fwd = new THREE.Vector3(), right = new THREE.Vector3(), wish = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
let bob = 0;
// ── 터치 입력 ──
const joy = { active: false, id: null, ox: 0, oy: 0, x: 0, y: 0 };
const look = { id: null, x: 0, y: 0 };
const joyEl = document.getElementById('joy'), knob = document.getElementById('joy-knob');
const JOY_R = 56;
let pitch = 0;
function onTouchStart(e) {
  if (!touchActive) return;
  for (const t of e.changedTouches) {
    if (t.target.closest('button, #prompt')) continue;
    if (t.clientX < innerWidth * 0.45 && !joy.active) {
      Object.assign(joy, { active: true, id: t.identifier, ox: t.clientX, oy: t.clientY, x: 0, y: 0 });
      joyEl.style.left = `${t.clientX - JOY_R}px`; joyEl.style.top = `${t.clientY - JOY_R}px`;
      joyEl.classList.add('on');
    } else if (look.id === null) {
      Object.assign(look, { id: t.identifier, x: t.clientX, y: t.clientY });
    }
  }
  e.preventDefault();
}
function onTouchMove(e) {
  if (!touchActive) return;
  for (const t of e.changedTouches) {
    if (t.identifier === joy.id) {
      let dx = t.clientX - joy.ox, dy = t.clientY - joy.oy;
      const m = Math.hypot(dx, dy);
      if (m > JOY_R) { dx *= JOY_R / m; dy *= JOY_R / m; }
      joy.x = dx / JOY_R; joy.y = dy / JOY_R;
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
    } else if (t.identifier === look.id) {
      const dx = t.clientX - look.x, dy = t.clientY - look.y;
      look.x = t.clientX; look.y = t.clientY;
      camera.rotation.y -= dx * 0.0055;
      pitch = THREE.MathUtils.clamp(camera.rotation.x - dy * 0.0045, -1.3, 1.3);
      camera.rotation.x = pitch;
    }
  }
  e.preventDefault();
}
function onTouchEnd(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === joy.id) {
      Object.assign(joy, { active: false, id: null, x: 0, y: 0 });
      knob.style.transform = ''; joyEl.classList.remove('on');
    }
    if (t.identifier === look.id) look.id = null;
  }
}
canvas.addEventListener('touchstart', onTouchStart, { passive: false });
touchUI.addEventListener('touchstart', onTouchStart, { passive: false });
addEventListener('touchmove', onTouchMove, { passive: false });
addEventListener('touchend', onTouchEnd);
addEventListener('touchcancel', onTouchEnd);
document.getElementById('touch-pause').addEventListener('click', disengage);
{
  const zb = document.getElementById('touch-zones');
  [...ZONES.map((z, i) => [z.label, i]), ['외관', -1]].forEach(([label, i]) => {
    const b = document.createElement('button'); b.textContent = label;
    b.addEventListener('click', () => goZone(i));
    zb.append(b);
  });
}
document.getElementById('prompt').addEventListener('click', () => tryInteract());

function move(dt) {
  if (!isActive()) return;
  const speed = keys.ShiftLeft || keys.ShiftRight ? 6.0 : 3.0;
  camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  right.crossVectors(fwd, UP).normalize();
  wish.set(0, 0, 0);
  if (keys.KeyW || keys.ArrowUp) wish.add(fwd);
  if (keys.KeyS || keys.ArrowDown) wish.sub(fwd);
  if (keys.KeyD || keys.ArrowRight) wish.add(right);
  if (keys.KeyA || keys.ArrowLeft) wish.sub(right);
  if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speed);
  if (joy.active) {
    const m = Math.min(1, Math.hypot(joy.x, joy.y));
    wish.addScaledVector(fwd, -joy.y * 3.6).addScaledVector(right, joy.x * 3.6);
    if (m > 0.95) wish.multiplyScalar(1.5);
  }
  vel.lerp(wish, 1 - Math.exp(-10 * dt));
  const p = camera.position;
  const dx = vel.x * dt, dz = vel.z * dt;
  p.x += dx; if (blocked(p.x, p.z)) { p.x -= dx; vel.x = 0; }
  p.z += dz; if (blocked(p.x, p.z)) { p.z -= dz; vel.z = 0; }
  const sp = Math.hypot(vel.x, vel.z);
  bob += sp * dt * 2.2;
  footY += (groundY(p.x, p.z) - footY) * (1 - Math.exp(-14 * dt)); // 계단을 부드럽게 오르내림
  p.y = footY + EYE + Math.sin(bob * Math.PI) * 0.025 * Math.min(1, sp / 3);
}

// ───────────────────────── interaction / HUD ─────────────────────────
const ray = new THREE.Raycaster(); ray.far = 3.4;
const promptEl = document.getElementById('prompt'), promptText = document.getElementById('prompt-text');
let focused = null;
function updateFocus() {
  focused = null;
  if (isActive()) {
    ray.setFromCamera({ x: 0, y: 0 }, camera);
    const hit = ray.intersectObjects(interactables, false)[0];
    if (hit) focused = hit.object.userData;
  }
  if (focused?.product) { promptEl.style.display = 'block'; promptText.textContent = focused.product.name; }
  else promptEl.style.display = 'none';
}

function tryInteract() { if (focused?.product) openCard(focused.product, focused.zone); }
function openCard(p, zone) {
  cardOpen = true;
  disengage();
  document.getElementById('card-tag').textContent = [zone?.label ?? 'SPAO', p.category].filter(Boolean).join(' · ');
  document.getElementById('card-name').textContent = p.name;
  const won = (v) => `${Number(v).toLocaleString('ko-KR')}원`;
  const priceEl = document.getElementById('card-price');
  priceEl.textContent = '';
  if (!p.price) priceEl.textContent = '가격 정보 없음';
  else {
    if (p.dcRate > 0 && p.orgPrice > p.price) {
      const s = document.createElement('s'); s.textContent = won(p.orgPrice);
      const b = document.createElement('b'); b.textContent = ` ${p.dcRate}% `;
      priceEl.append(s, b);
    }
    priceEl.append(won(p.price));
  }
  document.getElementById('card-sku').textContent = p.code || p.id;
  const chips = document.getElementById('card-colors');
  chips.textContent = '';
  for (const c of (p.colors || []).filter(isHex)) { const i = document.createElement('i'); i.style.background = c; chips.append(i); }
  const img = document.getElementById('card-img');
  img.style.backgroundImage = p.image ? `url("${p.image}")` : '';
  img.textContent = p.image ? '' : '상품 이미지 연결 예정';
  const link = document.getElementById('card-link');
  if (p.url) { link.href = p.url; link.classList.remove('disabled'); } else { link.removeAttribute('href'); link.classList.add('disabled'); }
  card.style.display = 'block';
}
function closeCard() {
  cardOpen = false;
  card.style.display = 'none';
  engage();
}
document.getElementById('card-close').addEventListener('click', closeCard);

const zoneName = document.getElementById('zone-name');
let lastZone = '';
function currentZone(x, z) {
  if (Math.abs(x) < W / 2 && Math.abs(z) < D / 2) {
    const zn = ZONES.find((q) => x >= q.x0 && x < q.x1 && z >= q.z0 && z <= q.z1);
    return zn ? `1F · ${zn.label} ${zn.labelKo}` : '1F · 계산대 / 피팅룸';
  }
  return '외관';
}

if (TOUCH) {
  document.querySelector('#overlay .start').textContent = '터치해서 시작';
  document.querySelector('#overlay .keys').innerHTML =
    '<span>왼쪽 드래그</span><span>이동</span><span>오른쪽 드래그</span><span>둘러보기</span>' +
    '<span>상품 보기 버튼</span><span>상품 앞에서 탭</span><span>상단 버튼</span><span>구역 이동</span>';
  document.getElementById('prompt').querySelector('kbd').textContent = '탭';
}
document.getElementById('help').innerHTML =
  ZONES.map((z, i) => `<b>${i + 1}</b> ${z.label}`).join(' &nbsp; ') + ' &nbsp; <b>0</b> 외관';

// minimap
const mm = document.getElementById('minimap'), mx = mm.getContext('2d');
const MM = { cx: 0, cz: 12, span: 92 };
const toMap = (x, z) => [(x - MM.cx) / MM.span * 400 + 200, (z - MM.cz) / MM.span * 400 + 200];
function drawMinimap() {
  mx.clearRect(0, 0, 400, 400);
  const zoneColors = ['rgba(225,0,31,.35)', 'rgba(255,255,255,.22)', 'rgba(242,201,76,.35)', 'rgba(127,179,213,.35)'];
  ZONES.forEach((z, i) => {
    const [a, b] = toMap(z.x0, z.z0), [c, d] = toMap(z.x1, z.z1);
    mx.fillStyle = zoneColors[i % zoneColors.length]; mx.fillRect(a, b, c - a, d - b);
    mx.fillStyle = 'rgba(255,255,255,.85)'; mx.font = '600 15px sans-serif'; mx.textAlign = 'center';
    mx.fillText(z.label, (a + c) / 2, (b + d) / 2);
  });
  mx.fillStyle = 'rgba(255,255,255,.25)';
  for (const c of colliders) { const [a, b] = toMap(c.minX, c.minZ), [e, f] = toMap(c.maxX, c.maxZ); mx.fillRect(a, b, Math.max(1, e - a), Math.max(1, f - b)); }
  const [px, pz] = toMap(camera.position.x, camera.position.z);
  camera.getWorldDirection(fwd);
  const ang = Math.atan2(fwd.z, fwd.x);
  mx.save(); mx.translate(px, pz); mx.rotate(ang);
  mx.fillStyle = '#ff3b4f'; mx.beginPath(); mx.moveTo(12, 0); mx.lineTo(-7, -7); mx.lineTo(-3, 0); mx.lineTo(-7, 7); mx.closePath(); mx.fill();
  mx.restore();
}

// ───────────────────────── loop ─────────────────────────
// 데스크톱: 전구·간판 빛번짐(블룸)
let composer = null, bloom = null;
if (!TOUCH) {
  const pr = renderer.getPixelRatio();
  const rt = new THREE.WebGLRenderTarget(innerWidth * pr, innerHeight * pr, { samples: 4, type: THREE.HalfFloatType });
  composer = new EffectComposer(renderer, rt); // MSAA 유지 (골강판 계단현상 방지)
  composer.addPass(new RenderPass(scene, camera));
  // (GTAO 는 장면을 한 번 더 그려서 무거움 → 제거. 블룸은 절반 해상도)
  bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.55, 0.45, 0.9); // 전구·간판 빛번짐
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer?.setSize(innerWidth, innerHeight);
});

// 겨울 연출: 크리스마스 장식 + 내리는 눈 (건물 안에는 눈이 안 보이게)
const xmas = buildChristmas(scene, { B, addCollider });
const inBuilding = (x, y, z) => Math.abs(x) < W / 2 + B.overhang && Math.abs(z) < D / 2 + B.overhang && y < H1;
const snow = createSnowfall(scene, { count: TOUCH ? 2500 : 6000, hide: inBuilding });

// ── 경량화 ──
// 1) 정적 메쉬 병합 → 드로우콜 대폭 감소
const mergeInfo = mergeStatic(scene);
// 2) 해가 움직이지 않으니 그림자 지도는 한 번만 그림
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
// 3) 점광원은 있는 곳(실내/실외)의 것만 켬 — 모든 재질이 켜진 광원 수만큼 계산하므로
const pointLights = [];
scene.traverse((o) => { if (o.isPointLight) pointLights.push(o); });
const lightInside = (l) => Math.abs(l.position.x) < W / 2 && Math.abs(l.position.z) < D / 2;
let lightMode = null;
function setLightMode(inside) {
  if (inside === lightMode) return;
  lightMode = inside;
  for (const l of pointLights) l.visible = lightInside(l) === inside;
}
// 두 조명 상태의 셰이더를 미리 컴파일해서 드나들 때 끊김 방지
function prewarm() {
  const p = camera.position.clone(), q = camera.quaternion.clone();
  const draw = () => (composer ? composer.render() : renderer.render(scene, camera));
  camera.position.set(0, 1.6, 8); camera.lookAt(0, 1.6, 0);
  setLightMode(true); scene.environment = envRoom; draw();
  camera.position.copy(p); camera.quaternion.copy(q);
  setLightMode(false); scene.environment = envSky; draw();
}
prewarm();

const clock = new THREE.Clock();
let frame = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  move(dt);
  surroundings?.update(dt);
  xmas.update(clock.elapsedTime);
  snow.points.visible = !inBuilding(camera.position.x, camera.position.y, camera.position.z);
  if (snow.points.visible) snow.update(dt, camera.position);
  updateFocus();
  const zn = currentZone(camera.position.x, camera.position.z);
  if (zn !== lastZone) { zoneName.textContent = zn; lastZone = zn; }
  if (frame++ % 2 === 0) drawMinimap();
  const inside = Math.abs(camera.position.x) < W / 2 && Math.abs(camera.position.z) < D / 2;
  setLightMode(inside);
  scene.environment = inside ? envRoom : envSky;
  scene.environmentIntensity = inside ? 0.32 : 0.5;
  if (bloom) { bloom.strength = inside ? 0.08 : 0.32; bloom.threshold = inside ? 1.2 : 1.0; }
  if (composer) composer.render(); else renderer.render(scene, camera);
});
document.getElementById('loading').remove();

// 디버그용 (콘솔에서 tour.teleport(x, z, yaw))
window.tour = { renderer, mergeInfo, camera, teleport, scene, colliders, openCard, PRODUCTS };
