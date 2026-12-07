// ─────────────────────────────────────────────────────────────
// SPAO 크리스마스 빌리지 — 동글동글 툰 버전 (3인칭)
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { ZONES } from '../../src/config.js';
import { PRODUCTS } from '../../src/products.js';
import { mergeStatic } from '../../src/optimize.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { T, dotTex, canvasTex } from './kit.js';
import { buildWorld, BLD } from './world.js';
import { PERIODS, periodForHour, createTimeOfDay } from './time.js';

const TOUCH = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
const DEV = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) || /^192\.168\./.test(location.hostname) || new URLSearchParams(location.search).has('dev');

// ───────── renderer / scene ─────────
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, TOUCH ? 1.5 : 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xdcefff, 55, 150);
// 높은 고정 시점 + 좁은 화각(망원) → 동글동글 디오라마 구도
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.5, 500);

// 하늘 돔 (그라데이션 + 해/달 원반)
const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, bottom: { value: new THREE.Color() }, disc: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) } },
  vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 top, horizon, bottom, disc; uniform vec3 sunDir; varying vec3 vP;
    void main(){
      float h = vP.y;
      vec3 c = h > 0.0 ? mix(horizon, top, pow(smoothstep(0.0, 0.75, h), 0.7)) : mix(horizon, bottom, smoothstep(0.0, -0.15, h));
      float s = dot(normalize(vP), normalize(sunDir));
      c = mix(c, disc, smoothstep(0.9965, 0.998, s));
      c += disc * 0.22 * pow(max(s, 0.0), 24.0);
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
}));
sky.frustumCulled = false;
scene.add(sky);
// 별
const starGeo = new THREE.BufferGeometry(), sp = [];
for (let i = 0; i < 700; i++) { const v = new THREE.Vector3().randomDirection(); if (v.y < 0.08) v.y = Math.abs(v.y) + 0.08; v.normalize().multiplyScalar(280); sp.push(v.x, v.y, v.z); }
starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, map: dotTex(0.3), transparent: true, depthWrite: false, fog: false }));
stars.frustumCulled = false;
scene.add(stars);

const sun = new THREE.DirectionalLight(0xffffff, 2.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 140 });
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
sun.target.position.set(0, 0, 8);
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xdff0ff, 0xf4efe8, 1.3);
scene.add(hemi);

// ───────── 월드 ─────────
await document.fonts.load('80px "Jua"').catch(() => {});
const logo = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = '../assets/spao-logo.svg'; });
const village = await new GLTFLoader().loadAsync('../assets/toon/village.glb');
const store = await new GLTFLoader().loadAsync('../assets/toon/store.glb');
const outfits = await new GLTFLoader().loadAsync('../assets/toon/outfits.glb');
const world = buildWorld(scene, { ZONES, PRODUCTS, logo, village, store, outfits });
const colliders = world.colliders;

// ───────── 캐릭터 ─────────
const blobMat = new THREE.MeshBasicMaterial({ map: dotTex(0.2), color: 0x1d2440, transparent: true, opacity: 0.35, depthWrite: false });

// ───────── 캐릭터: 스파오 곰돌이 '우디' (blender/build_woody.py) ─────────
const woodyGLB = await new GLTFLoader().loadAsync('../assets/toon/woody.glb');
// 부드러운 천·털 재질 (외곽선·딱딱한 셀 명암 없이, 원단 광택(sheen)으로 보송하게)
const texCanvas = (w, h, draw, rx = 1, ry = 1) => {
  const t = canvasTex(w, h, draw); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); return t;
};
const knitTex = texCanvas(256, 256, (x, w, h) => {
  x.fillStyle = '#a9a9a9'; x.fillRect(0, 0, w, h);
  const cw = w / 8, ch = h / 8;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const cx = c * cw + cw / 2, cy = r * ch + ch / 2;
    for (const s of [-1, 1]) {
      x.save(); x.translate(cx + s * cw * 0.2, cy); x.rotate(s * 0.55);
      const g = x.createLinearGradient(0, -ch * 0.5, 0, ch * 0.5); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#d2d2d2');
      x.fillStyle = g; x.beginPath(); x.ellipse(0, 0, cw * 0.2, ch * 0.5, 0, 0, Math.PI * 2); x.fill(); x.restore();
    }
  }
}, 18, 10);
const ribTex = texCanvas(64, 16, (x, w, h) => { for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#cfcfcf' : '#ffffff'; x.fillRect(i * 8, 0, 8, h); } }, 6, 1);
const furTex = texCanvas(256, 256, (x, w, h) => {
  x.fillStyle = '#e6e6e6'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) {
    const v = 205 + Math.random() * 50 | 0; x.strokeStyle = `rgb(${v},${v},${v})`; x.lineWidth = 1.4;
    const px = Math.random() * w, py = Math.random() * h, a = Math.random() * Math.PI * 2, l = 3 + Math.random() * 5;
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
  }
}, 6, 4);
const woodyMats = new Map();
function woodyMat(name, color) {
  const key = name + color.getHex();
  if (woodyMats.has(key)) return woodyMats.get(key);
  const soft = (map, sheen = 1) => new THREE.MeshPhysicalMaterial({ color, map, roughness: 1, metalness: 0, sheen, sheenRoughness: 0.45, sheenColor: color.clone().lerp(new THREE.Color(0xffffff), 0.55) });
  let m;
  if (/^(fur|pad)/.test(name)) m = soft(furTex);
  else if (name === 'sweater') m = soft(knitTex, 0.25);
  else if (name === 'sweaterRib') m = soft(ribTex, 0.25);
  else if (/^(felt|hat)/.test(name)) m = soft(null, 0.8);
  else if (name === 'eyeHi') m = new THREE.MeshBasicMaterial({ color: 0xffffff });
  else if (name === 'ink') m = new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0 });
  else m = new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0 });
  woodyMats.set(key, m);
  return m;
}

function makeWoody({ sweater = null, hat = true } = {}) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const w = woodyGLB.scene.getObjectByName('Woody').clone(true);
  body.add(w);
  const meshes = []; w.traverse((o) => { if (o.isMesh) meshes.push(o); });
  meshes.forEach((o) => {
    const src = o.material;
    let col = src.color.clone();
    if (sweater && src.name === 'sweater') col = new THREE.Color(sweater);
    if (sweater && src.name === 'sweaterRib') col = new THREE.Color(sweater).multiplyScalar(0.8);
    o.material = woodyMat(src.name, col);
    o.castShadow = o.receiveShadow = false; // 그림자 지도는 한 번만 그리므로 발밑 그림자로 대신
  });
  const get = (n) => w.getObjectByName(n);
  const hatObj = get('Woody_Hat'); if (hatObj) hatObj.visible = hat;
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), blobMat);
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.03; root.add(blob);
  root.scale.setScalar(1.5);
  root.userData.dynamic = true;
  return { root, body, blob, head: get('Woody_Head'), armL: get('Woody_ArmL'), armR: get('Woody_ArmR'), legL: get('Woody_LegL'), legR: get('Woody_LegR') };
}

const player = makeWoody();
const START = { x: 0, z: 24 };
player.root.position.set(START.x, 0, START.z);
player.root.rotation.y = Math.PI;
scene.add(player.root);

// 점원 (계산대 앞) — 말 걸 수 있음
const clerk = makeWoody({ sweater: 0xd6323e, hat: false }); // 점원 우디: 스파오 빨간 니트
clerk.root.position.set(6.8, 0, 4.5); clerk.root.rotation.y = Math.PI * 0.85;
clerk.root.userData = { dynamic: true, talk: ['메리 크리스마스! 🎄', '어서 오세요, 스파오입니다!', '연말 특가 상품도 둘러보세요 ✨'] };
scene.add(clerk.root);
world.interactables.push(clerk.root);
colliders.push({ minX: 6.4, maxX: 7.2, minZ: 4.1, maxZ: 4.9 });

// ───────── 굴러가는 세상(곡면) ─────────
// 화면 위쪽(먼 곳)일수록 지면이 아래로 휘어 지평선이 둥글게 넘어감. 그림자 계산은 그대로 두고 화면 위치만 휨
const curve = { uCurveC: { value: new THREE.Vector3() }, uCurveK: { value: 0.0075 } };
const CURVE_VERT = `
  vec4 cwp = vec4( transformed, 1.0 );
  #ifdef USE_BATCHING
    cwp = batchingMatrix * cwp;
  #endif
  #ifdef USE_INSTANCING
    cwp = instanceMatrix * cwp;
  #endif
  cwp = modelMatrix * cwp;
  float cdz = cwp.z - uCurveC.z, cdx = cwp.x - uCurveC.x;
  cwp.y -= cdz * cdz * uCurveK + cdx * cdx * uCurveK * 0.25;
  vec4 mvPosition = viewMatrix * cwp;
  gl_Position = projectionMatrix * mvPosition;
`;
function curveMaterial(m) {
  if (!m || m.userData.curved || m.isShaderMaterial) return;
  m.userData.curved = true;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    Object.assign(sh.uniforms, curve);
    sh.vertexShader = 'uniform vec3 uCurveC;\nuniform float uCurveK;\n' + sh.vertexShader.replace('#include <project_vertex>', CURVE_VERT);
  };
  const pk = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => 'curved|' + pk();
  m.needsUpdate = true;
}
function curveAll() { scene.traverse((o) => { if (o.material) [].concat(o.material).forEach(curveMaterial); }); }

// 정적 메쉬 병합 → 드로우콜 감소, 그림자는 시간대 바뀔 때만 다시 그림
const mergeInfo = mergeStatic(scene);
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;

// ───────── 눈 ─────────
const SNOW_N = TOUCH ? 900 : 1800, SA = 44, SH = 22;
const snowPos = new Float32Array(SNOW_N * 3), snowSpd = new Float32Array(SNOW_N);
for (let i = 0; i < SNOW_N; i++) { snowPos[i * 3] = (Math.random() - 0.5) * SA; snowPos[i * 3 + 1] = Math.random() * SH; snowPos[i * 3 + 2] = (Math.random() - 0.5) * SA; snowSpd[i] = 0.7 + Math.random() * 0.8; }
const snowGeo = new THREE.BufferGeometry(); snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({ size: 0.2, map: dotTex(0.55), transparent: true, depthWrite: false, color: 0xffffff }));
snow.frustumCulled = false; scene.add(snow);
function updateSnow(dt, t, c) {
  for (let i = 0; i < SNOW_N; i++) {
    const k = i * 3;
    snowPos[k + 1] -= snowSpd[i] * dt;
    snowPos[k] += Math.sin(t * 0.8 + i) * 0.25 * dt;
    let x = snowPos[k], y = snowPos[k + 1], z = snowPos[k + 2];
    if (y < 0) { y = SH; snowPos[k + 1] = y; }
    // 매장 안으로 들어온 눈송이는 지붕 위로 되돌림
    if (y < BLD.top && x > BLD.x0 - 0.6 && x < BLD.x1 + 0.6 && z > BLD.z0 - 0.6 && z < BLD.z1 + 0.6) snowPos[k + 1] = SH;
    if (x - c.x > SA / 2) snowPos[k] -= SA; else if (x - c.x < -SA / 2) snowPos[k] += SA;
    if (z - c.z > SA / 2) snowPos[k + 2] -= SA; else if (z - c.z < -SA / 2) snowPos[k + 2] += SA;
  }
  snowGeo.attributes.position.needsUpdate = true;
}

// ───────── 시간대 ─────────
const tod = createTimeOfDay({ scene, sky, sun, hemi, stars, world });
let timeMode = 'auto';
const timeLabel = document.getElementById('time-label');
function setPeriod(id, instant) {
  tod.set(id, instant);
  const p = PERIODS.find((q) => q.id === id);
  timeLabel.textContent = `${p.icon} ${p.label}`;
  document.querySelectorAll('#dev-time button').forEach((b) => b.classList.toggle('on', b.dataset.t === timeMode));
}
setPeriod(periodForHour(new Date().getHours()), true);
setInterval(() => { if (timeMode === 'auto') setPeriod(periodForHour(new Date().getHours())); }, 60000);
if (DEV) {
  const panel = document.getElementById('dev-time');
  panel.hidden = false;
  panel.innerHTML = '<span>DEV 시간대</span>' + [['auto', '자동'], ...PERIODS.map((p) => [p.id, `${p.icon} ${p.label}`])].map(([id, l]) => `<button data-t="${id}">${l}</button>`).join('');
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    timeMode = b.dataset.t;
    setPeriod(timeMode === 'auto' ? periodForHour(new Date().getHours()) : timeMode);
  });
  addEventListener('keydown', (e) => { // T 키로 순환
    if (e.code !== 'KeyT' || cardOpen()) return;
    const ids = PERIODS.map((p) => p.id);
    timeMode = ids[(ids.indexOf(tod.id) + 1) % ids.length];
    setPeriod(timeMode);
  });
  setPeriod(tod.id, true);
}

// ───────── 입력 ─────────
const keys = new Set();
let started = false;
const overlay = document.getElementById('overlay');
document.getElementById('start').addEventListener('click', () => { overlay.classList.add('hide'); started = true; });
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input,textarea')) return;
  keys.add(e.code);
  if (e.code === 'Space') { e.preventDefault(); jump(); }
  if ((e.code === 'KeyE' || e.code === 'Enter') && started) interact();
  if (e.code === 'Escape') closeCard();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

// 카메라: 회전 없이 고정된 위쪽 시점. 휠·핀치로 거리만 조절
const camYaw = 0;
let camPitch = 0.5;
let camDist = 21;
canvas.addEventListener('wheel', (e) => { camDist = THREE.MathUtils.clamp(camDist + e.deltaY * 0.02, 15, 28); }, { passive: true });

// 터치 조이스틱
const joy = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
if (TOUCH) {
  document.getElementById('touch-ui').hidden = false;
  const base = document.getElementById('joy'), knob = document.getElementById('joy-knob');
  canvas.addEventListener('pointerdown', (e) => {
    if (e.clientX >= innerWidth * 0.45 || joy.id !== null) return;
    joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY;
    base.style.left = `${e.clientX - 60}px`; base.style.top = `${e.clientY - 60}px`; base.classList.add('on');
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joy.id) return;
    let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy; const l = Math.hypot(dx, dy), m = 50;
    if (l > m) { dx *= m / l; dy *= m / l; }
    joy.x = dx / m; joy.y = dy / m; knob.style.transform = `translate(${dx}px, ${dy}px)`;
  });
  const end = (e) => { if (e.pointerId !== joy.id) return; joy.id = null; joy.x = joy.y = 0; knob.style.transform = ''; base.classList.remove('on'); };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  document.getElementById('btn-jump').addEventListener('pointerdown', (e) => { e.preventDefault(); jump(); });
  document.getElementById('btn-act').addEventListener('pointerdown', (e) => { e.preventDefault(); interact(); });
}

// ───────── 이동 / 충돌 ─────────
const R = 0.45;
let vy = 0, py = 0, walkPhase = 0, speedNow = 0;
function jump() { if (started && py <= 0.001 && !cardOpen()) vy = 6.2; }
function collide(p) {
  for (const c of colliders) {
    const cx = Math.max(c.minX, Math.min(p.x, c.maxX)), cz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
    const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 < R * R) {
      if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (R - d) / d; p.x += dx * k; p.z += dz * k; }
      else { // 중심이 상자 안: 가장 가까운 면으로
        const opts = [[c.minX - R - p.x, 0], [c.maxX + R - p.x, 0], [0, c.minZ - R - p.z], [0, c.maxZ + R - p.z]];
        opts.sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
        p.x += opts[0][0]; p.z += opts[0][1];
      }
    }
  }
  // 바깥 경계
  const bx = 40, bz0 = BLD.z0 - 1.2, bz1 = 46; // 매장 뒤로는 못 감 (고정 시점에서 가려지므로)
  p.x = THREE.MathUtils.clamp(p.x, -bx, bx); p.z = THREE.MathUtils.clamp(p.z, bz0, bz1);
}
const tmpV = new THREE.Vector3();
function move(dt) {
  let ix = 0, iz = 0;
  if (started && !cardOpen()) {
    if (keys.has('KeyW') || keys.has('ArrowUp')) iz -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) iz += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
    ix += joy.x; iz += joy.y;
  }
  const len = Math.hypot(ix, iz);
  const run = keys.has('ShiftLeft') || keys.has('ShiftRight') || len > 0.95 && TOUCH;
  const target = len > 0.1 ? (run ? 6.4 : 3.8) * Math.min(1, len) : 0;
  speedNow += (target - speedNow) * Math.min(1, dt * 10);
  const p = player.root.position;
  if (len > 0.1) {
    ix /= len; iz /= len;
    // 카메라 기준 방향
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    const dx = rx * ix + fx * -iz, dz = rz * ix + fz * -iz;
    p.x += dx * speedNow * dt; p.z += dz * speedNow * dt;
    const want = Math.atan2(dx, dz);
    let diff = want - player.root.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    player.root.rotation.y += diff * Math.min(1, dt * 12);
  }
  collide(p);
  // 점프
  vy -= 18 * dt; py = Math.max(0, py + vy * dt); if (py === 0) vy = 0;
  p.y = py;
  player.blob.position.y = (0.03 - py) / 1.5;
  // 걷기 애니메이션
  walkPhase += speedNow * dt * 2.6;
  const sw = Math.min(1, speedNow / 3.8);
  const a = Math.sin(walkPhase) * 0.75 * sw;
  player.legL.rotation.x = a; player.legR.rotation.x = -a;
  player.armL.rotation.x = -a * 0.9; player.armR.rotation.x = a * 0.9;
  player.body.position.y = Math.abs(Math.sin(walkPhase)) * 0.07 * sw;
  player.body.rotation.z = Math.sin(walkPhase) * 0.04 * sw;
  if (py > 0) { player.armL.rotation.z = -0.9; player.armR.rotation.z = 0.9; } else { player.armL.rotation.z *= 0.8; player.armR.rotation.z *= 0.8; }
}

// ───────── 카메라 ─────────
const camPos = new THREE.Vector3(), camTarget = new THREE.Vector3();
let camInit = false;
let debugCam = null; // 콘솔: village.debugCam([x,y,z],[tx,ty,tz]) 로 카메라 고정
function updateCamera(dt) {
  if (debugCam) { camera.position.fromArray(debugCam[0]); camera.lookAt(...debugCam[1]); sky.position.copy(camera.position); curve.uCurveC.value.fromArray(debugCam[1]); return; }
  const p = player.root.position;
  const inside = world.insideStore(p.x, p.z);
  world.roof.visible = !inside; // 매장 안에선 지붕을 걷어내 위에서 내려다봄
  const dist = inside ? Math.min(camDist, 18) : camDist;
  const tgt = tmpV.set(p.x, 0.8, p.z - 1.2); // 캐릭터보다 살짝 앞을 봄
  camPitch += ((inside ? 0.78 : 0.5) - camPitch) * Math.min(1, dt * 4); // 실내는 더 내려다봄
  const off = new THREE.Vector3(0, Math.sin(camPitch), Math.cos(camPitch));
  const want = tgt.clone().addScaledVector(off, dist);
  const k = camInit ? Math.min(1, dt * 6) : 1;
  camPos.lerp(want, k); camTarget.lerp(tgt, k); camInit = true;
  camera.position.copy(camPos); camera.lookAt(camTarget);
  sky.position.copy(camera.position);
  curve.uCurveC.value.copy(camTarget);
}

// ───────── 상호작용 ─────────
const prompt = document.getElementById('prompt');
const bubble = document.getElementById('bubble');
const zonePill = document.getElementById('zone');
let focus = null, bubbleT = 0;
const wp = new THREE.Vector3();
function updateFocus() {
  const p = player.root.position;
  const fwd = new THREE.Vector3(Math.sin(player.root.rotation.y), 0, Math.cos(player.root.rotation.y));
  let best = null, bd = 2.3;
  for (const o of world.interactables) {
    o.getWorldPosition(wp);
    const dx = wp.x - p.x, dz = wp.z - p.z, d = Math.hypot(dx, dz);
    if (d > bd) continue;
    if (d > 0.6 && (dx * fwd.x + dz * fwd.z) / d < 0.15) continue;
    best = o; bd = d;
  }
  focus = best;
  if (focus && !cardOpen()) {
    prompt.hidden = false;
    prompt.innerHTML = focus.userData.talk ? `<b>${TOUCH ? '💬' : 'E'}</b> 말 걸기` : `<b>${TOUCH ? '👀' : 'E'}</b> ${focus.userData.product.name}`;
  } else prompt.hidden = true;
}
function interact() {
  if (cardOpen()) return closeCard();
  if (!focus) return;
  if (focus.userData.talk) {
    const lines = focus.userData.talk;
    bubble.textContent = lines[Math.floor(Math.random() * lines.length)];
    bubble.hidden = false; bubbleT = 2.6;
    return;
  }
  openCard(focus.userData.product, focus.userData.zone);
}
function updateBubble(dt) {
  if (bubble.hidden) return;
  bubbleT -= dt; if (bubbleT <= 0) { bubble.hidden = true; return; }
  clerk.root.getWorldPosition(wp); wp.y += 2.1; wp.project(camera);
  bubble.style.left = `${(wp.x * 0.5 + 0.5) * innerWidth}px`; bubble.style.top = `${(-wp.y * 0.5 + 0.5) * innerHeight}px`;
}

// 상품 카드
const card = document.getElementById('card');
const cardOpen = () => !card.hidden;
function openCard(p, zone) {
  card.querySelector('.img').style.backgroundImage = p.image ? `url("../${p.image}")` : '';
  card.querySelector('.img').hidden = !p.image;
  card.querySelector('.tag').textContent = `${zone.label} · ${p.category || ''}`;
  card.querySelector('.name').textContent = p.name;
  const pr = p.price ? p.price.toLocaleString('ko-KR') + '원' : '매장 전시 상품';
  card.querySelector('.price').innerHTML = p.dcRate > 0 && p.orgPrice > p.price ? `<s>${p.orgPrice.toLocaleString('ko-KR')}원</s> <b>${p.dcRate}%</b> ${pr}` : pr;
  card.querySelector('.colors').innerHTML = (p.colors || []).map((c) => `<i style="background:${c}"></i>`).join('');
  const a = card.querySelector('.link'); a.href = p.url || 'https://www.spao.com'; a.hidden = !p.url;
  card.hidden = false;
}
function closeCard() { card.hidden = true; }
card.querySelector('.close').addEventListener('click', closeCard);
card.addEventListener('click', (e) => { if (e.target === card) closeCard(); });
prompt.addEventListener('click', interact);

function zoneAt(x, z) {
  if (!world.insideStore(x, z)) return '🎄 크리스마스 광장';
  const n = ZONES.length, zw = (BLD.x1 - BLD.x0) / n, i = Math.min(n - 1, Math.max(0, Math.floor((x - BLD.x0) / zw)));
  return `SPAO · ${ZONES[i].label}`;
}

// ───────── 루프 ─────────
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
const clock = new THREE.Clock();
let lastZone = '';
curveAll();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  move(dt);
  updateCamera(dt);
  if (tod.update(dt)) renderer.shadowMap.needsUpdate = true;
  world.update(t);
  updateSnow(dt, t, player.root.position);
  updateFocus();
  updateBubble(dt);
  const zn = zoneAt(player.root.position.x, player.root.position.z);
  if (zn !== lastZone) { zonePill.textContent = zn; lastZone = zn; }
  renderer.render(scene, camera);
});
document.getElementById('loading')?.remove();

window.village = { scene, camera, renderer, player, setPeriod, mergeInfo, zoom: (d) => { camDist = d; }, debugCam: (p, t) => { debugCam = p ? [p, t] : null; }, teleport: (x, z) => { player.root.position.set(x, 0, z); camInit = false; } };
