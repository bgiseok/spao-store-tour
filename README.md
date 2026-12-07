# SPAO 가상 매장 투어 (프로토타입)

외관에서 출발해 매장 1층(WOMEN · MEN · KIDS)을 키보드나 터치로 걸어 다니는 Three.js 웹 투어.

- 실행: 정적 서버로 이 폴더를 열면 됨 (`python3 -m http.server 8743`)
- 조작: WASD 이동 · Shift 빠르게 · 마우스 시점 · E 상품 보기 · 1/2/3 구역 · 0 외관 / 모바일은 왼쪽 드래그 이동, 오른쪽 드래그 시점
- 구역 추가: `src/config.js` 의 `ZONES`
- 상품 재수집: `python3 tools/fetch_products.py` (스파오몰 랭킹)
- 외관 모델: `blender/build_exterior.py` → `assets/models/exterior.glb`
