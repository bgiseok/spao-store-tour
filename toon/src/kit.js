// ─────────────────────────────────────────────────────────────
// 툰(동글동글) 버전 공용 도구: 툰 재질, 둥근 상자, 캔버스 텍스처
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// 3단 명암 (셀 셰이딩)
export const gradient = (() => {
  const t = new THREE.DataTexture(new Uint8Array([110, 190, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();

const cache = new Map();
/** 툰 재질. 같은 색·옵션이면 재사용 (병합 시 드로우콜 절약) */
export function T(color, opts = {}) {
  const shared = !opts.map && !opts.unique;
  const key = shared ? `${color?.isColor ? color.getHex() : color}|${JSON.stringify(opts)}` : null;
  if (key && cache.has(key)) return cache.get(key);
  const { unique, ...rest } = opts;
  const m = new THREE.MeshToonMaterial({ color, gradientMap: gradient, ...rest });
  if (key) cache.set(key, m);
  return m;
}

const rbCache = new Map();
export function rbox(w, h, d, r, mat, seg = 3) {
  const rr = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
  const k = `${w}|${h}|${d}|${rr}|${seg}`;
  if (!rbCache.has(k)) rbCache.set(k, new RoundedBoxGeometry(w, h, d, seg, rr));
  return shade(new THREE.Mesh(rbCache.get(k), mat));
}

export function shade(m, cast = true, recv = true) { m.castShadow = cast; m.receiveShadow = recv; return m; }

export function at(parent, obj, x = 0, y = 0, z = 0) { obj.position.set(x, y, z); parent.add(obj); return obj; }

export function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export const FONT = '"Jua", "Apple SD Gothic Neo", sans-serif';

/** 둥근 라벨 텍스처 */
export function labelTex(text, { bg = '#ffffff', fg = '#3b2f2f', w = 512, h = 160, size = 92, radius = 70, border = null } = {}) {
  return canvasTex(w, h, (x) => {
    x.fillStyle = bg;
    x.beginPath(); x.roundRect(6, 6, w - 12, h - 12, radius); x.fill();
    if (border) { x.lineWidth = 10; x.strokeStyle = border; x.stroke(); }
    x.fillStyle = fg;
    x.font = `${size}px ${FONT}`;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(text, w / 2, h / 2 + size * 0.06);
  });
}

// 바깥선(역방향 껍데기) — 캐릭터·주요 소품에만
const outlineMat = new THREE.MeshBasicMaterial({ color: 0x3a2b2b, side: THREE.BackSide });
export function outline(mesh, s = 1.06) {
  const o = new THREE.Mesh(mesh.geometry, outlineMat);
  o.scale.setScalar(s);
  mesh.add(o);
  return mesh;
}

// 결정적 난수 (배치가 매번 같도록)
let seed = 7;
export const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
export const range = (a, b) => a + rnd() * (b - a);

// 동그란 점 텍스처 (눈송이·별)
export function dotTex(soft = 0.5) {
  return canvasTex(64, 64, (x) => {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(soft, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  });
}
