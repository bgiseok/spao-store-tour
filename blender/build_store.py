# ─────────────────────────────────────────────────────────────
# 크리스마스 마을의 스파오 매장 건물 — 보송보송 스타일
#   실행: Blender -b --factory-startup -P blender/build_store.py
#   결과: assets/toon/store.glb (+ blender/store.blend)
#   StoreShell : 벽·기단·창틀·차양·문틀·화분·랜턴·화환·실내 벽 마감
#   StoreFront : 정면 벽·창틀·차양·문틀·화환·랜턴 (실내에선 숨김)
#   StoreRoof  : 빨간 윗단(골강판)·눈 지붕·고드름·간판판·천장·천장등 (실내에선 숨김)
# 치수는 toon/src/world.js 의 BLD 와 같음 (three.js 좌표: x 좌우, y 위, +z 정면)
#   x -10~10, z -8~6, 1층 높이 4.6, 윗단 꼭대기 8.2, 문 폭 ±1.7, 창 x 2.6~8.8 / 높이 0.7~3.5
# ─────────────────────────────────────────────────────────────
import bpy, math, os, random, bmesh
from mathutils import Vector

random.seed(8)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'toon', 'store.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene

X0, X1, Z0, Z1, H, TOP, T, DOOR = -10, 10, -8, 6, 4.6, 8.2, 0.35, 1.7
WX0, WX1, WY0, WY1 = 2.6, 8.8, 0.7, 3.5

def P(x, y, z):
    """three.js 좌표 → Blender 좌표"""
    return (x, -z, y)

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
MATS = {}
def mat(name, hexcol, rough=0.9):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*lin(hexcol), 1); b.inputs['Roughness'].default_value = rough
    MATS[name] = m; return m

BRICK = mat('brick', '#f4e3cc'); CREAM = mat('wallInner', '#fff6ea'); TRIM = mat('trim', '#fffdf8')
STONE = mat('stone', '#cfc3b4'); WOOD = mat('wood', '#c98d58'); WOOD_D = mat('woodDark', '#8a5a39')
REDP = mat('redPanel', '#dd3442'); RIB = mat('redRib', '#c42a37'); SNOW = mat('snow', '#f6f9ff')
ICE = mat('ice', '#dff1ff', 0.2); AWN_R = mat('awnRed', '#d93a43'); AWN_W = mat('awnWhite', '#fbf6ec')
IRON = mat('iron', '#2e4a44'); GLOW = mat('lampGlass', '#fff1c8'); PINE = mat('pine', '#2f8a5e')
GREEN = mat('wreath', '#2f7d4f'); RED = mat('red', '#d93a43'); GOLD = mat('gold', '#e8b84a', 0.4)
SIGN = mat('signBoard', '#ffffff'); CEIL = mat('ceiling', '#fffaf2'); CLAMP = mat('ceilLamp', '#fff6dc')
MAT_RED = mat('doorMat', '#c8323d')

LUMP = bpy.data.textures.new('lump', 'CLOUDS'); LUMP.noise_scale = 0.6; LUMP.noise_depth = 1
FUZZ = bpy.data.textures.new('fuzz', 'CLOUDS'); FUZZ.noise_scale = 0.12

def sel(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def smooth(o):
    for p in o.data.polygons: p.use_smooth = True
    return o
def setmat(o, m): o.data.materials.clear(); o.data.materials.append(m); return o
def apply_all(o):
    sel(o); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for md in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)
    return o
def bevel(o, w, seg=3):
    md = o.modifiers.new('b', 'BEVEL'); md.width = w; md.segments = seg; md.limit_method = 'ANGLE'; return o
def disp(o, t, s):
    md = o.modifiers.new('d', 'DISPLACE'); md.texture = t; md.strength = s; md.mid_level = 0.5; return o
def sub(o, lv=1):
    md = o.modifiers.new('s', 'SUBSURF'); md.levels = lv; md.render_levels = lv; return o
def world_uv(o, size=2.0):
    """벽돌 텍스처가 늘어나지 않도록 실제 크기 기준 UV"""
    apply_all(o); sel(o)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.cube_project(cube_size=size, correct_aspect=False, clip_to_bounds=False, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    return o

def box3(m, x0, x1, y0, y1, z0, z1, bev=0.03, seg=3):
    """three.js 좌표의 축 정렬 상자"""
    bpy.ops.mesh.primitive_cube_add(size=1, location=P((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    o = bpy.context.object; o.scale = (abs(x1 - x0), abs(z1 - z0), abs(y1 - y0))
    sel(o); bpy.ops.object.transform_apply(scale=True)
    if bev: bevel(o, bev, seg)
    return smooth(setmat(o, m))
def cyl3(m, x, y, z, r, d, verts=24, rot=(0, 0, 0), r2=None, bev=0):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d, location=P(x, y, z), rotation=rot)
    else: bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=d, location=P(x, y, z), rotation=rot)
    o = bpy.context.object
    if bev: bevel(o, bev)
    return smooth(setmat(o, m))
def sph3(m, x, y, z, r, s=(1, 1, 1), seg=20, ring=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=ring, radius=r, location=P(x, y, z))
    o = bpy.context.object; o.scale = (s[0], s[2], s[1]); return smooth(setmat(o, m))
def blob3(m, x, y, z, r, s=(1, 1, 1), noise=0.06, lv=3):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=lv, radius=r, location=P(x, y, z))
    o = bpy.context.object; o.scale = (s[0], s[2], s[1]); sel(o); bpy.ops.object.transform_apply(location=False, scale=True)
    disp(o, LUMP, noise); return smooth(setmat(o, m))
def torus3(m, x, y, z, R, r, rot=(0, 0, 0), s=(1, 1, 1)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=40, minor_segments=12, location=P(x, y, z), rotation=rot)
    o = bpy.context.object; o.scale = s; return smooth(setmat(o, m))

def asset(name, parts):
    for p in parts: apply_all(p)
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.object; o.name = name + '_mesh'; o.data.name = name
    scn.cursor.location = (0, 0, 0); bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    root = bpy.data.objects.new(name, None); scn.collection.objects.link(root); o.parent = root
    return root

FRONT = Z1  # 정면 바깥면 z
# ═════════════════════════ 1. 벽체 (StoreShell) ═════════════════════════
S = []
# 벽 (벽돌 재질, 실제 크기 UV)
walls = [
    box3(BRICK, X0, X1, 0, H, Z0, Z0 + T, 0.02),                 # 뒤
    box3(BRICK, X0, X0 + T, 0, H, Z0, Z1, 0.02),                 # 왼쪽
    box3(BRICK, X1 - T, X1, 0, H, Z0, Z1, 0.02),                 # 오른쪽
]
for s in (-1, 1):
    a, b = sorted((s * DOOR, s * WX0)); walls.append(box3(BRICK, a, b, 0, H, Z1 - T, Z1, 0.02))       # 문 옆 기둥벽
    a, b = sorted((s * WX1, s * X1)); walls.append(box3(BRICK, a, b, 0, H, Z1 - T, Z1, 0.02))          # 모서리 벽
    a, b = sorted((s * WX0, s * WX1))
    walls.append(box3(BRICK, a, b, 0, WY0, Z1 - T, Z1, 0.02))                                          # 창 아래
    walls.append(box3(BRICK, a, b, WY1, H, Z1 - T, Z1, 0.02))                                          # 창 위
walls.append(box3(BRICK, -DOOR, DOOR, 3.1, H, Z1 - T, Z1, 0.02))                                       # 문 위
for w in walls: world_uv(w, 2.0)
S += walls
# 돌 기단 (바깥 둘레 아래쪽, 살짝 튀어나옴)
for (x0, x1, z0, z1) in [(X0 - 0.08, X1 + 0.08, Z0 - 0.08, Z0 + 0.1), (X0 - 0.08, X0 + 0.1, Z0 - 0.08, Z1 + 0.08), (X1 - 0.1, X1 + 0.08, Z0 - 0.08, Z1 + 0.08),
                         (X0 - 0.08, -DOOR, Z1 - 0.1, Z1 + 0.08), (DOOR, X1 + 0.08, Z1 - 0.1, Z1 + 0.08)]:
    S.append(box3(STONE, x0, x1, 0, 0.45, z0, z1, 0.05))
# 기둥 장식 (모서리·문 옆·창 사이) + 처마 아래 흰 몰딩
for x in (X0 + 0.05, -WX1 - 0.15, -DOOR - 0.45, DOOR + 0.45, WX1 + 0.15, X1 - 0.05):
    S.append(box3(TRIM, x - 0.2, x + 0.2, 0.4, H - 0.1, FRONT - 0.05, FRONT + 0.1, 0.05))
    S.append(box3(TRIM, x - 0.26, x + 0.26, 0.3, 0.55, FRONT - 0.05, FRONT + 0.16, 0.05))
S.append(box3(TRIM, X0 - 0.1, X1 + 0.1, H - 0.35, H, FRONT - 0.1, FRONT + 0.15, 0.06))
for x in (X0, X1):
    S.append(box3(TRIM, x - 0.12, x + 0.12, H - 0.35, H, Z0, Z1, 0.06))

# 창: 두툼한 흰 창틀 + 가운데 창살 + 가로살 + 눈 쌓인 창턱 + 화분 상자
for s in (-1, 1):
    a, b = sorted((s * WX0, s * WX1)); cx = (a + b) / 2
    fz0, fz1 = FRONT - 0.05, FRONT + 0.14
    S.append(box3(TRIM, a - 0.12, a + 0.08, WY0, WY1, fz0, fz1, 0.04))
    S.append(box3(TRIM, b - 0.08, b + 0.12, WY0, WY1, fz0, fz1, 0.04))
    S.append(box3(TRIM, a - 0.12, b + 0.12, WY1 - 0.06, WY1 + 0.14, fz0, fz1, 0.04))
    S.append(box3(TRIM, cx - 0.06, cx + 0.06, WY0, WY1, fz0, fz1 - 0.03, 0.03))
    S.append(box3(TRIM, a, b, 2.65, 2.75, fz0, fz1 - 0.03, 0.03))
    S.append(box3(TRIM, a - 0.25, b + 0.25, WY0 - 0.12, WY0 + 0.02, FRONT - 0.05, FRONT + 0.32, 0.04))   # 창턱
    S.append(blob3(SNOW, cx, WY0 + 0.04, FRONT + 0.16, 0.5, ((b - a + 0.4) / 1.0, 0.12, 0.32), 0.02, 2))
    # 화분 상자 + 작은 상록수 가지 + 빨간 열매
    S.append(box3(WOOD, a + 0.1, b - 0.1, 0.12, WY0 - 0.14, FRONT + 0.06, FRONT + 0.5, 0.04))
    for i in range(9):
        px = a + 0.4 + i * (b - a - 0.8) / 8
        S.append(blob3(PINE, px, WY0 - 0.02, FRONT + 0.28, 0.24, (1.2, 0.8, 0.9), 0.06, 2))
        if i % 2 == 0: S.append(sph3(RED, px + 0.1, WY0 + 0.1, FRONT + 0.46, 0.05, seg=10, ring=6))
    S.append(blob3(SNOW, cx, WY0 + 0.12, FRONT + 0.3, 0.5, ((b - a) / 1.0, 0.08, 0.3), 0.02, 2))
    # 줄무늬 차양: 기울어진 판 + 아래 물결 가장자리
    n = 12; w = (b - a + 0.4) / n
    for i in range(n):
        x0 = a - 0.2 + i * w
        bpy.ops.mesh.primitive_cube_add(size=1, location=P(x0 + w / 2, WY1 + 0.55, FRONT + 0.55))
        o = bpy.context.object; o.scale = (w * 0.999, 1.15, 0.06); o.rotation_euler = (math.radians(-28), 0, 0)
        sel(o); bpy.ops.object.transform_apply(scale=True, rotation=True); bevel(o, 0.015, 2)
        S.append(smooth(setmat(o, AWN_R if i % 2 == 0 else AWN_W)))
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=w / 2, depth=0.05, location=P(x0 + w / 2, WY1 + 0.22, FRONT + 1.08), rotation=(math.radians(90), 0, 0))
        o = bpy.context.object; o.scale = (1, 1, 1)
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0), plane_no=(0, 1, 0), clear_outer=True)  # 아래쪽 반원만
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
        bm.to_mesh(o.data); bm.free()
        S.append(smooth(setmat(o, AWN_R if i % 2 == 0 else AWN_W)))
    S.append(blob3(SNOW, cx, WY1 + 0.86, FRONT + 0.42, 0.5, ((b - a + 0.5) / 1.0, 0.1, 0.5), 0.03, 2))

# 문틀 (두툼한 흰 아치형 느낌) + 문 위 화환 + 매트
S.append(box3(TRIM, -DOOR - 0.22, -DOOR + 0.02, 0, 3.15, FRONT - 0.05, FRONT + 0.16, 0.05))
S.append(box3(TRIM, DOOR - 0.02, DOOR + 0.22, 0, 3.15, FRONT - 0.05, FRONT + 0.16, 0.05))
S.append(box3(TRIM, -DOOR - 0.3, DOOR + 0.3, 3.05, 3.35, FRONT - 0.05, FRONT + 0.2, 0.06))
bpy.ops.mesh.primitive_torus_add(major_radius=0.62, minor_radius=0.2, major_segments=48, minor_segments=14, location=P(0, 3.95, FRONT + 0.22), rotation=(math.radians(90), 0, 0))
wr = bpy.context.object; sub(wr, 1); disp(wr, FUZZ, 0.09); S.append(smooth(setmat(wr, GREEN)))
for i in range(12):
    a_ = i / 12 * math.pi * 2
    S.append(sph3(RED if i % 3 else GOLD, math.cos(a_) * 0.62, 3.95 + math.sin(a_) * 0.62, FRONT + 0.4, 0.055, seg=10, ring=6))
for sx in (-1, 1):
    S.append(torus3(RED, sx * 0.13, 3.3, FRONT + 0.42, 0.13, 0.045, rot=(math.radians(90), math.radians(sx * 30), 0), s=(1, 1, 0.75)))
    S.append(box3(RED, sx * 0.1 - 0.04, sx * 0.1 + 0.04, 2.95, 3.25, FRONT + 0.4, FRONT + 0.44, 0.015))
S.append(box3(MAT_RED, -1.3, 1.3, 0, 0.04, FRONT + 0.2, FRONT + 1.4, 0.015))
S.append(box3(TRIM, -1.15, 1.15, 0.005, 0.045, FRONT + 1.2, FRONT + 1.28, 0.01))
# 문 옆 벽 랜턴
for s in (-1, 1):
    x = s * (DOOR + 0.45)
    S.append(box3(IRON, x - 0.05, x + 0.05, 2.35, 2.45, FRONT + 0.1, FRONT + 0.35, 0.01))
    S.append(box3(IRON, x - 0.13, x + 0.13, 2.05, 2.1, FRONT + 0.3, FRONT + 0.56, 0.01))
    S.append(box3(GLOW, x - 0.1, x + 0.1, 2.1, 2.42, FRONT + 0.33, FRONT + 0.53, 0.02))
    S.append(cyl3(IRON, x, 2.52, FRONT + 0.43, 0.2, 0.18, verts=4, r2=0.02, rot=(0, 0, math.radians(45))))
# 문 옆 나무통 화분 + 작은 트리
for s in (-1, 1):
    x, z = s * 2.15, FRONT + 0.75
    S.append(cyl3(WOOD, x, 0.3, z, 0.36, 0.6, verts=24, bev=0.03))
    for y in (0.12, 0.48): S.append(torus3(IRON, x, y, z, 0.365, 0.025))
    for r, h, y in ((0.5, 0.7, 0.85), (0.38, 0.6, 1.25), (0.24, 0.5, 1.6)):
        S.append(cyl3(PINE, x, y, z, r, h, verts=16, r2=0.02))
        S.append(cyl3(SNOW, x, y + 0.15, z, r * 0.55, h * 0.4, verts=16, r2=0.02))
    S.append(sph3(GOLD, x, 1.9, z, 0.06))
    S.append(torus3(RED, x, 0.62, z + 0.36, 0.08, 0.03, rot=(math.radians(90), 0, 0)))

# 실내 마감: 크림색 벽 + 나무 징두리 판 + 걸레받이
IN = 0.02
S.append(box3(CREAM, X0 + T, X1 - T, 0.02, H - 0.02, Z0 + T, Z0 + T + IN, 0))
S.append(box3(CREAM, X0 + T, X0 + T + IN, 0.02, H - 0.02, Z0 + T, Z1 - T, 0))
S.append(box3(CREAM, X1 - T - IN, X1 - T, 0.02, H - 0.02, Z0 + T, Z1 - T, 0))
for (x0, x1, z0, z1) in [(X0 + T, X1 - T, Z0 + T, Z0 + T + 0.06), (X0 + T, X0 + T + 0.06, Z0 + T, Z1 - T), (X1 - T - 0.06, X1 - T, Z0 + T, Z1 - T)]:
    S.append(box3(WOOD, x0, x1, 0.02, 1.0, z0, z1, 0.01))
    S.append(box3(WOOD_D, x0 - 0.01 * (x1 - x0 < 1), x1, 0.95, 1.05, z0, z1 + 0.02 * (z1 - z0 < 1), 0.01))
for s in (-1, 1):  # 정면 안쪽
    for (a, b) in (sorted((s * DOOR, s * WX0)), sorted((s * WX1, s * (X1 - T)))):
        S.append(box3(CREAM, a, b, 0.02, H - 0.02, Z1 - T - IN, Z1 - T, 0))
# 정면 파사드는 따로 (실내에 있을 땐 지붕과 함께 숨겨 위에서 진열이 보이게)
F, B = [], []
for o in S:
    apply_all(o)
    zmin = min(-(o.matrix_world @ Vector(c)).y for c in o.bound_box)  # three.js z 최솟값
    (F if zmin >= Z1 - T - 0.06 else B).append(o)
asset('StoreShell', B)
asset('StoreFront', F)

# ═════════════════════════ 2. 지붕·윗단 (StoreRoof) ═════════════════════════
R = []
OV = 0.4
R.append(box3(REDP, X0 - OV, X1 + OV, H, TOP, Z0 - OV, Z1 + OV, 0.3, 5))
# 세로 골 (네 면)
step = 0.5
x = X0 - OV + 0.35
while x < X1 + OV - 0.3:
    for zf, sgn in ((Z1 + OV, 1), (Z0 - OV, -1)):
        R.append(box3(RIB, x - 0.06, x + 0.06, H + 0.35, TOP - 0.35, zf - 0.02 * sgn, zf + 0.05 * sgn, 0.025, 2))
    x += step
z = Z0 - OV + 0.35
while z < Z1 + OV - 0.3:
    for xf, sgn in ((X1 + OV, 1), (X0 - OV, -1)):
        R.append(box3(RIB, xf - 0.02 * sgn, xf + 0.05 * sgn, H + 0.35, TOP - 0.35, z - 0.06, z + 0.06, 0.025, 2))
    z += step
# 위아래 흰 띠
for y0, y1 in ((H, H + 0.28), (TOP - 0.28, TOP)):
    R.append(box3(TRIM, X0 - OV - 0.06, X1 + OV + 0.06, y0, y1, Z0 - OV - 0.06, Z1 + OV + 0.06, 0.1, 3))
# 눈 지붕 (두툼하고 몽글몽글) + 흘러내린 방울 + 고드름
bpy.ops.mesh.primitive_cube_add(size=1, location=P(0, TOP + 0.22, (Z0 + Z1) / 2))
cap = bpy.context.object; cap.scale = (X1 - X0 + 2 * OV + 0.5, Z1 - Z0 + 2 * OV + 0.5, 0.6)
sel(cap); bpy.ops.object.transform_apply(scale=True); bevel(cap, 0.28, 4); sub(cap, 2); disp(cap, LUMP, 0.12)
R.append(smooth(setmat(cap, SNOW)))
def drips(edge_pts, n):
    for i in range(n):
        f = (i + 0.5) / n
        p = edge_pts[0].lerp(edge_pts[1], f)
        if random.random() < 0.8:
            R.append(blob3(SNOW, p.x, TOP - 0.05, p.z, 0.3, (random.uniform(1.0, 1.6), random.uniform(0.6, 1.3), 0.6), 0.03, 2))
        if random.random() < 0.45:
            L = random.uniform(0.25, 0.6)
            R.append(cyl3(ICE, p.x + random.uniform(-0.2, 0.2), TOP - 0.25 - L / 2, p.z, 0.05, L, verts=8, r2=0.004))
E = OV + 0.22
drips((Vector((X0 - E, 0, Z1 + E)), Vector((X1 + E, 0, Z1 + E))), 30)
for xe in (X0 - E, X1 + E): drips((Vector((xe, 0, Z0 - E)), Vector((xe, 0, Z1 + E))), 18)
# 간판판: 빨간 테두리 + 흰 둥근 판 (로고는 three.js 에서 붙임) + 양옆 리본
SIGN_Y = (H + TOP) / 2 + 0.05
bpy.ops.mesh.primitive_cube_add(size=1, location=P(0, SIGN_Y, Z1 + OV + 0.12))
sb = bpy.context.object; sb.scale = (6.7, 0.18, 2.5); sel(sb); bpy.ops.object.transform_apply(scale=True); bevel(sb, 0.7, 8)
R.append(smooth(setmat(sb, RIB)))
bpy.ops.mesh.primitive_cube_add(size=1, location=P(0, SIGN_Y, Z1 + OV + 0.24))
sb = bpy.context.object; sb.scale = (6.4, 0.16, 2.25); sel(sb); bpy.ops.object.transform_apply(scale=True); bevel(sb, 0.6, 8)
R.append(smooth(setmat(sb, SIGN)))
for s in (-1, 1):
    bx = s * 3.75
    for sx in (-1, 1): R.append(torus3(GREEN, bx + sx * 0.2, SIGN_Y + 0.85, Z1 + OV + 0.3, 0.2, 0.07, rot=(math.radians(90), 0, 0), s=(1, 0.75, 1)))
    R.append(sph3(RED, bx, SIGN_Y + 0.85, Z1 + OV + 0.36, 0.09))
    for sx in (-1, 1): R.append(sph3(RED, bx + sx * 0.12, SIGN_Y + 0.62, Z1 + OV + 0.33, 0.06))
# 천장 + 동그란 천장등 (실내에서 지붕과 함께 숨김)
R.append(box3(CEIL, X0 + T, X1 - T, H - 0.06, H - 0.01, Z0 + T, Z1 - T, 0))
for i in range(3):
    for z in (-4, 1.5):
        lx = X0 + (X1 - X0) * (i + 0.5) / 3
        R.append(cyl3(CLAMP, lx, H - 0.1, z, 0.55, 0.08, verts=32))
        R.append(torus3(TRIM, lx, H - 0.1, z, 0.56, 0.04))
asset('StoreRoof', R)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'store.blend'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True)
print('STORE OK', OUT, sum(len(o.data.polygons) for o in scn.objects if o.type == 'MESH'), 'faces')
