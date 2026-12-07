// ─────────────────────────────────────────────────────────────
// 크리스마스 마을: 동글동글한 스파오 매장 + 눈 덮인 광장 + 숲
// (단위 m, 매장 정면 = +z, 광장은 z 6~26)
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { T, rbox, shade, at, canvasTex, labelTex, outline, rnd, range, FONT, dotTex } from './kit.js';

export const BLD = { x0: -10, x1: 10, z0: -8, z1: 6, h: 4.6, top: 8.2, wall: 0.35, door: 1.7 };
const C = {
  snow: 0xf7fbff, snowShade: 0xe3edf8, path: 0xd9cfc4, pathEdge: 0xbcae9f,
  red: 0xe0313f, redDark: 0xb92633, cream: 0xfff3e2, wood: 0xc98c5a, woodDark: 0x8a5a3a,
  pine: 0x2f8f5b, pine2: 0x3aa36a, trunk: 0x7a4b2e, green: 0x2e7d4f,
};
const ZONE_TINT = ['#ffb3c1', '#9cc8f2', '#ffd36e', '#b8e0a8', '#d7b8f0'];

export function buildWorld(scene, { ZONES, PRODUCTS, logo, village }) {
  const colliders = [];       // 2D 충돌 상자 {minX,maxX,minZ,maxZ}
  const interactables = [];   // 다가가 E 로 볼 수 있는 것
  const glow = [];            // 시간대별 밝기 조절: {mat, base, on}
  const updaters = [];
  const box2 = (minX, maxX, minZ, maxZ) => colliders.push({ minX, maxX, minZ, maxZ });
  // 저녁 불빛 웅덩이: 바닥에 깔리는 따뜻한 빛 (실제 광원 대신 가볍게)
  const pools = [], poolTex = dotTex(0.05);
  const pool = (x, z, r, color = 0xffc77a, sx = 1, sz = 1, peak = 0.6) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 32), new THREE.MeshBasicMaterial({ map: poolTex, color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.035, z); m.scale.set(sx, sz, 1); m.renderOrder = 2;
    scene.add(m); pools.push({ m, peak });
  };
  const glowMat = (color, base, on) => { const m = new THREE.MeshBasicMaterial({ color }); glow.push({ mat: m, base: new THREE.Color(color), lo: base, hi: on }); return m; };

  // ───────── 소품 (blender/build_village.py → village.glb) ─────────
  const TEX = makePropTextures();
  const MAT_CACHE = new Map();
  function softMat(src) {
    if (MAT_CACHE.has(src)) return MAT_CACHE.get(src);
    const n = src.name;
    let m;
    if (n === 'lampGlass') m = glowMat(0xfff1c8, 0.8, 1.35);
    else if (n === 'starGlow') m = glowMat(0xffd84a, 0.95, 1.4);
    else m = new THREE.MeshStandardMaterial({ color: src.color.clone(), map: TEX[n] || null, roughness: /coal|gold|gift|ribbon/.test(n) ? 0.55 : 0.95, metalness: 0 });
    MAT_CACHE.set(src, m);
    return m;
  }
  function prop(name, x, z, ry = 0, s = 1, parent = scene, y = 0) {
    const src = village.scene.getObjectByName(name);
    const o = src.clone(true);
    o.position.set(x, y, z); o.rotation.set(0, ry, 0); o.scale.setScalar(s);
    o.traverse((m) => { if (m.isMesh) { m.material = softMat(m.material); m.castShadow = true; m.receiveShadow = true; } });
    parent.add(o);
    return o;
  }

  // ───────── 바닥: 눈밭 + 자갈 광장 + 디딤돌 길 ─────────
  const ground = shade(new THREE.Mesh(new THREE.CircleGeometry(160, 64), new THREE.MeshStandardMaterial({ color: 0xffffff, map: TEX.groundSnow, roughness: 1 })), false, true);
  ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const plaza = shade(new THREE.Mesh(new THREE.PlaneGeometry(32, 24), new THREE.MeshStandardMaterial({ color: 0xffffff, map: TEX.cobble, roughness: 1 })), false, true);
  plaza.rotation.x = -Math.PI / 2; plaza.position.set(0, 0.01, 18); scene.add(plaza);
  for (let z = 6.9; z < 34; z += 0.9) for (const x of [-0.85, 0.05, 0.9]) {
    if (rnd() < 0.12) continue;
    prop('Stone' + 'ABC'[Math.floor(rnd() * 3)], x + range(-0.1, 0.1), z + range(-0.12, 0.12), range(0, 6.28), range(0.85, 1.05)).position.y = 0.0;
  }

  // ───────── 매장 ─────────
  buildStore();

  // ───────── 크리스마스 트리 (Blender 모델) ─────────
  const TX = -7.2, TZ = 13.5;
  prop('XmasTree', TX, TZ, 0.3);
  const star = prop('Star', TX, TZ, 0, 1, scene, 6.45);
  star.userData.dynamic = true;
  updaters.push((t) => { star.rotation.y = t * 0.8; });
  // 나무 겉면 반지름 (Blender 층 정보와 맞춤)
  const TIERS = [[2.5, 2.0, 1.1], [2.1, 1.8, 2.25], [1.7, 1.6, 3.25], [1.25, 1.45, 4.15], [0.8, 1.2, 4.95]];
  const treeR = (y) => { let r = 0; for (const [tr, th, tz] of TIERS) if (y >= tz && y <= tz + th) r = Math.max(r, tr * (1 - (y - tz) / th)); return r; };
  const ornCols = [0xe53946, 0xffc94a, 0x4aa3ff, 0xf5f5f5, 0xc04de0];
  const ornGeo = new THREE.SphereGeometry(0.15, 16, 12);
  for (let i = 0; i < 44; i++) {
    const y = range(1.3, 5.6), a = range(0, Math.PI * 2), r = treeR(y) * 0.92 + 0.05;
    const o = shade(new THREE.Mesh(ornGeo, new THREE.MeshStandardMaterial({ color: ornCols[i % ornCols.length], roughness: 0.3, metalness: 0.1 })), true, false);
    o.position.set(TX + Math.cos(a) * r, y - 0.12, TZ + Math.sin(a) * r); scene.add(o);
  }
  const bulbPts = [];
  for (let i = 0; i < 130; i++) {
    const f = i / 130, y = 1.2 + f * 4.7, a = f * Math.PI * 2 * 6.5, r = treeR(y) * 0.95 + 0.06;
    bulbPts.push(new THREE.Vector3(TX + Math.cos(a) * r, y - 0.05, TZ + Math.sin(a) * r));
  }
  const treeLight = new THREE.PointLight(0xffc77a, 0, 16, 1.6); treeLight.position.set(TX, 3.5, TZ + 2); scene.add(treeLight);
  box2(TX - 1.3, TX + 1.3, TZ - 1.3, TZ + 1.3);
  pool(TX, TZ, 5, 0xffb8a0, 1, 1, 0.5);
  [['GiftA', TX + 1.5, TZ + 1.1, 0.4], ['GiftB', TX - 1.4, TZ + 1.4, -0.3], ['GiftC', TX + 0.4, TZ + 1.9, 0.9], ['GiftD', TX - 1.7, TZ - 0.6, 0.2], ['GiftB', TX + 1.9, TZ + 0.2, 1.2]].forEach(([n, x, z, r]) => prop(n, x, z, r));

  // ───────── 눈사람 ─────────
  prop('Snowman', 6.5, 12.5, -0.5);
  box2(5.7, 7.3, 11.7, 13.3);

  // ───────── 가로등 (화환 달린) ─────────
  for (const [x, z] of [[-2.9, 10], [2.9, 10], [-2.9, 20], [2.9, 20], [-2.9, 30], [2.9, 30]]) {
    prop('Lamp', x, z, 0);
    pool(x, z, 3.2, 0xffc57a, 1, 1, 0.55);
    box2(x - 0.25, x + 0.25, z - 0.25, z + 0.25);
  }

  // ───────── 벤치, 지팡이 사탕, 울타리, 덤불 ─────────
  for (const [x, z, ry] of [[-10.5, 19, Math.PI / 2], [10.5, 19, -Math.PI / 2], [-10.5, 24, Math.PI / 2], [10.5, 24, -Math.PI / 2]]) {
    prop('Bench', x, z, ry);
    box2(x - 0.4, x + 0.4, z - 1.0, z + 1.0);
  }
  for (const z of [8.2, 15, 25]) for (const x of [-1.9, 1.9]) prop('CandyCane', x, z, x < 0 ? Math.PI : 0);
  const fenceRun = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 1.6)), ang = Math.atan2(z1 - z0, x1 - x0);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      prop('Fence', x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, -ang, len / n / 1.6);
    }
    box2(Math.min(x0, x1) - 0.15, Math.max(x0, x1) + 0.15, Math.min(z0, z1) - 0.15, Math.max(z0, z1) + 0.15);
  };
  fenceRun(-16, 7, -16, 32); fenceRun(16, 7, 16, 32);
  fenceRun(-16, 32, -2.6, 32); fenceRun(2.6, 32, 16, 32);
  for (let i = 0; i < 16; i++) { const side = i % 2 ? 1 : -1; prop('Bush', side * range(13.2, 15.2), range(8, 30), range(0, 6.28), range(0.8, 1.3)); }
  for (let i = 0; i < 10; i++) { const side = i % 2 ? 1 : -1; const m = prop('SnowMound', side * range(12.5, 15.5), range(8, 31), range(0, 6.28), 1); m.scale.set(range(0.7, 1.4), range(0.6, 1.0), range(0.7, 1.4)); }

  // ───────── 숲 + 먼 언덕 ─────────
  const placed = [];
  const ok = (x, z) => {
    if (x > -18 && x < 18 && z > -12 && z < 34) return false; // 매장·광장
    if (Math.abs(x) < 3.5 && z > 30) return false;              // 정면 길
    for (const [px, pz] of placed) if ((px - x) ** 2 + (pz - z) ** 2 < 9) return false;
    return true;
  };
  let tries = 0;
  while (placed.length < 170 && tries++ < 5000) {
    const a = range(0, Math.PI * 2), r = range(19, 80), x = Math.cos(a) * r, z = Math.sin(a) * r + 8;
    if (!ok(x, z)) continue;
    placed.push([x, z]);
    const near = Math.hypot(x, z - 10) < 30, s = range(0.85, 1.5), k = rnd();
    prop(k < 0.18 ? 'RoundTree' : near ? (k < 0.6 ? 'PineA' : 'PineB') : 'PineLow', x, z, range(0, 6.28), s);
    if (Math.hypot(x, z - 8) < 34) box2(x - 0.45 * s, x + 0.45 * s, z - 0.45 * s, z + 0.45 * s);
  }
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + range(-0.1, 0.1), r = range(95, 130);
    const h = at(scene, shade(new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.MeshStandardMaterial({ color: 0xe8eef8, map: TEX.groundSnow, roughness: 1 })), false, true), Math.cos(a) * r, -range(4, 10), Math.sin(a) * r);
    h.scale.set(range(25, 40), range(14, 24), range(25, 40));
  }

  // ───────── 전구 (트리·매장·가로등) ─────────
  const bulbSets = [];
  bulbSets.push(bulbs(bulbPts, [0xff4d5e, 0xffd24a, 0x56d67a, 0x58b2ff, 0xffffff, 0xff8ad8], 0.075));
  bulbSets.push(bulbs(storeBulbs(), [0xffcf6e, 0xff4d5e, 0x56d67a, 0x58b2ff], 0.085));

  // 매장 창문 앞 불빛
  for (const x of [-5.7, 0, 5.7]) pool(x, BLD.z1 + 1.6, 3.4, 0xffd59a, 1.2, 0.7, 0.6);
  // 크리스마스 화환 (매장 문 위)
  wreath(0, 4.05, BLD.z1 + 0.2, 0.7);

  // ── 시간대 조명 강도 적용 (0 = 낮, 1 = 밤) ──
  function setLights(f) {
    for (const g of glow) g.mat.color.copy(g.base).multiplyScalar(g.lo + (g.hi - g.lo) * f);
    for (const b of bulbSets) b.setLevel(f);
    treeLight.intensity = 10 * f;
    windowGlow.emissiveIntensity = 0.05 + 1.1 * f;
    for (const p of pools) p.m.material.opacity = p.peak * f;
  }

  return {
    colliders, interactables, setLights, roof,
    update(t) { for (const u of updaters) u(t); for (const b of bulbSets) b.update(t); },
    insideStore: (x, z) => x > BLD.x0 && x < BLD.x1 && z > BLD.z0 && z < BLD.z1,
  };

  // ─────────────────────────── 매장 ───────────────────────────
  var windowGlow, roof; // setLights·main 에서 사용 (호이스팅)
  function buildStore() {
    const { x0, x1, z0, z1, h, top, wall: t, door } = BLD;
    const W = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const S = new THREE.Group(); scene.add(S);
    // 지붕·윗단·간판·천장: 매장 안에 있을 땐 숨겨서 위에서 내려다봄 (병합 제외)
    roof = new THREE.Group(); roof.userData.dynamic = true; scene.add(roof);
    // 외벽 아랫단: 크림색 + 벽돌 무늬
    const brick = canvasTex(256, 256, (x, w, hh) => {
      x.fillStyle = '#fff1df'; x.fillRect(0, 0, w, hh);
      x.strokeStyle = '#f0dcc4'; x.lineWidth = 5;
      for (let r = 0; r < 8; r++) { x.beginPath(); x.moveTo(0, r * 32); x.lineTo(w, r * 32); x.stroke(); for (let c = 0; c < 4; c++) { const xx = c * 64 + (r % 2) * 32; x.beginPath(); x.moveTo(xx, r * 32); x.lineTo(xx, r * 32 + 32); x.stroke(); } }
    });
    brick.wrapS = brick.wrapT = THREE.RepeatWrapping; brick.repeat.set(5, 1.6);
    const outerM = T(0xffffff, { map: brick });
    const innerM = T(0xfff8ee);
    // 뒤·옆 벽
    at(S, rbox(W, h, t, 0.1, outerM), cx, h / 2, z0 + t / 2);
    at(S, rbox(t, h, D, 0.1, outerM), x0 + t / 2, h / 2, cz);
    at(S, rbox(t, h, D, 0.1, outerM), x1 - t / 2, h / 2, cz);
    box2(x0, x1, z0, z0 + t); box2(x0, x0 + t, z0, z1); box2(x1 - t, x1, z0, z1);
    // 정면: 문 양옆 벽기둥 + 큰 창
    const winX0 = 2.6, winX1 = 8.8;
    for (const s of [-1, 1]) {
      at(S, rbox(winX0 - door, h, t, 0.08, outerM), s * (door + winX0) / 2, h / 2, z1 - t / 2);
      at(S, rbox(x1 - winX1, h, t, 0.08, outerM), s * (winX1 + x1) / 2, h / 2, z1 - t / 2);
      at(S, rbox(winX1 - winX0, 0.7, t, 0.08, outerM), s * (winX0 + winX1) / 2, 0.35, z1 - t / 2);    // 창 아래
      at(S, rbox(winX1 - winX0, h - 3.5, t, 0.08, outerM), s * (winX0 + winX1) / 2, (3.5 + h) / 2, z1 - t / 2); // 창 위
      box2(s < 0 ? -x1 : door, s < 0 ? -door : x1, z1 - t, z1);
    }
    at(S, rbox(door * 2, h - 3.1, t, 0.08, outerM), 0, (3.1 + h) / 2, z1 - t / 2); // 문 위
    // 유리 (저녁에 은은히 빛남)
    windowGlow = new THREE.MeshStandardMaterial({ roughness: 0.2, color: 0xbfe6ff, transparent: true, opacity: 0.32, emissive: 0xffd99a, emissiveIntensity: 0.05, depthWrite: false });
    for (const s of [-1, 1]) {
      const g = new THREE.Mesh(new THREE.PlaneGeometry(winX1 - winX0, 2.8), windowGlow);
      g.position.set(s * (winX0 + winX1) / 2, 2.1, z1 - 0.05); S.add(g);
      const frame = T(0xffffff);
      for (const xx of [winX0, (winX0 + winX1) / 2, winX1]) at(S, rbox(0.14, 2.9, 0.18, 0.05, frame), s * xx, 2.1, z1 + 0.02);
      for (const yy of [0.7, 3.5]) at(S, rbox(winX1 - winX0 + 0.14, 0.14, 0.2, 0.05, frame), s * (winX0 + winX1) / 2, yy, z1 + 0.02);
      // 줄무늬 차양
      const aw = canvasTex(256, 64, (x, w, hh) => { for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#ffffff' : '#e0313f'; x.fillRect(i * 32, 0, 32, hh); } });
      const awn = shade(new THREE.Mesh(new THREE.BoxGeometry(winX1 - winX0 + 0.4, 0.08, 1.1), T(0xffffff, { map: aw })));
      awn.position.set(s * (winX0 + winX1) / 2, 3.85, z1 + 0.5); awn.rotation.x = 0.35; S.add(awn);
      const sn = at(S, rbox(winX1 - winX0 + 0.3, 0.12, 0.9, 0.06, T(C.snow)), s * (winX0 + winX1) / 2, 3.95, z1 + 0.47); sn.rotation.x = 0.35;
      // 문 옆 작은 트리 화분
      const pot = new THREE.Group(); pot.position.set(s * 2.15, 0, z1 + 0.7); S.add(pot);
      at(pot, rbox(0.7, 0.5, 0.7, 0.12, T(C.woodDark)), 0, 0.25, 0);
      at(pot, shade(new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.3, 10), T(C.pine))), 0, 1.15, 0);
      at(pot, shade(new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.4, 10), T(C.snow))), 0, 1.65, 0);
      box2(s * 2.15 - 0.4, s * 2.15 + 0.4, z1 + 0.3, z1 + 1.1);
    }
    // 문틀 + 매트
    const df = T(0xffffff);
    for (const s of [-1, 1]) at(S, rbox(0.22, 3.2, 0.3, 0.06, df), s * door, 1.6, z1 + 0.02);
    at(S, rbox(door * 2 + 0.22, 0.22, 0.3, 0.06, df), 0, 3.15, z1 + 0.02);
    at(S, rbox(2.6, 0.04, 1.2, 0.02, T(C.red)), 0, 0.02, z1 + 0.8).receiveShadow = true;

    // 빨간 상자(윗단) — 세로 골 무늬
    const rib = canvasTex(256, 64, (x, w, hh) => { x.fillStyle = '#e0313f'; x.fillRect(0, 0, w, hh); x.fillStyle = '#c82836'; for (let i = 0; i < 16; i++) x.fillRect(i * 16 + 10, 0, 4, hh); });
    rib.wrapS = THREE.RepeatWrapping; rib.repeat.set(6, 1);
    const redBox = at(roof, rbox(W + 0.8, top - h, D + 0.8, 0.45, T(0xffffff, { map: rib })), cx, (h + top) / 2, cz);
    // 지붕 눈 (흘러내린 듯한 방울)
    at(roof, rbox(W + 1.0, 0.45, D + 1.0, 0.22, T(C.snow)), cx, top + 0.12, cz);
    for (let i = 0; i < 26; i++) {
      const x = x0 - 0.3 + (i + 0.5) * (W + 0.6) / 26;
      const d = at(roof, shade(new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), T(C.snow)), true, false), x, top - 0.08, z1 + 0.42);
      d.scale.set(0.42, range(0.25, 0.5), 0.2);
    }
    // 로고 간판 (흰 둥근 판 + SPAO 로고)
    const signTex = canvasTex(1024, 360, (x, w, hh) => {
      x.fillStyle = '#ffffff'; x.beginPath(); x.roundRect(8, 8, w - 16, hh - 16, 150); x.fill();
      x.lineWidth = 14; x.strokeStyle = '#ffd0d4'; x.stroke();
      if (logo) { const lw = 640, lh = lw * 0.3; x.drawImage(logo, (w - lw) / 2, (hh - lh) / 2, lw, lh); }
      else { x.fillStyle = '#da0e2b'; x.font = `220px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('SPAO', w / 2, hh / 2); }
    });
    const sign = at(roof, rbox(6.4, 2.25, 0.3, 0.6, T(0xffffff)), 0, (h + top) / 2 + 0.05, z1 + 0.45);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(6.3, 2.2), new THREE.MeshBasicMaterial({ map: signTex, transparent: true }));
    face.position.z = 0.16; sign.add(face);
    // 작은 리본 장식 (간판 양옆)
    for (const s of [-1, 1]) bow(s * 4.1, (h + top) / 2 + 0.8, z1 + 0.5, 0.55, roof);

    // ── 실내 ──
    const floorTex = canvasTex(512, 512, (x, w, hh) => {
      x.fillStyle = '#e8c39a'; x.fillRect(0, 0, w, hh);
      for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#e2b98d' : '#ecc8a2'; x.fillRect(0, i * 64, w, 60); }
      x.fillStyle = '#c9a07a'; for (let i = 0; i < 8; i++) x.fillRect(((i * 197) % 512), i * 64, 4, 60);
    });
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(4, 3);
    const floor = shade(new THREE.Mesh(new THREE.PlaneGeometry(W - 0.2, D - 0.2), T(0xffffff, { map: floorTex })), false, true);
    floor.rotation.x = -Math.PI / 2; floor.position.set(cx, 0.02, cz); S.add(floor);
    // 안쪽 벽면 + 하단 몰딩
    at(S, new THREE.Mesh(new THREE.PlaneGeometry(W - 2 * t, h), innerM), cx, h / 2, z0 + t + 0.01);
    const lw = at(S, new THREE.Mesh(new THREE.PlaneGeometry(D - 2 * t, h), innerM), x0 + t + 0.01, h / 2, cz); lw.rotation.y = Math.PI / 2;
    const rw = at(S, new THREE.Mesh(new THREE.PlaneGeometry(D - 2 * t, h), innerM), x1 - t - 0.01, h / 2, cz); rw.rotation.y = -Math.PI / 2;
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), T(0xfffaf2)); ceil.rotation.x = Math.PI / 2; ceil.position.set(cx, h - 0.02, cz); roof.add(ceil);
    // 천장 동그란 조명
    for (let i = 0; i < 3; i++) for (const z of [-4, 1.5]) {
      const lx = x0 + W * (i + 0.5) / 3;
      at(roof, new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.1, 20), new THREE.MeshBasicMaterial({ color: 0xfff6dc })), lx, h - 0.08, z);
    }
    for (const lx of [-5, 5]) { const L = new THREE.PointLight(0xfff1dc, 14, 15, 1.4); L.position.set(lx, h - 0.6, -1); scene.add(L); }

    // ── 구역 (config 의 ZONES 개수만큼 균등 분할 → 구역 추가 시 자동 배치) ──
    const n = ZONES.length, zw = (W - 2 * t) / n;
    ZONES.forEach((zone, zi) => {
      const zx0 = x0 + t + zi * zw, zcx = zx0 + zw / 2;
      const tint = zone.toonColor || ZONE_TINT[zi % ZONE_TINT.length];
      // 러그
      const rug = at(S, rbox(zw - 0.8, 0.04, D - 4.2, 0.02, T(new THREE.Color(tint).lerp(new THREE.Color('#ffffff'), 0.45))), zcx, 0.04, cz - 0.2);
      rug.castShadow = false;
      // 매달린 구역 간판
      const st = labelTex(zone.label, { bg: tint, fg: '#ffffff', size: 100 });
      const signB = at(S, rbox(2.6, 0.8, 0.12, 0.3, T(tint)), zcx, h - 0.85, cz + 1.5);
      const sf = new THREE.Mesh(new THREE.PlaneGeometry(2.55, 0.78), new THREE.MeshBasicMaterial({ map: st, transparent: true }));
      sf.position.z = 0.07; signB.add(sf);
      const sb = sf.clone(); sb.rotation.y = Math.PI; sb.position.z = -0.07; signB.add(sb);
      for (const s of [-1, 1]) at(S, new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.7, 4), T(0x888888)), zcx + s * 1.1, h - 0.3, cz + 1.5);

      // 상품 자리: 뒷벽 2줄 + 가운데 테이블 4 + (양끝 구역은) 옆벽
      const items = PRODUCTS[zone.id] || [];
      const slots = [];
      const cols = Math.max(1, Math.floor((zw - 0.5) / 1.12));
      for (const y of [2.75, 1.45]) for (let c = 0; c < cols; c++) slots.push({ x: zx0 + (zw - (cols - 1) * 1.12) / 2 + c * 1.12, y, z: z0 + t + 0.08, ry: 0, s: 1 });
      // 테이블
      const tb = new THREE.Group(); tb.position.set(zcx, 0, -0.6); S.add(tb);
      at(tb, rbox(2.6, 0.12, 1.5, 0.05, T(C.wood)), 0, 0.85, 0);
      for (const [lx, lz] of [[-1.15, -0.6], [1.15, -0.6], [-1.15, 0.6], [1.15, 0.6]]) at(tb, rbox(0.12, 0.8, 0.12, 0.04, T(C.woodDark)), lx, 0.4, lz);
      box2(zcx - 1.35, zcx + 1.35, -1.4, 0.2);
      for (const [lx, lz, ry] of [[-0.6, 0.28, 0], [0.6, 0.28, 0], [-0.6, -0.28, Math.PI], [0.6, -0.28, Math.PI]]) slots.push({ x: zcx + lx, y: 1.37, z: -0.6 + lz, ry, s: 0.62, stand: true });
      // 접힌 옷 더미
      items.slice(0, 6).forEach((p, i) => {
        const col = p.colors?.[0] || zone.palette?.[i % zone.palette.length] || '#cccccc';
        const xx = -1.05 + (i % 3) * 1.05, zz = i < 3 ? 0.55 : -0.55;
        for (let k = 0; k < 3; k++) at(tb, rbox(0.42, 0.09, 0.32, 0.03, T(col)), xx, 0.96 + k * 0.095, zz).rotation.y = range(-0.08, 0.08);
      });
      if (zi === 0 || zi === n - 1) {
        const wx = zi === 0 ? x0 + t + 0.08 : x1 - t - 0.08, ry = zi === 0 ? Math.PI / 2 : -Math.PI / 2;
        for (const y of [2.75, 1.45]) for (const z of [-4.6, -3.4]) slots.push({ x: wx, y, z, ry, s: 1 });
      }
      items.slice(0, slots.length).forEach((p, i) => productBoard(p, zone, slots[i], tint));
    });

    // 점원 자리 표시용 계산대 (입구 오른쪽 안)
    const counter = new THREE.Group(); counter.position.set(6.8, 0, 3.6); S.add(counter);
    at(counter, rbox(2.4, 1.0, 0.8, 0.12, T(C.red)), 0, 0.5, 0);
    at(counter, rbox(2.5, 0.1, 0.9, 0.04, T(C.wood)), 0, 1.03, 0);
    at(counter, rbox(0.4, 0.3, 0.3, 0.05, T(0x444444)), 0.6, 1.23, 0);
    box2(5.55, 8.05, 3.15, 4.05);
    roof.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  }

  function productBoard(p, zone, slot, tint) {
    const g = new THREE.Group();
    g.position.set(slot.x, slot.y, slot.z); g.rotation.y = slot.ry; g.scale.setScalar(slot.s);
    g.userData = { product: p, zone };
    const frame = rbox(0.98, 1.22, 0.08, 0.1, T(tint));
    frame.position.z = 0.04; g.add(frame);
    const img = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.86 * 1.2 > 1.0 ? 0.98 : 0.86 * 1.2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    img.position.set(0, 0.06, 0.085); g.add(img);
    if (p.image) new THREE.TextureLoader().load(p.image.startsWith('http') ? p.image : '../' + p.image, (tx) => { tx.colorSpace = THREE.SRGBColorSpace; img.material.map = tx; img.material.needsUpdate = true; });
    const price = (p.price || 0).toLocaleString('ko-KR') + '원';
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.17), new THREE.MeshBasicMaterial({ map: labelTex(price, { bg: '#ffffff', fg: '#e0313f', size: 92, w: 512, h: 124, radius: 60 }), transparent: true }));
    tag.position.set(0, -0.6, 0.09); g.add(tag);
    if (slot.stand) { const st = rbox(0.1, 0.5, 0.1, 0.03, T(C.woodDark)); st.position.set(0, -0.75, -0.02); g.add(st); }
    scene.add(g);
    interactables.push(g);
  }

  function bow(x, y, z, s, parent = scene) {
    const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
    for (const sx of [-1, 1]) { const l = at(g, shade(new THREE.Mesh(new THREE.TorusGeometry(s * 0.3, s * 0.1, 8, 14), T(0x2e9d5b))), sx * s * 0.3, 0, 0); l.scale.y = 0.7; }
    at(g, new THREE.Mesh(new THREE.SphereGeometry(s * 0.14, 10, 8), T(0x2e9d5b)), 0, 0, 0.05);
  }
  function wreath(x, y, z, r) {
    const g = new THREE.Group(); g.position.set(x, y, z); scene.add(g);
    at(g, outline(shade(new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.28, 10, 24), T(C.green))), 1.04), 0, 0, 0);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; at(g, new THREE.Mesh(new THREE.SphereGeometry(r * 0.1, 8, 6), T(i % 2 ? 0xe53946 : 0xffc94a)), Math.cos(a) * r, Math.sin(a) * r, r * 0.22); }
    const b = new THREE.Group(); b.position.set(0, -r, r * 0.25); g.add(b);
    for (const sx of [-1, 1]) { const l = at(b, shade(new THREE.Mesh(new THREE.TorusGeometry(r * 0.22, r * 0.08, 8, 14), T(C.red))), sx * r * 0.22, 0, 0); l.scale.y = 0.7; }
  }
  // 매장 지붕선 + 차양 아래 처진 전구줄
  function storeBulbs() {
    const pts = [], { x0, x1, z1, h } = BLD;
    const swag = (a, b, sag, n) => { for (let i = 0; i <= n; i++) { const f = i / n; pts.push(new THREE.Vector3(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f - Math.sin(f * Math.PI) * sag, a.z + (b.z - a.z) * f)); } };
    const y = h + 0.02, z = z1 + 0.45;
    for (let x = x0 - 0.4; x < x1 + 0.4 - 1e-3; x += 2.6) swag(new THREE.Vector3(x, y, z), new THREE.Vector3(Math.min(x + 2.6, x1 + 0.4), y, z), 0.35, 9);
    for (const s of [-1, 1]) for (let zz = BLD.z0 - 0.4; zz < z1 + 0.4 - 1e-3; zz += 2.8) swag(new THREE.Vector3(s * (x1 + 0.45), y, zz), new THREE.Vector3(s * (x1 + 0.45), y, Math.min(zz + 2.8, z1 + 0.4)), 0.35, 9);
    return pts;
  }
  // 전구: 알맹이 + 빛무리(가산 혼합) 두 겹. setLevel 로 밤낮 밝기
  function bulbs(points, colors, size) {
    const n = points.length;
    const core = new THREE.InstancedMesh(new THREE.SphereGeometry(size, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
    const halo = new THREE.InstancedMesh(new THREE.SphereGeometry(size * 2.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }), n);
    const o = new THREE.Object3D(), base = [], tmp = new THREE.Color(), phase = [];
    points.forEach((p, i) => {
      o.position.copy(p); o.updateMatrix(); core.setMatrixAt(i, o.matrix); halo.setMatrixAt(i, o.matrix);
      const c = new THREE.Color(colors[i % colors.length]); base.push(c); core.setColorAt(i, c); halo.setColorAt(i, c); phase.push(rnd() * 10);
    });
    scene.add(core, halo);
    let level = 0;
    return {
      setLevel(f) { level = f; halo.material.opacity = 0.06 + 0.3 * f; },
      update(t) {
        for (let i = 0; i < n; i++) {
          const tw = 0.6 + 0.4 * Math.max(0, Math.sin(t * 2.4 + phase[i]));
          core.setColorAt(i, tmp.copy(base[i]).multiplyScalar(0.55 + 0.45 * (level * tw + (1 - level))));
          halo.setColorAt(i, tmp.copy(base[i]).multiplyScalar(tw));
        }
        core.instanceColor.needsUpdate = halo.instanceColor.needsUpdate = true;
      },
    };
  }
}

// ───────── 소품·바닥 질감 (밝은 회색 = 원래 색 그대로, 어두운 곳 = 살짝 진하게) ─────────
function makePropTextures() {
  const rep = (t, x, y) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(x, y); return t; };
  const noise = (x, w, h, n, lo, hi, len = 4, lw = 1.5) => {
    for (let i = 0; i < n; i++) {
      const v = lo + Math.random() * (hi - lo) | 0; x.strokeStyle = `rgb(${v},${v},${v})`; x.lineWidth = lw;
      const px = Math.random() * w, py = Math.random() * h, a = Math.random() * Math.PI * 2, l = len * (0.5 + Math.random());
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
    }
  };
  const snow = canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) { const cx = Math.random() * w, cy = Math.random() * h; const g = x.createRadialGradient(cx, cy, 0, cx, cy, 40 + Math.random() * 40); g.addColorStop(0, 'rgba(214,226,245,0.35)'); g.addColorStop(1, 'rgba(214,226,245,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); }
    for (let i = 0; i < 160; i++) { x.fillStyle = 'rgba(255,255,255,1)'; x.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); }
  });
  const groundSnow = rep(snow.clone(), 60, 60); groundSnow.needsUpdate = true;
  const pine = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#e8e8e8'; x.fillRect(0, 0, w, h); noise(x, w, h, 2200, 170, 255, 7, 2); });
  const bark = canvasTex(128, 256, (x, w, h) => { x.fillStyle = '#e0e0e0'; x.fillRect(0, 0, w, h); for (let i = 0; i < 60; i++) { const v = 160 + Math.random() * 60 | 0; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(Math.random() * w, 0, 2 + Math.random() * 3, h); } });
  const wood = canvasTex(256, 64, (x, w, h) => { x.fillStyle = '#ececec'; x.fillRect(0, 0, w, h); x.strokeStyle = 'rgba(150,150,150,.5)'; for (let i = 0; i < 14; i++) { x.lineWidth = 1 + Math.random() * 1.5; x.beginPath(); const y = Math.random() * h; x.moveTo(0, y); x.bezierCurveTo(w * 0.3, y + 6, w * 0.6, y - 6, w, y + 2); x.stroke(); } });
  const stone = canvasTex(128, 128, (x, w, h) => { x.fillStyle = '#eeeeee'; x.fillRect(0, 0, w, h); for (let i = 0; i < 500; i++) { const v = 190 + Math.random() * 65 | 0; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); } });
  // 광장: 따뜻한 회색 자갈 + 눈가루
  const cobble = rep(canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#d9d2c8'; x.fillRect(0, 0, w, h);
    const n = 8, cw = w / n;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const ox = (r % 2) * cw / 2;
      const v = 232 + Math.random() * 18 | 0;
      x.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
      x.beginPath(); x.roundRect(c * cw + ox + 4 - (ox && c === n - 1 ? 0 : 0), r * cw + 4, cw - 8, cw - 8, 18); x.fill();
      if (ox && c === 0) { x.beginPath(); x.roundRect(-cw / 2 + 4, r * cw + 4, cw - 8, cw - 8, 18); x.fill(); }
    }
    for (let i = 0; i < 26; i++) { const cx = Math.random() * w, cy = Math.random() * h; const g = x.createRadialGradient(cx, cy, 0, cx, cy, 50 + Math.random() * 60); g.addColorStop(0, 'rgba(255,255,255,0.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); }
  }), 5, 4);
  return { snow, groundSnow, pine, pineDeep: pine, leaf: pine, bark, wood, woodDark: wood, stone, cobble };
}
