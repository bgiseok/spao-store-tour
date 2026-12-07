// ─────────────────────────────────────────────────────────────
// 성능 최적화: 움직이지 않는 메쉬를 재질별로 합쳐 드로우콜을 줄임
// (4천여 개 → 수백 개). 화면 밖 컬링이 유지되도록 24m 격자 단위로 묶음.
// 제외: 클릭 가능한 상품(userData.product), 움직이는 것(userData.dynamic),
//       InstancedMesh, 투명 재질, 다중 재질, 숨긴 메쉬
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CELL = 24;

function isExcluded(o) {
  for (let p = o; p; p = p.parent) {
    if (!p.visible) return true;
    if (p.userData && (p.userData.product || p.userData.dynamic)) return true;
  }
  return false;
}

function prep(mesh) {
  let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  g.morphAttributes = {};
  g.clearGroups();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  g.applyMatrix4(mesh.matrixWorld);
  if (mesh.matrixWorld.determinant() < 0) { // 거울 스케일이면 삼각형 감김 방향 되돌리기
    for (const name of ['position', 'normal', 'uv']) {
      const a = g.attributes[name], s = a.itemSize, arr = a.array;
      for (let i = 0; i < a.count; i += 3) for (let c = 0; c < s; c++) {
        const t = arr[(i + 1) * s + c]; arr[(i + 1) * s + c] = arr[(i + 2) * s + c]; arr[(i + 2) * s + c] = t;
      }
    }
  }
  return g;
}

export function mergeStatic(scene) {
  scene.updateMatrixWorld(true);
  const groups = new Map();
  const victims = [];
  const c = new THREE.Vector3();
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material)) return;
    const m = o.material;
    if (!m || m.transparent || m.vertexColors || isExcluded(o)) return;
    if (!o.geometry.attributes.position) return;
    o.geometry.computeBoundingSphere();
    c.copy(o.geometry.boundingSphere.center).applyMatrix4(o.matrixWorld);
    const key = `${m.uuid}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}|${Math.floor(c.x / CELL)},${Math.floor(c.z / CELL)}`;
    if (!groups.has(key)) groups.set(key, { m, cast: o.castShadow, recv: o.receiveShadow, list: [] });
    groups.get(key).list.push(o);
  });
  let merged = 0, removed = 0;
  for (const { m, cast, recv, list } of groups.values()) {
    if (list.length < 2) continue;
    const geo = mergeGeometries(list.map(prep), false);
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = cast; mesh.receiveShadow = recv;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    merged++;
    for (const o of list) victims.push(o);
  }
  for (const o of victims) { o.removeFromParent(); removed++; }
  return { merged, removed };
}
