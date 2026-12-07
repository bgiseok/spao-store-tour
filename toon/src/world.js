// ─────────────────────────────────────────────────────────────
// 크리스마스 마을: 동글동글한 스파오 매장 + 눈 덮인 광장 + 숲
// (단위 m, 매장 정면 = +z, 광장은 z 6~26)
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { T, rbox, shade, at, canvasTex, labelTex, outline, rnd, range, FONT, dotTex } from './kit.js';
import { buildTerrain, heightAt, onTerrace, edgeDist, pathDist, POND } from './terrain.js';

export const BLD = { x0: -10, x1: 10, z0: -8, z1: 6, h: 4.6, top: 8.2, wall: 0.35, door: 1.7 };
const C = {
  snow: 0xf7fbff, snowShade: 0xe3edf8, path: 0xd9cfc4, pathEdge: 0xbcae9f,
  red: 0xe0313f, redDark: 0xb92633, cream: 0xfff3e2, wood: 0xc98c5a, woodDark: 0x8a5a3a,
  pine: 0x2f8f5b, pine2: 0x3aa36a, trunk: 0x7a4b2e, green: 0x2e7d4f,
};
const ZONE_TINT = ['#ffb3c1', '#9cc8f2', '#ffd36e', '#b8e0a8', '#d7b8f0'];

export function buildWorld(scene, { ZONES, PRODUCTS, logo, village, store, outfits }) {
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
  // 지형: 촘촘한 격자 + 둘레 절벽 단 (terrain.js) — 휨 셰이더가 고르게 먹도록
  const snowTile = TEX.snow.clone(); snowTile.wrapS = snowTile.wrapT = THREE.RepeatWrapping; snowTile.needsUpdate = true;
  buildTerrain(scene, snowTile);
  const plaza = shade(new THREE.Mesh(new THREE.PlaneGeometry(32, 24, 32, 24), new THREE.MeshStandardMaterial({ color: 0xffffff, map: TEX.cobble, roughness: 1 })), false, true);
  plaza.rotation.x = -Math.PI / 2; plaza.position.set(0, 0.01, 18); scene.add(plaza);
  for (let z = 6.9; z < 34; z += 0.9) for (const x of [-0.85, 0.05, 0.9]) {
    if (rnd() < 0.12) continue;
    prop('Stone' + 'ABC'[Math.floor(rnd() * 3)], x + range(-0.1, 0.1), z + range(-0.12, 0.12), range(0, 6.28), range(0.85, 1.05)).position.y = 0.0;
  }

  // ───────── 매장 ─────────
  buildStore();
  if (outfits) puffers();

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

  // ───────── 숲: 절벽 단 위 + 마을 가장자리 (지형 높이에 맞춤) ─────────
  const placed = [];
  const free = (x, z, gap) => { for (const [px, pz, pg] of placed) if ((px - x) ** 2 + (pz - z) ** 2 < (gap + pg) ** 2) return false; return true; };
  const inVillage = (x, z) => edgeDist(x, z) < -0.3;
  const blocked = (x, z) =>
    (x > -18 && x < 18 && z > -12 && z < 34) ||                // 매장·광장
    pathDist(x, z) < 2.6 ||                                     // 발자국 길
    Math.hypot(x - POND.x, z - POND.z) < POND.r + 2.2;          // 연못
  let tries = 0;
  while (placed.length < 260 && tries++ < 9000) {
    const x = range(-88, 88), z = range(-70, 85);
    if (Math.hypot(x, (z - 12) * 0.9) > 88) continue;
    if (blocked(x, z)) continue;
    const vil = inVillage(x, z);
    if (vil && edgeDist(x, z) < -9) continue;                   // 마을 안쪽은 가장자리 띠에만
    if (!vil && !onTerrace(x, z)) continue;                     // 절벽 면에는 안 심음
    const s = range(0.85, 1.45), gap = 1.3 * s;
    if (!free(x, z, gap)) continue;
    placed.push([x, z, gap]);
    const far = Math.hypot(x, z - 10) > 55, k = rnd();
    const kind = k < 0.16 ? 'RoundTree' : far ? (k < 0.6 ? 'PineLow' : 'PineBm') : (k < 0.6 ? 'PineAm' : 'PineBm');
    prop(kind, x, z, range(0, 6.28), s, scene, heightAt(x, z) - 0.05);
    if (vil) box2(x - 0.45 * s, x + 0.45 * s, z - 0.45 * s, z + 0.45 * s);
  }
  // 절벽 단 위 눈 더미·바위
  for (let i = 0, n = 0; i < 400 && n < 50; i++) {
    const x = range(-80, 80), z = range(-60, 80);
    if (inVillage(x, z) || !onTerrace(x, z)) continue;
    n++;
    const m = prop(rnd() < 0.5 ? 'SnowMound' : 'Stone' + 'ABC'[Math.floor(rnd() * 3)], x, z, range(0, 6.28), rnd() < 0.5 ? range(1.2, 2.2) : range(2, 3.5), scene, heightAt(x, z) - 0.1);
    m.scale.y *= range(0.6, 1);
  }
  // 연못 둘레: 바위 + 눈 더미 + 작은 소나무
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * Math.PI * 2 + range(-0.1, 0.1), r = POND.r + range(0.3, 0.9);
    const x = POND.x + Math.cos(a) * r, z = POND.z + Math.sin(a) * r;
    if (pathDist(x, z) < 1.4) continue;
    if (i % 3 === 0) { const m = prop('SnowMound', x, z, range(0, 6.28), range(0.7, 1.1)); m.scale.y *= 0.6; }
    else prop('Stone' + 'ABC'[i % 3], x, z, range(0, 6.28), range(1.4, 2.4));
  }
  for (const [dx, dz] of [[-8, -3], [-7.5, 4], [5, -7.5], [-3, 8.5]]) {
    const x = POND.x + dx, z = POND.z + dz; prop('PineA', x, z, range(0, 6), range(0.9, 1.2)); box2(x - 0.5, x + 0.5, z - 0.5, z + 0.5);
  }
  // 길가 가로등 (저녁 불빛)
  for (const [x, z] of [[-1.8, 38], [-12, 45.2], [-24, 39], [10, 45.6], [28, 40]]) {
    prop('Lamp', x, z, 0); pool(x, z, 3, 0xffc57a, 1, 1, 0.5); box2(x - 0.25, x + 0.25, z - 0.25, z + 0.25);
  }

  // ───────── 전구 (트리·매장·가로등) ─────────
  const bulbSets = [];
  bulbSets.push(bulbs(bulbPts, [0xff4d5e, 0xffd24a, 0x56d67a, 0x58b2ff, 0xffffff, 0xff8ad8], 0.075));
  bulbSets.push(bulbs(storeBulbs(), [0xffcf6e, 0xff4d5e, 0x56d67a, 0x58b2ff], 0.085, roof));

  // 매장 창문 앞 불빛
  for (const x of [-5.7, 0, 5.7]) pool(x, BLD.z1 + 1.6, 3.4, 0xffd59a, 1.2, 0.7, 0.6);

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
    // 건물 외관·지붕은 Blender 모델 (blender/build_store.py → store.glb)
    const brick = canvasTex(256, 256, (x, w, hh) => {
      x.fillStyle = '#fff3e4'; x.fillRect(0, 0, w, hh);
      x.strokeStyle = '#ecd6bc'; x.lineWidth = 5;
      for (let r = 0; r < 8; r++) { x.beginPath(); x.moveTo(0, r * 32); x.lineTo(w, r * 32); x.stroke(); for (let c = 0; c < 4; c++) { const xx = c * 64 + (r % 2) * 32; x.beginPath(); x.moveTo(xx, r * 32); x.lineTo(xx, r * 32 + 32); x.stroke(); } }
    });
    brick.wrapS = brick.wrapT = THREE.RepeatWrapping;
    const SM = new Map();
    const storeMat = (src) => {
      if (SM.has(src)) return SM.get(src);
      const n = src.name; let m;
      if (n === 'brick') m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: brick, roughness: 0.95 });
      else if (n === 'ceilLamp') m = new THREE.MeshBasicMaterial({ color: 0xfff6dc });
      else if (n === 'ice') m = new THREE.MeshStandardMaterial({ color: 0xe4f4ff, roughness: 0.25, transparent: true, opacity: 0.85 });
      else m = softMat(src);
      SM.set(src, m); return m;
    };
    const place = (name, parent, shadow) => {
      const o = store.scene.getObjectByName(name).clone(true);
      o.traverse((m) => { if (m.isMesh) { m.material = storeMat(m.material); m.castShadow = shadow; m.receiveShadow = true; } });
      parent.add(o); return o;
    };
    place('StoreShell', S, true);
    place('StoreRoof', roof, false);
    place('StoreFront', roof, true);
    // 충돌: 벽 + 문 옆 화분
    box2(x0, x1, z0, z0 + t); box2(x0, x0 + t, z0, z1); box2(x1 - t, x1, z0, z1);
    for (const s of [-1, 1]) {
      box2(s < 0 ? -x1 : door, s < 0 ? -door : x1, z1 - t, z1 + 0.35);
      box2(s * 2.15 - 0.42, s * 2.15 + 0.42, z1 + 0.33, z1 + 1.17);
    }
    // 유리 (저녁에 은은히 빛남)
    const winX0 = 2.6, winX1 = 8.8;
    windowGlow = new THREE.MeshStandardMaterial({ roughness: 0.2, color: 0xbfe6ff, transparent: true, opacity: 0.32, emissive: 0xffd99a, emissiveIntensity: 0.05, depthWrite: false });
    for (const s of [-1, 1]) {
      const g = new THREE.Mesh(new THREE.PlaneGeometry(winX1 - winX0, 2.8), windowGlow);
      g.position.set(s * (winX0 + winX1) / 2, 2.1, z1 - 0.12); roof.add(g);
    }
    // 간판 로고 (Blender 간판판 흰 면 위에 붙임)
    const signTex = canvasTex(1024, 360, (x, w, hh) => {
      if (logo) { const lw = 640, lh = lw * 0.3; x.drawImage(logo, (w - lw) / 2, (hh - lh) / 2, lw, lh); }
      else { x.fillStyle = '#da0e2b'; x.font = `220px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('SPAO', w / 2, hh / 2); }
    });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 2.1), new THREE.MeshBasicMaterial({ map: signTex, transparent: true }));
    face.position.set(0, (h + top) / 2 + 0.05, z1 + 0.4 + 0.34); roof.add(face);

    // ── 실내 ──
    const floorTex = canvasTex(512, 512, (x, w, hh) => {
      x.fillStyle = '#e8c39a'; x.fillRect(0, 0, w, hh);
      for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#e2b98d' : '#ecc8a2'; x.fillRect(0, i * 64, w, 60); }
      x.fillStyle = '#c9a07a'; for (let i = 0; i < 8; i++) x.fillRect(((i * 197) % 512), i * 64, 4, 60);
    });
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(4, 3);
    const floor = shade(new THREE.Mesh(new THREE.PlaneGeometry(W - 0.2, D - 0.2), T(0xffffff, { map: floorTex })), false, true);
    floor.rotation.x = -Math.PI / 2; floor.position.set(cx, 0.02, cz); S.add(floor);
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

  // ─────────── 대표 상품 3D 모형: 푸퍼 3종 (blender/build_outfits.py → outfits.glb) ───────────
  // 창가 안쪽에 마네킹으로 세워 광장에서도 보이게. 다가가서 E 로 상품 카드.
  function puffers() {
    const find = (id) => Object.values(PRODUCTS).flat().find((p) => p.id === id);
    const zoneOf = (id) => ZONES.find((z) => z.id === id) || ZONES[0];
    // 랭킹 수집 데이터에 없는 대표 상품 (스파오몰 2026-12-07 기준)
    const PASTEL = { id: '2607014715', name: '파스텔 푸퍼', category: '아우터', price: 66900, orgPrice: 69900, dcRate: 4, colors: ['#FFFFFF', '#111111', '#E36C9D', '#8D5C33'], image: 'assets/products/2607014715.webp', url: 'https://www.spao.com/i/item?itemNo=2607014715&lowerVendNo=LV26000002' };
    const BASIC = { id: '2607013429', name: '베이직 푸퍼', category: '아우터', price: 66900, orgPrice: 69900, dcRate: 4, colors: ['#FFFFFF', '#B8BAB9', '#111111', '#8D5C33'], image: 'assets/products/2607013429.webp', url: 'https://www.spao.com/i/item?itemNo=2607013429&lowerVendNo=LV26000002' };
    const THIN = find('2607013428');
    const LINEUP = [
      // [모델, 겉감 색(상품 사진 기준), x, z, 회전, 상품, 구역]
      ['PufferThin', '#cfcdc6', -7.75, 4.55, 0.25, THIN, 'women'],
      ['PufferPastel', '#e6c8c6', -4.9, 4.65, -0.1, PASTEL, 'women'],
      ['PufferBasic', '#b4b6b8', -3.3, 4.4, -0.3, BASIC, 'men'],
      ['PufferThin', '#d9a9b4', 3.55, 4.6, 0.2, THIN, 'women'],
      ['PufferPastel', '#f2ede1', 4.95, 4.75, -0.1, PASTEL, 'women'],
    ];
    // 베이직 푸퍼의 멜란지(희끗희끗한 혼방) 원단 느낌
    const MELANGE = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h); for (let i = 0; i < 5000; i++) { const v = 205 + Math.random() * 50 | 0; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1); } });
    MELANGE.wrapS = MELANGE.wrapT = THREE.RepeatWrapping; MELANGE.repeat.set(3, 3);
    const look = {
      PufferThin: (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.5, sheen: 0.35, sheenRoughness: 0.4, sheenColor: new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.5) }),
      PufferPastel: (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.4, clearcoat: 0.45, clearcoatRoughness: 0.3, sheen: 0.3, sheenRoughness: 0.5 }),
      PufferBasic: (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.88, map: MELANGE, sheen: 0.45, sheenRoughness: 0.7, sheenColor: new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.35) }),
    };
    for (const [name, col, x, z, ry, product, zid] of LINEUP) {
      const src = outfits.scene.getObjectByName(name);
      if (!src) continue;
      const o = src.clone(true);
      const shell = look[name](col);
      const c = new THREE.Color(col);
      const tone = (f) => c.clone().multiplyScalar(f);
      const std = (color, rough = 0.9, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
      const M = {
        shell,
        stitch: std(tone(0.8)),
        tape: std(tone(0.86)),
        zip: std(tone(0.82), 0.45, { metalness: 0.25 }),  // 같은 색 플라스틱 지퍼
        cuff: new THREE.MeshPhysicalMaterial({ color: tone(0.86), roughness: 0.95, sheen: 0.5, sheenRoughness: 0.6 }),
        lining: std(tone(0.78), 0.6, { side: THREE.DoubleSide }),
        cord: std(0xf6f4f0), toggle: std(0x2a2a2a, 0.5), patch: std(0xf7f7f7, 0.7), logo: std(0xda0e2b, 0.6),
        brass: std(0xd4b06a, 0.35, { metalness: 0.9 }),
        form: T(0xf3e6d4), pole: T(0x6e4a30), base: T(C.wood),
      };
      o.traverse((m) => {
        if (!m.isMesh) return;
        m.material = M[m.material.name] || m.material;
        m.castShadow = true; m.receiveShadow = true;
      });
      o.position.set(x, 0.02, z); o.rotation.y = ry; o.scale.setScalar(1.05);
      if (product) { o.userData = { product, zone: zoneOf(zid) }; interactables.push(o); }
      scene.add(o);
      box2(x - 0.42, x + 0.42, z - 0.42, z + 0.42);
    }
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
  function bulbs(points, colors, size, parent = scene) {
    const n = points.length;
    const core = new THREE.InstancedMesh(new THREE.SphereGeometry(size, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
    const halo = new THREE.InstancedMesh(new THREE.SphereGeometry(size * 2.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }), n);
    const o = new THREE.Object3D(), base = [], tmp = new THREE.Color(), phase = [];
    points.forEach((p, i) => {
      o.position.copy(p); o.updateMatrix(); core.setMatrixAt(i, o.matrix); halo.setMatrixAt(i, o.matrix);
      const c = new THREE.Color(colors[i % colors.length]); base.push(c); core.setColorAt(i, c); halo.setColorAt(i, c); phase.push(rnd() * 10);
    });
    parent.add(core, halo);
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
