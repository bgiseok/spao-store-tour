// ─────────────────────────────────────────────────────────────
// 지형: 평평한 마을 바닥 + 둘레를 감싸는 눈 덮인 절벽 계단 (동물의 숲 식 단차)
//   - 촘촘한 격자라서 '둥근 세상' 휨 셰이더가 바닥에도 고르게 적용됨 (건물이 떠 보이지 않음)
//   - heightAt(x, z) 로 나무·소품 높이를 지형에 맞춤
//   - 한 장의 메시 + 정점 색 (눈 / 절벽 지층 / 발자국 길) → 그리기 호출 1번
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';

// ── 결정적 노이즈 (값 노이즈 + fbm) ──
function hash(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z) { return vnoise(x, z) * 0.6 + vnoise(x * 2.1 + 5.3, z * 2.1 - 1.7) * 0.28 + vnoise(x * 4.3 - 2.1, z * 4.3 + 7.7) * 0.12; }
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// ── 마을 평지: 둥근 모서리 사각형 (x -46~46, z -15~52) ──
const PLAY = { cx: 0, cz: 18.5, hx: 46, hz: 33.5, r: 12 };
function playSdf(x, z) {
  const qx = Math.abs(x - PLAY.cx) - PLAY.hx + PLAY.r, qz = Math.abs(z - PLAY.cz) - PLAY.hz + PLAY.r;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - PLAY.r;
}
// 절벽 단: [시작 거리, 높이]
const TIERS = [[0, 2.4], [12, 2.6], [27, 3.2], [46, 4.5]];
const CLIFF_W = 1.7;

/** 평지 경계에서 바깥으로 얼마나 떨어졌나 (구불구불하게) */
export function edgeDist(x, z) {
  const d = playSdf(x, z);
  return d + (fbm(x * 0.05, z * 0.05) - 0.5) * 7 * sstep(-6, 4, d);
}

/** 지형 높이 */
export function heightAt(x, z) {
  const d = edgeDist(x, z);
  if (d < -0.5) return 0;
  let h = 0;
  for (const [e, th] of TIERS) h += th * sstep(e, e + CLIFF_W, d);
  // 단 위는 살짝 몽글몽글
  h += (fbm(x * 0.12 + 3, z * 0.12 - 2) - 0.5) * 0.7 * sstep(CLIFF_W + 1, CLIFF_W + 5, d);
  return h;
}

/** 단 윗면(절벽 면이 아닌 곳)인지 — 나무 심을 자리 */
export function onTerrace(x, z) {
  const d = edgeDist(x, z);
  if (d < 0) return false;
  for (const [e] of TIERS) if (d > e - 0.6 && d < e + CLIFF_W + 0.9) return false;
  return true;
}

// ── 눈 발자국 길 (폴리라인) ──
export const PATHS = [
  [[0, 32], [0, 40], [-6, 45], [-18, 44], [-27, 33], [-29, 27]],   // 광장 앞 → 서쪽 연못
  [[0, 40], [8, 45], [22, 44], [32, 36], [36, 26]],                // 광장 앞 → 동쪽 전망 언덕 아래
  [[-16, 20], [-22, 21], [-26, 24]],                                // 광장 옆 → 연못
];
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
export function pathDist(x, z) {
  let m = 1e9;
  for (const p of PATHS) for (let i = 0; i < p.length - 1; i++) m = Math.min(m, segDist(x, z, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]));
  return m;
}
export const POND = { x: -31, z: 22, r: 6.2 };

export function buildTerrain(scene, snowTex) {
  const X0 = -95, X1 = 95, Z0 = -80, Z1 = 100, S = 1.2;
  const nx = Math.round((X1 - X0) / S), nz = Math.round((Z1 - Z0) / S);
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3), uv = new Float32Array((nx + 1) * (nz + 1) * 2);
  const H = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const k = j * (nx + 1) + i, x = X0 + i * S, z = Z0 + j * S, h = heightAt(x, z);
    H[k] = h; pos.set([x, h, z], k * 3); uv.set([x / 4, z / 4], k * 2);
  }
  const idx = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();

  // 정점 색: 눈(윗면) / 절벽 지층(가파른 면) / 길(발자국)
  const nrm = g.attributes.normal.array, col = new Float32Array(pos.length);
  const snow = new THREE.Color('#ffffff'), rockA = new THREE.Color('#9a7058'), rockB = new THREE.Color('#7a5646'), rockC = new THREE.Color('#b58a6c');
  const lip = new THREE.Color('#eef3fb'), tmp = new THREE.Color(), rock = new THREE.Color();
  for (let k = 0; k < H.length; k++) {
    const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2], ny = nrm[k * 3 + 1];
    // 지층: 높이에 따라 줄무늬 + 약간의 얼룩
    const band = Math.floor(y / 0.55 + (fbm(x * 0.3, z * 0.3) - 0.5) * 1.2);
    rock.copy(band % 3 === 0 ? rockA : band % 3 === 1 ? rockB : rockC).multiplyScalar(0.92 + hash(x, z) * 0.12);
    const steep = 1 - sstep(0.72, 0.9, ny);
    tmp.copy(snow);
    const pd = pathDist(x, z);
    if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 1.4) tmp.lerp(lip, 0.6);
    tmp.lerp(rock, steep);
    col.set([tmp.r, tmp.g, tmp.b], k * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: snowTex, vertexColors: true, roughness: 1 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.userData.dynamic = true; // 병합 제외 (이미 한 장)
  scene.add(mesh);

  // 얼어붙은 연못: 반투명 얼음 + 안쪽 짙은 물빛 + 둘레 눈 둑
  const pond = new THREE.Group(); pond.position.set(POND.x, 0, POND.z); scene.add(pond);
  const ring = (r0, r1, seg = 64, rings = 6) => new THREE.RingGeometry(r0, r1, seg, rings).rotateX(-Math.PI / 2);
  const deep = new THREE.Mesh(new THREE.CircleGeometry(POND.r * 0.7, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7fb2d6, roughness: 0.15 }));
  deep.position.y = 0.012;
  const ice = new THREE.Mesh(ring(POND.r * 0.7, POND.r, 64, 4), new THREE.MeshStandardMaterial({ color: 0xbfe2f5, roughness: 0.12 }));
  ice.position.y = 0.012;
  const sheen = new THREE.Mesh(ring(0.01, POND.r, 64, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.35, depthWrite: false }));
  sheen.position.y = 0.02;
  // 얼음 위 금(크랙) 몇 줄
  const crackM = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2 + 0.4, pts = [];
    let r = 0.6, ang = a;
    for (let s = 0; s < 6; s++) { pts.push(new THREE.Vector3(Math.cos(ang) * r, 0.03, Math.sin(ang) * r)); r += 0.75; ang += (hash(i, s) - 0.5) * 0.5; }
    pond.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), crackM));
  }
  pond.add(deep, ice, sheen);
  for (const m of [deep, ice, sheen]) m.receiveShadow = true;
  pond.userData.dynamic = true;
  for (const p of PATHS) scene.add(pathRibbon(p));
  return { mesh, pond };
}

// ── 눈길: 폴리라인을 따라 놓은 띠 + 가장자리가 부드러운 다져진 눈 텍스처 (지형 격자보다 선명) ──
let pathTex = null;
function makePathTex() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 128, 0);
  grd.addColorStop(0, 'rgba(214,204,192,0)'); grd.addColorStop(0.16, 'rgba(214,204,192,0.75)');
  grd.addColorStop(0.5, 'rgba(206,196,184,0.9)'); grd.addColorStop(0.84, 'rgba(214,204,192,0.75)'); grd.addColorStop(1, 'rgba(214,204,192,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 512);
  // 발자국 (좌우 번갈아)
  for (let i = 0; i < 8; i++) {
    const y = 32 + i * 64, x = i % 2 ? 78 : 50;
    g.fillStyle = 'rgba(160,148,136,0.55)';
    g.beginPath(); g.ellipse(x, y, 9, 16, (i % 2 ? 0.12 : -0.12), 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(x + (i % 2 ? 2 : -2), y - 22, 7, 7, 0, 0, Math.PI * 2); g.fill();
  }
  // 반짝이는 눈 알갱이
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.4})`; g.fillRect(20 + Math.random() * 88, Math.random() * 512, 2, 2); }
  const t = new THREE.CanvasTexture(c); t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function pathRibbon(pts, W = 2.4) {
  pathTex ||= makePathTex();
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  const len = curve.getLength(), n = Math.ceil(len / 0.6);
  const sp = curve.getSpacedPoints(n);
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const a = sp[Math.max(0, i - 1)], b = sp[Math.min(n, i + 1)];
    const tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1, nx = -tz / l, nz = tx / l;
    const w = W * (0.85 + vnoise(i * 0.3, 7.7) * 0.3) / 2;        // 폭이 살짝 들쭉날쭉
    const v = (i / n) * len / 4;                                   // 4m 마다 텍스처 반복 (발자국 8개)
    pos.push(sp[i].x + nx * w, 0.018, sp[i].z + nz * w, sp[i].x - nx * w, 0.018, sp[i].z - nz * w);
    uv.push(0, v, 1, v);
    if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: pathTex, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide }));
  m.receiveShadow = true; m.renderOrder = 1; m.userData.dynamic = true;
  return m;
}
