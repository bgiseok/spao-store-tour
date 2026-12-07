// ─────────────────────────────────────────────────────────────
// 매장 레이아웃 설정
// 구역을 추가하려면 ZONES 배열에 항목을 하나 더 넣고,
// products.js 에 같은 id 로 상품 목록을 추가하면 됩니다.
// (단위: m, 매장 중심이 원점, +z 방향이 정면 입구)
// ─────────────────────────────────────────────────────────────

export const BUILDING = {
  width: 40,          // x 방향
  depth: 28,          // z 방향
  baseHeight: 5,      // 회색 기단(1층) 높이
  totalHeight: 14,    // 빨간 박스 상단
  ceiling: 4.6,       // 1층 천장 높이
  wall: 0.3,
  overhang: 0.6,      // 빨간 박스가 기단보다 튀어나온 정도
  glass: { x0: -14, x1: 14 },          // 정면 유리 쇼윈도 구간
  door: { x0: -3, x1: 3, height: 3.2 }, // 입구 (뚫린 구간)
};

// 매장이 올라앉은 단(포디움). 광장 = 높이 0, 바깥 도로·보도 = -height.
// blender/build_exterior.py 의 PH / PX0.. / SX0.. 와 같은 값이어야 함
export const PODIUM = {
  height: 1.5,
  x0: -40, x1: 40, z0: -20, z1: 27,
  stair: { x0: -4, x1: 4, run: 0.3, rise: 0.15, steps: 9 }, // 정면 계단 (z1 에서 +z 방향으로 내려감)
};

// 시작 위치: 길 건너편 보도. yaw 0 = 매장을 바라봄(-z)
export const START = { x: 6, z: 48, yaw: 0.12 };

// 1층 구역. x0~x1, z0~z1 은 구역 경계 (HUD·미니맵·배치에 사용)
export const ZONES = [
  {
    id: 'women',
    label: 'WOMEN',
    labelKo: '여성',
    x0: -19.85, x1: -7, z0: -9.8, z1: 13.85,
    floor: '#e3ddd5',
    fixtures: 'racks',      // racks | tables | mixed
    wallRail: 'left',       // 옆 벽면 행거 (left | right | null)
    palette: ['#efe7dc', '#c7b5a1', '#7c8873', '#2f3a4b', '#d6c0c6', '#f7f5f0', '#8c3b3b'],
  },
  {
    id: 'men',
    label: 'MEN',
    labelKo: '남성',
    x0: -7, x1: 7, z0: -9.8, z1: 13.85,
    floor: '#dcdcda',
    fixtures: 'tables',
    aisle: [-2.2, 2.2],     // 입구에서 이어지는 중앙 통로 (비워둠)
    wallRail: null,
    palette: ['#1f2b3d', '#5b6470', '#a9afb5', '#e9e7e1', '#4a5a3f', '#7a5a3c', '#111214'],
  },
  {
    id: 'kids',
    label: 'KIDS',
    labelKo: '키즈',
    x0: 7, x1: 19.85, z0: -9.8, z1: 13.85,
    floor: '#e6e1d6',
    fixtures: 'mixed',
    wallRail: 'right',
    palette: ['#f2c94c', '#7fb3d5', '#f4a7a3', '#9ccc9c', '#ffffff', '#e2574c', '#3d5a80'],
  },
];
