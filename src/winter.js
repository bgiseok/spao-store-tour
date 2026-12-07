// ─────────────────────────────────────────────────────────────
// 겨울 저녁 / 크리스마스 연출
//  - addSnowCover: 위를 향한 면에 눈이 쌓인 것처럼 (셰이더 패치)
//  - createSnowfall: 카메라 주변으로 내리는 눈
//  - buildChristmas: 대형 트리, 전구 장식, 리스, 눈사람, 선물상자, 연말 문구
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';

// ── 눈 쌓임 ────────────────────────────────────────
const patched = new WeakSet();
export function addSnowCover(mat, amount = 1) {
  if (!mat || patched.has(mat) || !mat.isMeshStandardMaterial) return;
  patched.add(mat);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSnow = { value: amount };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSnowN;\nvarying vec3 vSnowP;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvSnowN = normalize(mat3(modelMatrix) * objectNormal);')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSnowP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vSnowN;
varying vec3 vSnowP;
uniform float uSnow;
float snowHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float snowNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(snowHash(i), snowHash(i + vec2(1, 0)), f.x), mix(snowHash(i + vec2(0, 1)), snowHash(i + vec2(1, 1)), f.x), f.y);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float snowN = snowNoise(vSnowP.xz * 1.7) * 0.6 + snowNoise(vSnowP.xz * 7.0) * 0.4;
float snowAmt = smoothstep(0.45, 0.85, vSnowN.y) * smoothstep(0.25, 0.65, snowN + uSnow - 0.55) * min(uSnow, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.93, 0.98), snowAmt);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.75, snowAmt);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.0, snowAmt);');
  };
  mat.customProgramCacheKey = () => `snow-${amount}`;
  mat.needsUpdate = true;
}

// ── 내리는 눈 ──────────────────────────────────────
export function createSnowfall(scene, { count = 6000, area = 70, height = 26, hide = () => false } = {}) {
  const tex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const pos = new Float32Array(count * 3), vel = new Float32Array(count), ph = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * area;
    pos[i * 3 + 1] = Math.random() * height - 2;
    pos[i * 3 + 2] = (Math.random() - 0.5) * area;
    vel[i] = 0.7 + Math.random() * 0.9;
    ph[i] = Math.random() * 100;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ size: 0.09, map: tex, transparent: true, depthWrite: false, opacity: 0.95, color: 0xffffff });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  let t = 0;
  return {
    points: pts,
    update(dt, cam) {
      t += dt;
      const half = area / 2;
      for (let i = 0; i < count; i++) {
        const k = i * 3;
        pos[k + 1] -= vel[i] * dt;
        pos[k] += Math.sin(t * 0.6 + ph[i]) * 0.25 * dt + 0.15 * dt;
        pos[k + 2] += Math.cos(t * 0.5 + ph[i]) * 0.2 * dt;
        let x = pos[k] - cam.x, z = pos[k + 2] - cam.z;
        if (x > half) pos[k] -= area; else if (x < -half) pos[k] += area;
        if (z > half) pos[k + 2] -= area; else if (z < -half) pos[k + 2] += area;
        if (pos[k + 1] < cam.y - 4 || hide(pos[k], pos[k + 1], pos[k + 2])) {
          pos[k + 1] = cam.y + height - 4 + Math.random() * 2;
          pos[k] = cam.x + (Math.random() - 0.5) * area;
          pos[k + 2] = cam.z + (Math.random() - 0.5) * area;
        }
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

// ── 크리스마스 장식 ─────────────────────────────────
function bulbs(scene, points, colors, size = 0.05, intensity = 1.6) {
  const geo = new THREE.SphereGeometry(size, 8, 6);
  const mat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: intensity, roughness: 0.4 });
  const im = new THREE.InstancedMesh(geo, mat, points.length);
  const o = new THREE.Object3D(), base = [];
  points.forEach((p, i) => {
    o.position.copy(p); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
    const c = new THREE.Color(colors[i % colors.length]);
    base.push(c); im.setColorAt(i, c);
  });
  // emissive 를 인스턴스 색으로 쓰기
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\n totalEmissiveRadiance *= vColor;\n#endif');
  };
  scene.add(im);
  const phase = points.map(() => Math.random() * 10);
  const tmp = new THREE.Color();
  return {
    update(t) {
      for (let i = 0; i < base.length; i++) {
        const f = 0.55 + 0.45 * Math.max(0, Math.sin(t * 2.2 + phase[i]));
        im.setColorAt(i, tmp.copy(base[i]).multiplyScalar(f));
      }
      im.instanceColor.needsUpdate = true;
    },
  };
}

// 두 점 사이 처진 전구줄
function swag(a, b, sag, step) {
  const pts = [], n = Math.max(2, Math.round(a.distanceTo(b) / step));
  for (let i = 0; i <= n; i++) {
    const f = i / n, p = a.clone().lerp(b, f);
    p.y -= Math.sin(Math.PI * f) * sag;
    pts.push(p);
  }
  return pts;
}

function textPlane(text, w, h, { font = '700 120px "Helvetica Neue", Arial, sans-serif', color = '#ffffff', glow = 1.2 } = {}) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = Math.round(2048 * h / w);
  const x = c.getContext('2d');
  x.fillStyle = color; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.shadowColor = color; x.shadowBlur = 18;
  x.fillText(text, c.width / 2, c.height / 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ map: t, transparent: true, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: glow, depthWrite: false }));
}

export function buildChristmas(scene, { B, addCollider }) {
  const updaters = [];
  const W = B.width, D = B.depth, zF = D / 2, OV = B.overhang;
  const WARM = ['#ffb04a', '#ffc46e', '#ff9e3d'];
  const MULTI = ['#ff3b3b', '#ffd45c', '#4fd16b', '#5ab4ff', '#ffffff', '#ff8ad8'];

  // 1. 대형 크리스마스 트리 (광장 왼쪽)
  const TX = -12.5, TZ = 17.6, TH = 8.5;
  const tree = new THREE.Group();
  const needle = new THREE.MeshStandardMaterial({ color: 0x1f4a2c, roughness: 0.9 });
  const needle2 = new THREE.MeshStandardMaterial({ color: 0x2a5e37, roughness: 0.9 });
  for (let i = 0; i < 7; i++) {
    const r = 2.5 * (1 - i / 8), y = 0.9 + i * 1.0;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, 2.0, 28, 1, true), i % 2 ? needle : needle2);
    cone.position.y = y + 1.0; cone.castShadow = true;
    tree.add(cone);
  }
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 1.2, 12), new THREE.MeshStandardMaterial({ color: 0x4a3526 }));
  trunk.position.y = 0.6; tree.add(trunk);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.1, 0.5, 24), new THREE.MeshStandardMaterial({ color: 0xb3122a, roughness: 0.5 }));
  base.position.y = 0.25; tree.add(base);
  // 오너먼트
  const orn = [0xc8102e, 0xd4af37, 0xf2f2f2, 0xb0b8c0];
  for (let i = 0; i < 70; i++) {
    const y = 1.3 + Math.random() * (TH - 2.2), r = 2.5 * (1 - (y - 0.9) / 8) * 0.92, a = Math.random() * Math.PI * 2;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.11 + Math.random() * 0.06, 12, 10),
      new THREE.MeshStandardMaterial({ color: orn[i % orn.length], metalness: 0.8, roughness: 0.2 }));
    m.position.set(Math.cos(a) * r, y, Math.sin(a) * r); tree.add(m);
  }
  // 별
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), new THREE.MeshStandardMaterial({ color: 0xffd65a, emissive: 0xffc93a, emissiveIntensity: 5 }));
  star.position.y = TH + 0.35; star.scale.set(1, 1.2, 0.35); tree.add(star);
  tree.position.set(TX, 0, TZ);
  scene.add(tree);
  addCollider(TX - 1.3, TX + 1.3, TZ - 1.3, TZ + 1.3);
  // 트리 나선 전구
  const tp = [];
  for (let i = 0; i < 420; i++) {
    const f = i / 420, y = 1.1 + f * (TH - 1.5), r = 2.55 * (1 - (y - 0.9) / 8) * 0.98, a = f * Math.PI * 2 * 9;
    tp.push(new THREE.Vector3(TX + Math.cos(a) * r, y, TZ + Math.sin(a) * r));
  }
  updaters.push(bulbs(scene, tp, MULTI, 0.05, 1.8));
  const tl = new THREE.PointLight(0xffc98a, 18, 14, 2); tl.position.set(TX, 3.5, TZ + 2); scene.add(tl);
  // 선물상자
  const gift = [[0xc8102e, 0xd4af37], [0x1f4a8a, 0xffffff], [0xffffff, 0xc8102e], [0x2a6e3f, 0xd4af37]];
  for (let i = 0; i < 7; i++) {
    const [c1, c2] = gift[i % gift.length], s = 0.35 + Math.random() * 0.35, a = i / 7 * Math.PI * 2;
    const g = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.8, s), new THREE.MeshStandardMaterial({ color: c1, roughness: 0.5 }));
    g.position.set(TX + Math.cos(a) * 1.6, s * 0.4, TZ + Math.sin(a) * 1.6); g.rotation.y = Math.random();
    const rib = new THREE.Mesh(new THREE.BoxGeometry(s * 1.02, s * 0.82, s * 0.15), new THREE.MeshStandardMaterial({ color: c2, metalness: 0.5, roughness: 0.3 }));
    g.add(rib); const rib2 = rib.clone(); rib2.rotation.y = Math.PI / 2; g.add(rib2);
    scene.add(g);
  }

  // 2. 정면 빨간 볼륨 아래 전구줄 (처진 스와그)
  const fz = zF + OV + 0.3, fy = B.baseHeight + 0.05, fp = [];
  for (let x = -W / 2 - OV; x < W / 2 + OV - 0.1; x += 3.4) fp.push(...swag(new THREE.Vector3(x, fy, fz), new THREE.Vector3(x + 3.4, fy, fz), 0.55, 0.22));
  for (const sx of [-1, 1]) {
    const xx = sx * (W / 2 + OV + 0.3);
    for (let z = -D / 2; z < D / 2 + OV; z += 3.4) fp.push(...swag(new THREE.Vector3(xx, fy, z), new THREE.Vector3(xx, fy, z + 3.4), 0.55, 0.22));
  }
  updaters.push(bulbs(scene, fp, WARM, 0.04, 1.5));
  // 캐노피 테두리 전구
  const cp = [], cw = (B.door.x1 - B.door.x0) + 3.0, cy = B.door.height + 0.37, cz = zF + 2.1;
  for (let x = -cw / 2; x <= cw / 2; x += 0.18) cp.push(new THREE.Vector3(x, cy, cz));
  updaters.push(bulbs(scene, cp, ['#ffffff', '#ffe8c2'], 0.035, 1.6));

  // 3. 입구 양옆 리스
  const wreathMat = new THREE.MeshStandardMaterial({ color: 0x24502f, roughness: 0.85 });
  const bowMat = new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.4 });
  for (const sx of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.12, 12, 32), wreathMat);
    w.position.set(sx * 4.6, 2.3, zF + 0.06); scene.add(w);
    const bow = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.08), bowMat);
    bow.position.set(sx * 4.6, 1.9, zF + 0.14); scene.add(bow);
    const wl = [];
    for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; wl.push(new THREE.Vector3(sx * 4.6 + Math.cos(a) * 0.42, 2.3 + Math.sin(a) * 0.42, zF + 0.2)); }
    updaters.push(bulbs(scene, wl, ['#ffd45c', '#ff3b3b'], 0.035, 1.8));
  }

  // 4. 유리창 연말 문구
  const t1 = textPlane('MERRY CHRISTMAS', 7.5, 0.9, { font: 'italic 300 200px "Didot", "Times New Roman", serif' });
  t1.position.set(-8.5, 3.6, zF + 0.02); scene.add(t1);
  const t2 = textPlane('HAPPY NEW YEAR 2027', 7.5, 0.9, { font: '300 170px "Helvetica Neue", Arial, sans-serif' });
  t2.position.set(8.5, 3.6, zF + 0.02); scene.add(t2);
  // 창 위쪽 눈꽃 장식
  for (let i = 0; i < 9; i++) {
    const s = textPlane('❄', 0.9, 0.9, { font: '200px serif', glow: 1.6 });
    s.position.set(-13 + i * 3.25, 4.15 + (i % 2) * 0.15, zF + 0.03); scene.add(s);
  }

  // 5. 눈사람 (광장 오른쪽)
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.8 });
  const sm = new THREE.Group();
  [[0.62, 0.55], [0.46, 1.4], [0.32, 2.05]].forEach(([r, y]) => { const b = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 18), snowMat); b.position.y = y; b.castShadow = true; sm.add(b); });
  const coal = new THREE.MeshStandardMaterial({ color: 0x111111 });
  for (const dx of [-0.11, 0.11]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), coal); e.position.set(dx, 2.13, 0.28); sm.add(e); }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.28, 10), new THREE.MeshStandardMaterial({ color: 0xff7a1a }));
  nose.rotation.x = Math.PI / 2; nose.position.set(0, 2.05, 0.42); sm.add(nose);
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.07, 8, 24), bowMat);
  scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.78; sm.add(scarf);
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.36, 18), coal); hat.position.y = 2.45; sm.add(hat);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.04, 18), coal); brim.position.y = 2.28; sm.add(brim);
  sm.position.set(19.5, 0, 24.5); sm.rotation.y = -0.4;
  scene.add(sm);
  addCollider(18.8, 20.2, 23.8, 25.2);

  // 6. 광장 나무·가로수에 전구
  const treesAt = [[-27, 19, 0, 4.6, 1.4], [-31, 24, 0, 4.6, 1.4], [27, 19, 0, 4.6, 1.4], [31, 24, 0, 4.6, 1.4],
    ...[-34, -24, -14, 14, 24, 34].map((x) => [x, 32.2, -1.5, 5.6, 1.6])];
  const lp = [];
  for (const [x, z, y0, h, r] of treesAt) {
    for (let i = 0; i < 90; i++) {
      const u = Math.random() * Math.PI * 2, v = Math.random() * 0.85, rr = r * 1.15;
      lp.push(new THREE.Vector3(x + Math.cos(u) * Math.sin(Math.acos(v)) * rr, y0 + h * 0.78 + v * rr * 0.8, z + Math.sin(u) * Math.sin(Math.acos(v)) * rr));
    }
  }
  updaters.push(bulbs(scene, lp, WARM, 0.035, 1.5));

  // 7. 저녁 조명: 가로등·캐노피·파사드
  for (const [x, y, z, i, d] of [[-6.5, 5.6, 24.2, 30, 16], [6.5, 5.6, 24.2, 30, 16], [0, 3.3, 16.2, 22, 12], [12, 4.6, 16.5, 14, 12]]) {
    const l = new THREE.PointLight(0xffd7a0, i, d, 2); l.position.set(x, y, z); scene.add(l);
  }

  return { update(t) { for (const u of updaters) u.update(t); } };
}
