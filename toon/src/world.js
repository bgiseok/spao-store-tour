// ─────────────────────────────────────────────────────────────
// 크리스마스 마을: 동글동글한 스파오 매장 + 눈 덮인 광장 + 숲
// (단위 m, 매장 정면 = +z, 광장은 z 6~26)
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { T, rbox, shade, at, canvasTex, labelTex, outline, rnd, range, FONT } from './kit.js';

export const BLD = { x0: -10, x1: 10, z0: -8, z1: 6, h: 4.6, top: 8.2, wall: 0.35, door: 1.7 };
const C = {
  snow: 0xf7fbff, snowShade: 0xe3edf8, path: 0xd9cfc4, pathEdge: 0xbcae9f,
  red: 0xe0313f, redDark: 0xb92633, cream: 0xfff3e2, wood: 0xc98c5a, woodDark: 0x8a5a3a,
  pine: 0x2f8f5b, pine2: 0x3aa36a, trunk: 0x7a4b2e, green: 0x2e7d4f,
};
const ZONE_TINT = ['#ffb3c1', '#9cc8f2', '#ffd36e', '#b8e0a8', '#d7b8f0'];

export function buildWorld(scene, { ZONES, PRODUCTS, logo }) {
  const colliders = [];       // 2D 충돌 상자 {minX,maxX,minZ,maxZ}
  const interactables = [];   // 다가가 E 로 볼 수 있는 것
  const glow = [];            // 시간대별 밝기 조절: {mat, base, on}
  const updaters = [];
  const box2 = (minX, maxX, minZ, maxZ) => colliders.push({ minX, maxX, minZ, maxZ });
  const glowMat = (color, base, on) => { const m = new THREE.MeshBasicMaterial({ color }); glow.push({ mat: m, base: new THREE.Color(color), lo: base, hi: on }); return m; };

  // ───────── 바닥: 눈밭 + 광장 + 돌길 ─────────
  const ground = shade(new THREE.Mesh(new THREE.CircleGeometry(160, 64), T(C.snow)), false, true);
  ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const plazaTex = canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#eef3fa'; x.fillRect(0, 0, w, h);
    x.strokeStyle = '#dde6f1'; x.lineWidth = 6;
    for (let i = 0; i <= 8; i++) { x.beginPath(); x.moveTo(i * 64, 0); x.lineTo(i * 64, h); x.stroke(); x.beginPath(); x.moveTo(0, i * 64); x.lineTo(w, i * 64); x.stroke(); }
  });
  plazaTex.wrapS = plazaTex.wrapT = THREE.RepeatWrapping; plazaTex.repeat.set(6, 4);
  const plaza = shade(new THREE.Mesh(new THREE.PlaneGeometry(34, 22), T(0xffffff, { map: plazaTex })), false, true);
  plaza.rotation.x = -Math.PI / 2; plaza.position.set(0, 0.01, 16.5); scene.add(plaza);
  // 돌길 (입구 → 광장 끝)
  const stoneMat = T(C.path), stoneGeo = new THREE.CylinderGeometry(0.42, 0.46, 0.08, 10);
  for (let z = 6.8; z < 30; z += 0.95) for (const x of [-0.95, 0, 0.95]) {
    const s = shade(new THREE.Mesh(stoneGeo, stoneMat), false, true);
    s.position.set(x + range(-0.08, 0.08), 0.04, z + range(-0.1, 0.1)); s.scale.setScalar(range(0.85, 1.05)); scene.add(s);
  }

  // ───────── 매장 ─────────
  buildStore();

  // ───────── 크리스마스 트리 ─────────
  const tree = new THREE.Group(); tree.position.set(-7, 0, 13.5); scene.add(tree);
  at(tree, shade(new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 1.2, 10), T(C.trunk))), 0, 0.6, 0);
  at(tree, rbox(1.6, 0.6, 1.6, 0.25, T(C.red)), 0, 0.3, 0); // 화분
  const tiers = [[2.6, 2.4, 1.6], [2.1, 2.1, 3.0], [1.55, 1.8, 4.2], [1.0, 1.4, 5.2]];
  for (const [r, h, y] of tiers) {
    at(tree, outline(shade(new THREE.Mesh(new THREE.ConeGeometry(r, h, 14), T(C.pine)))), 0, y, 0);
    at(tree, shade(new THREE.Mesh(new THREE.ConeGeometry(r * 0.55, h * 0.42, 14), T(C.snow))), 0, y + h * 0.31, 0);
  }
  // 별
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, rr = i % 2 ? 0.25 : 0.6; i ? starShape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : starShape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(starShape, { depth: 0.18, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06 }), glowMat(0xffd84a, 0.85, 1.25));
  star.position.set(0, 6.45, -0.09); star.userData.dynamic = true; tree.add(star);
  updaters.push((t) => { star.rotation.y = t * 0.8; });
  // 오너먼트 + 전구
  const orn = [], bulbPts = [];
  for (let i = 0; i < 46; i++) {
    const tier = tiers[i % 4], a = range(0, Math.PI * 2), f = range(0.15, 0.85);
    const y = tier[2] - tier[1] / 2 + f * tier[1], r = tier[0] * (1 - f) + 0.08;
    orn.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  const ornCols = [0xe53946, 0xffc94a, 0x4aa3ff, 0xf5f5f5, 0xc04de0];
  orn.forEach(([x, y, z], i) => at(tree, shade(new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), T(ornCols[i % ornCols.length])), true, false), x, y, z));
  for (let i = 0; i < 120; i++) {
    const f = i / 120, y = 0.9 + f * 5.0, r = 2.5 * (1 - f) + 0.15, a = f * Math.PI * 2 * 6;
    bulbPts.push(new THREE.Vector3(tree.position.x + Math.cos(a) * r, y + 0.5, tree.position.z + Math.sin(a) * r));
  }
  const treeLight = new THREE.PointLight(0xffc77a, 0, 16, 1.6); treeLight.position.set(-7, 3.5, 15.5); scene.add(treeLight);
  box2(-8.3, -5.7, 12.2, 14.8);
  // 선물 상자
  for (const [x, z, s, c, rib] of [[-5.6, 14.6, 0.7, 0x4aa3ff, 0xffffff], [-8.4, 15.0, 0.6, 0xffc94a, 0xe53946], [-6.6, 15.6, 0.5, 0xe53946, 0xffd84a], [-8.7, 12.6, 0.55, 0x6cc070, 0xe53946]]) gift(x, z, s, c, rib);

  // ───────── 눈사람 ─────────
  const sm = new THREE.Group(); sm.position.set(6.5, 0, 12.5); sm.rotation.y = -0.5; scene.add(sm);
  const snowM = T(0xffffff);
  [[0.75, 0.65], [0.55, 1.65], [0.42, 2.4]].forEach(([r, y]) => at(sm, outline(shade(new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), snowM))), 0, y, 0));
  const coal = T(0x2a2626);
  for (const x of [-0.14, 0.14]) at(sm, new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), coal), x, 2.5, 0.37);
  for (const y of [1.45, 1.7, 1.95]) at(sm, new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), coal), 0, y, 0.52);
  const nose = at(sm, new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.38, 10), T(0xff8c2b)), 0, 2.4, 0.55); nose.rotation.x = Math.PI / 2;
  const scarf = at(sm, shade(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.11, 8, 20), T(C.red))), 0, 2.07, 0); scarf.rotation.x = Math.PI / 2;
  at(sm, rbox(0.22, 0.5, 0.1, 0.05, T(C.red)), 0.25, 1.85, 0.4).rotation.z = 0.2;
  at(sm, shade(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.4, 16), T(0x2a2626))), 0, 2.9, 0);
  at(sm, shade(new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.05, 16), T(0x2a2626))), 0, 2.72, 0);
  for (const s of [-1, 1]) { const arm = at(sm, shade(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.9, 6), T(C.trunk))), s * 0.75, 1.85, 0); arm.rotation.z = s * -1.0; }
  box2(5.7, 7.3, 11.7, 13.3);

  // ───────── 가로등 (화환 달린) ─────────
  const lampBulbs = [];
  for (const [x, z] of [[-3, 9.5], [3, 9.5], [-3, 19], [3, 19], [-3, 27], [3, 27]]) {
    const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
    at(g, shade(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 3.2, 10), T(0x2f5e4a))), 0, 1.6, 0);
    at(g, rbox(0.5, 0.18, 0.5, 0.06, T(0x2f5e4a)), 0, 3.25, 0);
    lampBulbs.push(at(g, new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), glowMat(0xfff1c4, 0.65, 1.2)), 0, 3.0, 0));
    at(g, rbox(0.6, 0.12, 0.6, 0.05, T(0x2f5e4a)), 0, 2.75, 0);
    const w = at(g, shade(new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.1, 8, 16), T(C.green))), 0, 2.0, x < 0 ? 0.13 : -0.13); w.rotation.y = 0;
    at(g, new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), T(C.red)), 0, 1.75, x < 0 ? 0.2 : -0.2);
    box2(x - 0.25, x + 0.25, z - 0.25, z + 0.25);
  }

  // ───────── 벤치, 지팡이 사탕, 울타리 ─────────
  for (const [x, z, ry] of [[-10.5, 19, Math.PI / 2], [10.5, 19, -Math.PI / 2], [-10.5, 23, Math.PI / 2], [10.5, 23, -Math.PI / 2]]) bench(x, z, ry);
  const caneTex = canvasTex(64, 256, (x, w, h) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = '#e53946'; for (let i = -2; i < 12; i++) { x.beginPath(); x.moveTo(0, i * 28); x.lineTo(w, i * 28 - 30); x.lineTo(w, i * 28 - 16); x.lineTo(0, i * 28 + 14); x.fill(); } });
  const caneMat = T(0xffffff, { map: caneTex });
  for (let z = 8; z < 30; z += 3.2) for (const x of [-2.1, 2.1]) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = x < 0 ? 0 : Math.PI; scene.add(g);
    at(g, shade(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 8), caneMat)), 0, 0.4, 0);
    const hook = at(g, shade(new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.06, 8, 12, Math.PI), caneMat)), 0.14, 0.8, 0);
    hook.rotation.z = 0;
  }
  // 낮은 나무 울타리 (광장 양옆·앞)
  const fenceM = T(0xf2e6d6);
  const fenceRun = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 0.7)), ang = Math.atan2(x1 - x0, z1 - z0);
    for (let i = 0; i <= n; i++) {
      const p = at(scene, rbox(0.16, 0.9, 0.16, 0.06, fenceM), x0 + (x1 - x0) * i / n, 0.45, z0 + (z1 - z0) * i / n);
      at(scene, shade(new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), snowM)), p.position.x, 0.93, p.position.z);
    }
    for (const y of [0.35, 0.68]) { const r = at(scene, rbox(0.08, 0.1, len, 0.03, fenceM), (x0 + x1) / 2, y, (z0 + z1) / 2); r.rotation.y = ang; }
    box2(Math.min(x0, x1) - 0.15, Math.max(x0, x1) + 0.15, Math.min(z0, z1) - 0.15, Math.max(z0, z1) + 0.15);
  };
  fenceRun(-16, 7, -16, 31); fenceRun(16, 7, 16, 31);
  fenceRun(-16, 31, -2.4, 31); fenceRun(2.4, 31, 16, 31);

  // ───────── 숲 + 눈 언덕 ─────────
  const pineG = [new THREE.ConeGeometry(1, 1.5, 10)], snowCap = new THREE.ConeGeometry(0.55, 0.6, 10);
  const pineMats = [T(C.pine), T(C.pine2), T(0x2a7a52)];
  const trunkG = new THREE.CylinderGeometry(0.18, 0.24, 0.8, 8);
  const roundG = new THREE.IcosahedronGeometry(1, 1);
  const placed = [];
  const ok = (x, z) => {
    if (x > -18 && x < 18 && z > -12 && z < 33) return false; // 매장·광장
    if (Math.abs(x) < 3.5 && z > 30) return false;              // 정면 길
    for (const [px, pz] of placed) if ((px - x) ** 2 + (pz - z) ** 2 < 9) return false;
    return true;
  };
  let tries = 0;
  while (placed.length < 150 && tries++ < 4000) {
    const a = range(0, Math.PI * 2), r = range(19, 75), x = Math.cos(a) * r, z = Math.sin(a) * r + 8;
    if (!ok(x, z)) continue;
    placed.push([x, z]);
    const s = range(0.8, 1.6), g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s); scene.add(g);
    at(g, shade(new THREE.Mesh(trunkG, T(C.trunk))), 0, 0.4, 0);
    if (rnd() < 0.72) { // 뾰족 소나무
      const mat = pineMats[Math.floor(rnd() * 3)];
      [[1.5, 1.3], [1.15, 2.2], [0.8, 3.0]].forEach(([w, y]) => {
        const c = at(g, shade(new THREE.Mesh(pineG[0], mat)), 0, y, 0); c.scale.set(w, 1, w);
        const sc = at(g, shade(new THREE.Mesh(snowCap, snowM), true, false), 0, y + 0.42, 0); sc.scale.set(w, 1, w);
      });
    } else { // 둥근 나무
      const b = at(g, shade(new THREE.Mesh(roundG, T(0x3c9a5f))), 0, 1.8, 0); b.scale.set(1.2, 1.1, 1.2);
      const cap = at(g, shade(new THREE.Mesh(roundG, snowM), true, false), 0, 2.35, 0); cap.scale.set(0.95, 0.5, 0.95);
    }
    if (Math.hypot(x, z - 8) < 34) box2(x - 0.4 * s, x + 0.4 * s, z - 0.4 * s, z + 0.4 * s);
  }
  for (let i = 0; i < 14; i++) { // 먼 언덕
    const a = (i / 14) * Math.PI * 2 + range(-0.1, 0.1), r = range(95, 130);
    const h = at(scene, shade(new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), T(C.snowShade)), false, true), Math.cos(a) * r, -range(4, 10), Math.sin(a) * r);
    h.scale.set(range(25, 40), range(14, 24), range(25, 40));
  }
  for (let i = 0; i < 26; i++) { // 광장 가장자리 눈 무더기
    const side = i % 2 ? 1 : -1;
    const m = at(scene, shade(new THREE.Mesh(roundG, snowM), false, true), side * range(13.5, 15.5), 0, range(8, 30));
    m.scale.set(range(0.6, 1.3), range(0.3, 0.55), range(0.6, 1.3));
  }

  // ───────── 전구 (트리·매장·가로등) ─────────
  const bulbSets = [];
  bulbSets.push(bulbs(bulbPts, [0xff4d5e, 0xffd24a, 0x56d67a, 0x58b2ff, 0xffffff, 0xff8ad8], 0.075));
  bulbSets.push(bulbs(storeBulbs(), [0xffcf6e, 0xff4d5e, 0x56d67a, 0x58b2ff], 0.085));

  // 크리스마스 화환 (매장 문 위)
  wreath(0, 4.05, BLD.z1 + 0.2, 0.7);

  // ── 시간대 조명 강도 적용 (0 = 낮, 1 = 밤) ──
  function setLights(f) {
    for (const g of glow) g.mat.color.copy(g.base).multiplyScalar(g.lo + (g.hi - g.lo) * f);
    for (const b of bulbSets) b.setLevel(f);
    treeLight.intensity = 10 * f;
    windowGlow.emissiveIntensity = 0.05 + 0.75 * f;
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
    windowGlow = new THREE.MeshToonMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.32, emissive: 0xffd99a, emissiveIntensity: 0.05, depthWrite: false });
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

  function gift(x, z, s, c, rib) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = range(0, 1.5); scene.add(g);
    at(g, rbox(s, s * 0.85, s, s * 0.08, T(c)), 0, s * 0.425, 0);
    at(g, rbox(s * 1.02, s * 0.87, s * 0.16, 0.02, T(rib)), 0, s * 0.425, 0);
    at(g, rbox(s * 0.16, s * 0.87, s * 1.02, 0.02, T(rib)), 0, s * 0.425, 0);
    for (const sx of [-1, 1]) { const b = at(g, shade(new THREE.Mesh(new THREE.TorusGeometry(s * 0.13, s * 0.05, 6, 12), T(rib))), sx * s * 0.12, s * 0.9, 0); b.rotation.y = Math.PI / 2; b.rotation.x = sx * 0.6; }
  }
  function bench(x, z, ry) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g);
    for (const yy of [0.45]) at(g, rbox(1.8, 0.1, 0.55, 0.04, T(C.wood)), 0, yy, 0);
    at(g, rbox(1.8, 0.4, 0.08, 0.04, T(C.wood)), 0, 0.78, -0.25);
    for (const lx of [-0.75, 0.75]) at(g, rbox(0.1, 0.45, 0.5, 0.03, T(0x3b3b3b)), lx, 0.22, 0);
    at(g, rbox(1.7, 0.1, 0.45, 0.05, T(C.snow)), 0, 0.53, 0.02);
    const dx = Math.abs(Math.sin(ry)) > 0.5 ? 0.35 : 1.0, dz = Math.abs(Math.sin(ry)) > 0.5 ? 1.0 : 0.35;
    box2(x - dx, x + dx, z - dz, z + dz);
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
