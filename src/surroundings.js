// ─────────────────────────────────────────────────────────────
// 매장 주변 배경: 길 건너 상가, 주차장, 숲 언덕, 먼 아파트, 전신주, 오가는 차
// 전부 절차적으로 생성 (실제 상호·브랜드는 쓰지 않음)
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const range = (a, b) => a + (b - a) * rnd();

function tex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// 창문 파사드 텍스처 (한 장 = 가로 4칸 × 세로 4층 = 10m × 12m). 저녁이라 켜진 창은 emissive 로
function facadeTex(wall, glass, frame = '#3a3d40', lit = 0.45) {
  const lights = [];
  const map = tex(512, 512, (x, w, h) => {
    x.fillStyle = wall; x.fillRect(0, 0, w, h);
    const cw = w / 4, ch = h / 4;
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const px = c * cw + cw * 0.14, py = r * ch + ch * 0.22, ww = cw * 0.72, hh = ch * 0.5;
      x.fillStyle = frame; x.fillRect(px - 3, py - 3, ww + 6, hh + 6);
      const l = rnd() < lit;
      const g = x.createLinearGradient(px, py, px, py + hh);
      g.addColorStop(0, l ? '#ffe2a8' : glass); g.addColorStop(1, l ? '#e0b46a' : '#1d2329');
      x.fillStyle = g; x.fillRect(px, py, ww, hh);
      if (l) lights.push([px, py, ww, hh]);
    }
  });
  const emissive = tex(512, 512, (x, w, h) => {
    x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
    for (const [px, py, ww, hh] of lights) { x.fillStyle = `hsl(${36 + rnd() * 10}, 90%, ${55 + rnd() * 20}%)`; x.fillRect(px, py, ww, hh); }
  });
  return { map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 1.1 };
}

function boxUV(w, h, d, uw, uh) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i;
    uv.setXY(k, uv.getX(k) * dims[f][0] / uw, uv.getY(k) * dims[f][1] / uh);
  }
  return g;
}

function signTex(text, bg, fg) {
  return tex(512, 128, (x, w, h) => {
    x.fillStyle = bg; x.fillRect(0, 0, w, h);
    x.fillStyle = fg; x.font = '800 74px "Apple SD Gothic Neo", "Helvetica Neue", Arial, sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + 4);
  });
}

function makeCar(color) {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.6, roughness: 0.3 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1b2228, metalness: 0.8, roughness: 0.1 });
  const tire = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d8, emissiveIntensity: 1.5 });
  const tail = new THREE.MeshStandardMaterial({ color: 0x7a0b0b, emissive: 0x880000, emissiveIntensity: 0.8 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.72, 1.82), paint); body.position.y = 0.62; g.add(body);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.62, 1.64), glass); cab.position.set(-0.2, 1.28, 0); g.add(cab);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.06, 1.6), paint); roof.position.set(-0.25, 1.61, 0); g.add(roof);
  for (const sx of [-1.4, 1.4]) for (const sz of [-0.82, 0.82]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 16), tire);
    w.rotation.x = Math.PI / 2; w.position.set(sx, 0.34, sz); g.add(w);
  }
  for (const sz of [-0.6, 0.6]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.34), lamp); h.position.set(2.21, 0.72, sz); g.add(h);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.34), tail); t.position.set(-2.21, 0.72, sz); g.add(t);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}
const CAR_COLORS = [0xf2f2f0, 0x1c1d1f, 0x8e9296, 0x2c3e56, 0xd8d9db, 0x6b1e22, 0x3d4a3a];

export function buildSurroundings(scene, { PH, road }) {
  const Y = -PH;
  const add = (m) => { scene.add(m); return m; };

  // ── 1. 길 건너 상가 건물 ─────────────────────────
  const shops = ['CAFE', '약국', '편의점', 'BAKERY', '부동산', '김밥', '안경', '꽃집', '치킨', '세탁'];
  const walls = ['#d9d4cb', '#bfc3c7', '#e7e3dc', '#9aa0a6', '#c9b9a6', '#eceae6'];
  let x = -96, si = 0;
  const zFront = road.f1 + 1.0;
  while (x < 96) {
    const w = range(12, 22), d = range(12, 18), floors = 2 + Math.floor(rnd() * 4), h = floors * 3.2;
    const wall = walls[Math.floor(rnd() * walls.length)];
    const mat = new THREE.MeshStandardMaterial({ ...facadeTex(wall, '#5d6f7d'), roughness: 0.75 });
    const bld = add(new THREE.Mesh(boxUV(w, h - 3.6, d, 10, 12.8), mat));
    bld.position.set(x + w / 2, Y + 3.6 + (h - 3.6) / 2, zFront + d / 2);
    bld.castShadow = bld.receiveShadow = true;
    // 1층 상가: 유리 + 간판
    const gf = add(new THREE.Mesh(new THREE.BoxGeometry(w, 3.6, d),
      [new THREE.MeshStandardMaterial({ color: wall }), new THREE.MeshStandardMaterial({ color: wall }),
       new THREE.MeshStandardMaterial({ color: wall }), new THREE.MeshStandardMaterial({ color: wall }),
       new THREE.MeshStandardMaterial({ color: wall }),
       new THREE.MeshStandardMaterial({ color: 0x2a3036, metalness: 0.7, roughness: 0.12 })]));
    // 유리면은 -z 면(인덱스 5) = 도로 쪽
    gf.position.set(x + w / 2, Y + 1.8, zFront + d / 2);
    const colors = [['#1f4e79', '#fff'], ['#2e7d32', '#fff'], ['#ffffff', '#222'], ['#b71c1c', '#fff'], ['#f9a825', '#222'], ['#37474f', '#fff']];
    const [bg, fg] = colors[si % colors.length];
    const sg = add(new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w - 2, 9), 1.1),
      new THREE.MeshStandardMaterial({ map: signTex(shops[si % shops.length], bg, fg), emissive: 0xffffff, emissiveMap: signTex(shops[si % shops.length], bg, fg), emissiveIntensity: 0.9 })));
    sg.rotation.y = Math.PI;
    sg.position.set(x + w / 2, Y + 3.0, zFront - 0.05);
    // 옥상 난간
    const cap = add(new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.3, d + 0.2), new THREE.MeshStandardMaterial({ color: 0x8d9094 })));
    cap.position.set(x + w / 2, Y + h + 0.15, zFront + d / 2);
    x += w + range(2, 7);
    si++;
  }

  // ── 2. 오른쪽 주차장 + 주차된 차 ───────────────────
  const lotMat = new THREE.MeshStandardMaterial({ color: 0x45474a, roughness: 0.95 });
  const lot = add(new THREE.Mesh(new THREE.PlaneGeometry(36, 40), lotMat));
  lot.rotation.x = -Math.PI / 2; lot.position.set(62, Y + 0.003, 8); lot.receiveShadow = true;
  const line = new THREE.MeshStandardMaterial({ color: 0xe8e6de, roughness: 0.7 });
  for (let r = 0; r < 3; r++) for (let i = 0; i <= 12; i++) {
    const l = add(new THREE.Mesh(new THREE.PlaneGeometry(0.12, 5), line));
    l.rotation.x = -Math.PI / 2; l.position.set(46 + i * 2.6, Y + 0.006, -6 + r * 13);
    if (i < 12 && rnd() < 0.55) {
      const car = makeCar(CAR_COLORS[Math.floor(rnd() * CAR_COLORS.length)]);
      car.rotation.y = Math.PI / 2 + (rnd() < 0.5 ? Math.PI : 0);
      car.position.set(46 + i * 2.6 + 1.3, Y, -6 + r * 13);
      add(car);
    }
  }

  // ── 3. 왼쪽 저층 건물들 ──────────────────────────
  for (let i = 0; i < 4; i++) {
    const w = range(14, 20), d = range(16, 24), h = range(7, 13);
    const mat = new THREE.MeshStandardMaterial({ ...facadeTex(walls[i % walls.length], '#56656f'), roughness: 0.8 });
    const b = add(new THREE.Mesh(boxUV(w, h, d, 10, 12.8), mat));
    b.position.set(-58 - i * 1.5 - (i % 2) * 22, Y + h / 2, -30 + i * 16);
    b.castShadow = b.receiveShadow = true;
  }

  // ── 4. 뒤쪽 숲 언덕 (사진 왼쪽 산) ─────────────────
  const hill = new THREE.PlaneGeometry(320, 160, 80, 40);
  hill.rotateX(-Math.PI / 2);
  const hp = hill.attributes.position;
  const hgt = (px, pz) => {
    const a = Math.exp(-(((px + 60) / 70) ** 2 + ((pz + 30) / 45) ** 2)) * 46;
    const b = Math.exp(-(((px - 70) / 80) ** 2 + ((pz + 20) / 40) ** 2)) * 28;
    const n = Math.sin(px * 0.11) * Math.cos(pz * 0.13) * 2.5;
    return Math.max(0, a + b + n * (a + b > 4 ? 1 : 0));
  };
  for (let i = 0; i < hp.count; i++) hp.setY(i, hgt(hp.getX(i), hp.getZ(i)));
  hill.computeVertexNormals();
  const hillM = add(new THREE.Mesh(hill, new THREE.MeshStandardMaterial({ color: 0x3f5232, roughness: 1 })));
  hillM.position.set(0, Y - 0.2, -95);
  hillM.receiveShadow = true;
  // 언덕 위 나무 (인스턴스)
  const treeGeo = new THREE.IcosahedronGeometry(1, 1);
  const treeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
  const N = 1400;
  const trees = new THREE.InstancedMesh(treeGeo, treeMat, N);
  const o = new THREE.Object3D(), col = new THREE.Color();
  let k = 0;
  for (let i = 0; i < N * 3 && k < N; i++) {
    const px = range(-160, 160), pz = range(-80, 80), hh = hgt(px, pz);
    if (hh < 3) continue;
    const s = range(2.2, 4.2);
    o.position.set(px, Y - 0.2 + hh + s * 0.6, -95 + pz);
    o.scale.set(s, s * range(1.1, 1.6), s);
    o.rotation.set(rnd(), rnd() * 6, rnd());
    o.updateMatrix();
    trees.setMatrixAt(k, o.matrix);
    trees.setColorAt(k, col.setHSL(range(0.24, 0.32), range(0.25, 0.45), range(0.14, 0.26)));
    k++;
  }
  trees.count = k;
  add(trees);

  // ── 5. 먼 아파트 단지 ────────────────────────────
  const aptMat = new THREE.MeshStandardMaterial({ ...facadeTex('#eeeeea', '#7f8f9a', '#c9cbcc', 0.35), roughness: 0.8 });
  for (let i = 0; i < 9; i++) {
    const h = range(42, 72), w = range(36, 56);
    const a = add(new THREE.Mesh(boxUV(w, h, 13, 10, 12.8), aptMat));
    const ang = -2.3 + i * 0.22 + range(-0.05, 0.05);
    a.position.set(Math.cos(ang) * 240, Y + h / 2, Math.sin(ang) * 240 - 20);
    a.lookAt(0, a.position.y, 0);
  }

  // ── 6. 전신주 + 전선 (건너편 보도) ─────────────────
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x9a9894, roughness: 0.8 });
  const wireMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6 });
  const pz = road.r1 + 1.2, poles = [];
  for (let px = -90; px <= 90; px += 30) {
    const p = add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 11, 10), poleMat));
    p.position.set(px, Y + 5.5, pz); p.castShadow = true;
    const arm = add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 2.0), poleMat));
    arm.position.set(px, Y + 10.2, pz);
    const tr = add(new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.9, 12), poleMat));
    tr.position.set(px + 0.4, Y + 8.2, pz);
    poles.push(px);
  }
  for (let i = 0; i < poles.length - 1; i++) for (const dz of [-0.85, 0, 0.85]) {
    const a = new THREE.Vector3(poles[i], Y + 10.25, pz + dz), b = new THREE.Vector3(poles[i + 1], Y + 10.25, pz + dz);
    const mid = a.clone().lerp(b, 0.5); mid.y -= 0.9;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.02, 4, false), wireMat));
  }

  // ── 7. 도로 위를 오가는 차 ───────────────────────
  const rc = (road.s1 + road.r1) / 2;
  const movers = [];
  for (let i = 0; i < 6; i++) {
    const dir = i % 2 ? 1 : -1;
    const car = add(makeCar(CAR_COLORS[(i * 3) % CAR_COLORS.length]));
    car.position.set(range(-100, 100), Y, rc + dir * 2.4);
    car.rotation.y = dir > 0 ? 0 : Math.PI;
    movers.push({ car, dir, speed: range(7, 12) });
  }

  return {
    update(dt) {
      for (const m of movers) {
        m.car.position.x += m.dir * m.speed * dt;
        if (m.car.position.x > 110) m.car.position.x = -110;
        if (m.car.position.x < -110) m.car.position.x = 110;
      }
    },
  };
}
