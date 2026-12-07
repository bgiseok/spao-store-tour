// ─────────────────────────────────────────────────────────────
// 시간대: 아침 · 낮 · 오후 · 저녁 (접속 시각 기준 자동, 개발 모드에서 토글)
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';

// 시간 경계(시): 아침 5~10, 낮 10~14, 오후 14~17, 저녁 17~5 (겨울이라 일찍 어두워짐)
export const PERIODS = [
  { id: 'morning', label: '아침', icon: '🌅', from: 5, to: 10 },
  { id: 'day', label: '낮', icon: '☀️', from: 10, to: 14 },
  { id: 'afternoon', label: '오후', icon: '🌇', from: 14, to: 17 },
  { id: 'evening', label: '저녁', icon: '🌙', from: 17, to: 29 },
];

export function periodForHour(h) {
  const hh = h < 5 ? h + 24 : h;
  return PERIODS.find((p) => hh >= p.from && hh < p.to).id;
}

const P = {
  morning: { top: '#8ec5f5', horizon: '#ffd7c4', bottom: '#f3e6e6', sun: '#fff0dc', sunI: 2.1, sunEl: 18, sunAz: 60, hemiSky: '#d6e9ff', hemiGround: '#f1e2d6', hemiI: 1.25, fog: '#e6eef8', lights: 0.25, stars: 0, disc: '#fff3d6' },
  day: { top: '#56aef5', horizon: '#cfeeff', bottom: '#eaf4ff', sun: '#ffffff', sunI: 2.5, sunEl: 52, sunAz: 20, hemiSky: '#dff0ff', hemiGround: '#f4efe8', hemiI: 1.35, fog: '#dcefff', lights: 0, stars: 0, disc: '#ffffff' },
  afternoon: { top: '#6b9fe0', horizon: '#ffc48c', bottom: '#f6dcc4', sun: '#ffcf9a', sunI: 2.0, sunEl: 16, sunAz: -55, hemiSky: '#ffe2c4', hemiGround: '#e9d6c6', hemiI: 1.1, fog: '#f4ddc8', lights: 0.55, stars: 0, disc: '#ffd29a' },
  evening: { top: '#1b2152', horizon: '#5a4a92', bottom: '#2f3364', sun: '#b4c4ff', sunI: 0.95, sunEl: 40, sunAz: -30, hemiSky: '#8a93e0', hemiGround: '#4a4468', hemiI: 1.45, fog: '#2c3263', lights: 1, stars: 1, disc: '#f3f0ff' },
};

const KEYS_C = ['top', 'horizon', 'bottom', 'sun', 'hemiSky', 'hemiGround', 'fog', 'disc'];
const KEYS_N = ['sunI', 'sunEl', 'sunAz', 'hemiI', 'lights', 'stars'];

function toState(p) {
  const s = {};
  for (const k of KEYS_C) s[k] = new THREE.Color(p[k]);
  for (const k of KEYS_N) s[k] = p[k];
  return s;
}

/** 시간대 컨트롤러: set(id) 하면 1.5초에 걸쳐 부드럽게 바뀜 */
export function createTimeOfDay({ scene, sky, sun, hemi, stars, world }) {
  let cur = toState(P.day), from = null, to = null, t = 1, id = null;
  function apply(s) {
    const u = sky.material.uniforms;
    u.top.value.copy(s.top); u.horizon.value.copy(s.horizon); u.bottom.value.copy(s.bottom); u.disc.value.copy(s.disc);
    const dir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - s.sunEl), THREE.MathUtils.degToRad(s.sunAz));
    u.sunDir.value.copy(dir);
    sun.position.copy(dir).multiplyScalar(60);
    sun.color.copy(s.sun); sun.intensity = s.sunI;
    hemi.color.copy(s.hemiSky); hemi.groundColor.copy(s.hemiGround); hemi.intensity = s.hemiI;
    scene.fog.color.copy(s.fog);
    stars.material.opacity = s.stars;
    stars.visible = s.stars > 0.01;
    world.setLights(s.lights);
  }
  function lerpState(a, b, f) {
    const s = {};
    for (const k of KEYS_C) s[k] = a[k].clone().lerp(b[k], f);
    for (const k of KEYS_N) s[k] = a[k] + (b[k] - a[k]) * f;
    return s;
  }
  return {
    get id() { return id; },
    set(next, instant = false) {
      if (next === id) return;
      id = next;
      from = cur; to = toState(P[next]); t = instant ? 1 : 0;
      if (instant) { cur = to; apply(cur); }
    },
    update(dt) {
      if (t >= 1 || !to) return false;
      t = Math.min(1, t + dt / 1.5);
      const e = t * t * (3 - 2 * t);
      cur = lerpState(from, to, e); apply(cur);
      return true;
    },
  };
}
