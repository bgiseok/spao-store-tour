# ─────────────────────────────────────────────────────────────
# 크리스마스 마을 소품 — 우디와 같은 보송보송 스타일
#   실행: Blender -b --factory-startup -P blender/build_village.py
#   결과: assets/toon/village.glb (+ blender/village.blend)
# 각 소품은 이름 붙은 빈 오브젝트(원점 = 바닥 가운데, 정면 = -Y) 아래에 있음.
# three.js 에서 이름으로 복제해 배치하고, 재질 이름으로 질감을 입힘.
# ─────────────────────────────────────────────────────────────
import bpy, math, os, random
from mathutils import Vector, Matrix

random.seed(5)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'toon', 'village.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]

MATS = {}
def mat(name, hexcol, rough=0.9):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*lin(hexcol), 1)
    b.inputs['Roughness'].default_value = rough
    MATS[name] = m
    return m

SNOW = mat('snow', '#f6f9ff')
PINE = mat('pine', '#2f8a5e'); PINE2 = mat('pineDeep', '#24704f'); LEAF = mat('leaf', '#4a9e5c')
BARK = mat('bark', '#7b5236'); WOOD = mat('wood', '#c98d58'); WOOD_D = mat('woodDark', '#8a5a39')
IRON = mat('iron', '#2e4a44'); GLASS = mat('lampGlass', '#fff1c8'); GOLD = mat('gold', '#e8b84a', 0.4)
RED = mat('red', '#d93a43'); WHITE = mat('cream', '#fbf6ec'); GREEN = mat('wreath', '#2f7d4f')
COAL = mat('coal', '#2a2523', 0.5); CARROT = mat('carrot', '#f08a2c'); STONE = mat('stone', '#cfc3b4')
GIFTS = [(mat('giftBlue', '#4f8fe0'), mat('ribbonWhite', '#fbf6ec')), (mat('giftYellow', '#f2c14e'), mat('ribbonRed', '#d93a43')), (mat('giftRed', '#d93a43'), mat('ribbonGold', '#e8b84a')), (mat('giftGreen', '#5fae6a'), mat('ribbonRed', '#d93a43'))]

def tex(name, scale, depth=2):
    t = bpy.data.textures.new(name, 'CLOUDS'); t.noise_scale = scale; t.noise_depth = depth; return t
CLUMP = tex('clump', 0.35); FUZZ = tex('fuzz', 0.06); LUMP = tex('lump', 0.5, 1)

def sel(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def smooth(o):
    for p in o.data.polygons: p.use_smooth = True
    return o
def setmat(o, m):
    o.data.materials.clear(); o.data.materials.append(m); return o
def apply_all(o):
    sel(o); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for md in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)
    return o
def sub(o, lv=1, simple=False):
    md = o.modifiers.new('sub', 'SUBSURF'); md.levels = lv; md.render_levels = lv
    if simple: md.subdivision_type = 'SIMPLE'
    return o
def disp(o, t, s, mid=0.5):
    md = o.modifiers.new('d', 'DISPLACE'); md.texture = t; md.strength = s; md.mid_level = mid; return o
def bevel(o, w, seg=3):
    md = o.modifiers.new('b', 'BEVEL'); md.width = w; md.segments = seg; md.limit_method = 'ANGLE'; return o

def cube(m, loc, size, bev=0.02, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object; o.scale = size
    sel(o); bpy.ops.object.transform_apply(scale=True)
    if bev: bevel(o, bev)
    return smooth(setmat(o, m))
def cyl(m, loc, r, d, verts=24, rot=(0, 0, 0), bev=0.0, r2=None):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d, location=loc, rotation=rot)
    else: bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=d, location=loc, rotation=rot)
    o = bpy.context.object
    if bev: bevel(o, bev)
    return smooth(setmat(o, m))
def sphere(m, loc, r, s=(1, 1, 1), seg=32, ring=20):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=ring, radius=r, location=loc)
    o = bpy.context.object; o.scale = s
    return smooth(setmat(o, m))
def blob(m, loc, r, s=(1, 1, 1), sub_lv=3, noise=0.12, t=None):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub_lv, radius=r, location=loc)
    o = bpy.context.object; o.scale = s
    sel(o); bpy.ops.object.transform_apply(location=False, scale=True)
    disp(o, t or LUMP, noise)
    return smooth(setmat(o, m))
def torus(m, loc, R, r, rot=(0, 0, 0), s=(1, 1, 1), seg=40):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=seg, minor_segments=12, location=loc, rotation=rot)
    o = bpy.context.object; o.scale = s
    return smooth(setmat(o, m))
def tube(m, pts, r, res=3):
    cu = bpy.data.curves.new('t', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = res; cu.use_fill_caps = True
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for k, v in enumerate(pts): sp.points[k].co = (*v, 1)
    ob = bpy.data.objects.new('t', cu); scn.collection.objects.link(ob)
    sel(ob); bpy.ops.object.convert(target='MESH')
    return smooth(setmat(bpy.context.object, m))

ASSET_X = [0]
def asset(name, parts):
    """부품들을 하나로 합쳐 이름 붙은 빈 오브젝트 아래에 둠 (나란히 늘어놓아 .blend 에서 보기 쉽게)"""
    for p in parts: apply_all(p)
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1: bpy.ops.object.join()
    o = bpy.context.object; o.name = name + '_mesh'; o.data.name = name
    scn.cursor.location = (0, 0, 0); bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    root = bpy.data.objects.new(name, None); scn.collection.objects.link(root)
    o.parent = root
    root.location.x = ASSET_X[0]; ASSET_X[0] += 6
    return root

def skirt(m, r, h, z0, verts=48, wave=9, wave_amp=0.09, droop=0.18, clump=0.1, lv=2, final_sub=1):
    """물결치는 치마 모양 원뿔 (트리 한 층)"""
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=0.02, depth=h, location=(0, 0, z0 + h / 2))
    o = bpy.context.object
    sub(o, lv, simple=True); apply_all(o)
    for v in o.data.vertices:
        t = (v.co.z - z0) / h             # 0 아래 … 1 위
        a = math.atan2(v.co.y, v.co.x)
        w = 1 + wave_amp * math.sin(a * wave) * (1 - t)
        v.co.x *= w; v.co.y *= w
        rr = math.hypot(v.co.x, v.co.y)
        if t < 0.25: v.co.z -= droop * (0.25 - t) * 4 * (0.6 + 0.4 * math.sin(a * wave + 1.5))
    if final_sub: sub(o, final_sub)
    disp(o, CLUMP, clump)
    return smooth(setmat(o, m))

def snowcap(r, h, z0, verts=48, wave=9, drip=0.12, lv=2, final_sub=1):
    """층 윗부분에 얹힌 눈 (가장자리에 흘러내린 방울)"""
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=0.03, depth=h, location=(0, 0, z0 + h / 2))
    o = bpy.context.object
    sub(o, lv, simple=True); apply_all(o)
    for v in o.data.vertices:
        t = (v.co.z - z0) / h
        a = math.atan2(v.co.y, v.co.x)
        if t < 0.3:
            d = max(0, math.sin(a * wave * 0.5 + random.random() * 0.3)) ** 3
            v.co.z -= drip * d * (0.3 - t) / 0.3
        k = 1.04 + 0.05 * math.sin(a * wave)
        v.co.x *= k; v.co.y *= k
    if final_sub: sub(o, final_sub)
    disp(o, FUZZ, 0.02)
    return smooth(setmat(o, SNOW))

# ═══════════ 1. 큰 크리스마스 트리 (높이 ≈ 6.6) ═══════════
parts = [cyl(BARK, (0, 0, 0.75), 0.28, 1.0, r2=0.22)]
parts.append(cube(WOOD, (0, 0, 0.35), (1.5, 1.5, 0.7), 0.06))           # 나무 화분
for z in (0.12, 0.58): parts.append(cube(WOOD_D, (0, 0, z), (1.56, 1.56, 0.1), 0.03))
parts.append(cube(RED, (0, -0.79, 0.35), (1.0, 0.04, 0.16), 0.02))       # 리본띠
tiers = [(2.5, 2.0, 1.1), (2.1, 1.8, 2.25), (1.7, 1.6, 3.25), (1.25, 1.45, 4.15), (0.8, 1.2, 4.95)]
for r, h, z in tiers:
    parts.append(skirt(PINE, r, h, z, verts=44, wave=11, droop=0.22, clump=0.13, lv=2, final_sub=0))
    parts.append(snowcap(r * 0.5, h * 0.45, z + h * 0.52, verts=44, wave=9, drip=0.14, lv=2, final_sub=0))
asset('XmasTree', parts)

# ═══════════ 2. 소나무 (광장용 디테일 / 숲용 간단) ═══════════
def pine(name, tiers, verts, lv, clump, mat_=PINE, fs=1):
    ps = [cyl(BARK, (0, 0, 0.35), 0.16, 0.7, verts=12, r2=0.12)]
    for r, h, z in tiers:
        ps.append(skirt(mat_, r, h, z, verts=verts, wave=7, droop=0.12, clump=clump, lv=lv, final_sub=fs))
        ps.append(snowcap(r * 0.5, h * 0.45, z + h * 0.52, verts=verts, wave=7, drip=0.08, lv=lv, final_sub=fs))
    return asset(name, ps)
pine('PineA', [(1.25, 1.3, 0.55), (0.95, 1.15, 1.35), (0.65, 1.0, 2.05)], 28, 1, 0.08)
pine('PineB', [(1.5, 1.2, 0.5), (1.2, 1.1, 1.2), (0.9, 1.0, 1.85), (0.55, 0.85, 2.45)], 28, 1, 0.08, PINE2)
# 숲(절벽 단)용 중간 디테일: 실루엣은 같고 마지막 세분화만 뺌 (삼각형 ≈ 1/4)
pine('PineAm', [(1.25, 1.3, 0.55), (0.95, 1.15, 1.35), (0.65, 1.0, 2.05)], 28, 1, 0.08, fs=0)
pine('PineBm', [(1.5, 1.2, 0.5), (1.2, 1.1, 1.2), (0.9, 1.0, 1.85), (0.55, 0.85, 2.45)], 28, 1, 0.08, PINE2, fs=0)
pine('PineLow', [(1.25, 1.3, 0.55), (0.95, 1.15, 1.35), (0.65, 1.0, 2.05)], 14, 1, 0.06, fs=0)

# ═══════════ 3. 둥근 나무 / 덤불 / 눈 더미 ═══════════
ps = [cyl(BARK, (0, 0, 0.6), 0.17, 1.2, verts=12, r2=0.13)]
ps.append(blob(LEAF, (0, 0, 1.75), 1.0, (1.15, 1.15, 1.0), 3, 0.18))
ps.append(blob(SNOW, (0, 0, 2.25), 0.9, (1.05, 1.05, 0.5), 3, 0.1))
asset('RoundTree', ps)
ps = [blob(LEAF, (0, 0, 0.35), 0.5, (1.2, 1.0, 0.8), 3, 0.1), blob(SNOW, (0, 0, 0.62), 0.42, (1.1, 0.95, 0.4), 3, 0.06)]
asset('Bush', ps)
asset('SnowMound', [blob(SNOW, (0, 0, 0), 1.0, (1.0, 1.0, 0.45), 3, 0.15)])

# ═══════════ 4. 가로등 (높이 ≈ 3.1) + 화환 ═══════════
ps = [cyl(IRON, (0, 0, 0.12), 0.26, 0.24, verts=8, bev=0.03), cyl(IRON, (0, 0, 0.3), 0.17, 0.14, verts=16, bev=0.02)]
ps.append(cyl(IRON, (0, 0, 1.4), 0.075, 2.2, verts=12, r2=0.06))
for z in (0.55, 1.6, 2.45): ps.append(torus(IRON, (0, 0, z), 0.08, 0.025))
ps.append(cube(IRON, (0, 0, 2.55), (0.36, 0.36, 0.06), 0.02))
ps.append(cube(GLASS, (0, 0, 2.8), (0.26, 0.26, 0.42), 0.04))
for sx in (-1, 1):
    for sy in (-1, 1): ps.append(cube(IRON, (sx * 0.15, sy * 0.15, 2.8), (0.04, 0.04, 0.46), 0.01))
ps.append(cyl(IRON, (0, 0, 3.12), 0.27, 0.26, verts=4, r2=0.03, rot=(0, 0, math.radians(45)), bev=0.02))
ps.append(sphere(GOLD, (0, 0, 3.27), 0.05))
ps.append(blob(SNOW, (0, 0, 3.07), 0.2, (1, 1, 0.35), 2, 0.03))
ps.append(torus(GREEN, (0, -0.1, 1.95), 0.24, 0.085, rot=(math.radians(90), 0, 0)))
for i in range(8):
    a = i / 8 * math.pi * 2
    ps.append(sphere(RED if i % 2 else GOLD, (math.cos(a) * 0.24, -0.19, 1.95 + math.sin(a) * 0.24), 0.035, seg=12, ring=8))
for sx in (-1, 1): ps.append(torus(RED, (sx * 0.07, -0.2, 1.7), 0.06, 0.022, rot=(math.radians(90), math.radians(sx * 30), 0), s=(1, 1, 0.7)))
asset('Lamp', ps)

# ═══════════ 5. 벤치 (폭 1.8) ═══════════
ps = []
for i, y in enumerate((-0.18, 0.0, 0.18)): ps.append(cube(WOOD, (0, y, 0.46), (1.8, 0.15, 0.06), 0.02))
for z in (0.72, 0.9): ps.append(cube(WOOD, (0, 0.3, z), (1.8, 0.05, 0.13), 0.02))
for sx in (-0.75, 0.75):
    ps.append(tube(IRON, [(sx, -0.24, 0), (sx, -0.22, 0.42), (sx, 0.24, 0.42), (sx, 0.32, 1.0)], 0.025))
    ps.append(tube(IRON, [(sx, 0.24, 0), (sx, 0.24, 0.42)], 0.025))
    ps.append(tube(IRON, [(sx, -0.28, 0.62), (sx, -0.2, 0.66), (sx, 0.26, 0.64)], 0.022))
ps.append(blob(SNOW, (0.1, 0, 0.52), 0.5, (1.4, 0.4, 0.12), 2, 0.03))
asset('Bench', ps)

# ═══════════ 6. 눈사람 ═══════════
ps = []
for r, z in ((0.75, 0.62), (0.56, 1.58), (0.42, 2.3)): ps.append(blob(SNOW, (0, 0, z), r, (1, 1, 0.95), 3, 0.03, FUZZ))
for sx in (-0.14, 0.14): ps.append(sphere(COAL, (sx, -0.38, 2.4), 0.05, (1, 0.6, 1.1)))
for z in (1.36, 1.6, 1.84): ps.append(sphere(COAL, (0, -0.55 + abs(z - 1.6) * 0.15, z), 0.055, (1, 0.6, 1)))
car = cyl(CARROT, (0, -0.6, 2.3), 0.07, 0.42, verts=16, r2=0.01, rot=(math.radians(90), 0, 0)); ps.append(car)
for i in range(9):
    a = math.radians(-60 + i * 15); ps.append(sphere(COAL, (math.sin(a) * 0.17, -0.37 + abs(math.sin(a)) * 0.05, 2.22 - math.cos(a) * 0.05), 0.022, seg=8, ring=6))
ps.append(torus(RED, (0, 0, 1.98), 0.36, 0.1, s=(1, 1, 0.8)))
ps.append(cube(RED, (0.22, -0.36, 1.72), (0.18, 0.08, 0.46), 0.04, rot=(0.15, 0, 0.25)))
for z in (1.78, 1.88): ps.append(cube(mat('scarfStripe', '#fbf6ec'), (0.22, -0.405, z - 0.15), (0.185, 0.02, 0.04), 0.008, rot=(0.15, 0, 0.25)))
ps.append(cyl(COAL, (0, 0, 2.86), 0.3, 0.42, verts=32, bev=0.03))
ps.append(cyl(COAL, (0, 0, 2.66), 0.46, 0.05, verts=32, bev=0.02))
ps.append(cyl(RED, (0, 0, 2.73), 0.305, 0.09, verts=32))
for s in (-1, 1):
    base = Vector((s * 0.5, 0, 1.75)); end = Vector((s * 1.2, 0.05, 2.15))
    ps.append(tube(BARK, [base, end], 0.03))
    ps.append(tube(BARK, [base.lerp(end, 0.7), base.lerp(end, 0.7) + Vector((s * 0.12, 0, 0.18))], 0.02))
asset('Snowman', ps)

# ═══════════ 7. 지팡이 사탕 (빨강·흰 띠) ═══════════
path = [Vector((0, 0, z)) for z in [i * 0.06 for i in range(15)]]
for i in range(1, 13):
    a = math.pi * i / 12
    path.append(Vector((0.14 - math.cos(a) * 0.14, 0, 0.84 + math.sin(a) * 0.14)))
path.append(Vector((0.28, 0, 0.76)))
cane = tube(WHITE, path, 0.045, 4)
cane.data.materials.append(RED)
# 길이 방향 위치로 띠 칠하기 (사선 느낌을 주려고 높이를 살짝 섞음)
cum = [0]
for i in range(1, len(path)): cum.append(cum[-1] + (path[i] - path[i - 1]).length)
for f in cane.data.polygons:
    c = f.center
    k = min(range(len(path)), key=lambda i: (path[i] - c).length)
    s = cum[k] + (c - path[k]).dot((path[min(k + 1, len(path) - 1)] - path[k]).normalized() if k < len(path) - 1 else Vector((0, 0, 0)))
    f.material_index = int((s + c.x * 0.5 + c.y * 0.5) / 0.07) % 2
asset('CandyCane', [cane])

# ═══════════ 8. 선물 상자 ═══════════
for gi, (gm, rm) in enumerate(GIFTS):
    s = [0.62, 0.5, 0.42, 0.55][gi]
    ps = [cube(gm, (0, 0, s * 0.42), (s, s, s * 0.84), s * 0.07)]
    ps.append(cube(rm, (0, 0, s * 0.42), (s * 1.02, s * 0.16, s * 0.86), 0.01))
    ps.append(cube(rm, (0, 0, s * 0.42), (s * 0.16, s * 1.02, s * 0.86), 0.01))
    for sx in (-1, 1): ps.append(torus(rm, (sx * s * 0.13, 0, s * 0.9), s * 0.13, s * 0.045, rot=(math.radians(90), math.radians(sx * 35), 0), s=(1, 1, 0.75)))
    ps.append(sphere(rm, (0, 0, s * 0.88), s * 0.06))
    asset('Gift' + 'ABCD'[gi], ps)

# ═══════════ 9. 울타리 한 칸 (길이 1.6, x 방향) ═══════════
ps = []
for x in (-0.8, 0.8):
    ps.append(cube(WHITE, (x, 0, 0.45), (0.14, 0.14, 0.9), 0.03))
    ps.append(blob(SNOW, (x, 0, 0.93), 0.11, (1, 1, 0.6), 2, 0.02))
for z in (0.32, 0.66): ps.append(cube(WHITE, (0, 0, z), (1.6, 0.07, 0.1), 0.02))
for x in (-0.48, -0.16, 0.16, 0.48):
    ps.append(cube(WHITE, (x, 0.02, 0.38), (0.1, 0.05, 0.62), 0.02))
    ps.append(cyl(WHITE, (x, 0.02, 0.72), 0.07, 0.1, verts=4, r2=0.005, rot=(math.radians(90), 0, 0)))
ps.append(blob(SNOW, (0, 0, 0.72), 0.5, (1.55, 0.12, 0.08), 2, 0.01))
asset('Fence', ps)

# ═══════════ 10. 디딤돌 3종 ═══════════
for i in range(3):
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.42, depth=0.12, location=(0, 0, 0.04))
    o = bpy.context.object; o.scale = (1 + random.random() * 0.2, 0.85 + random.random() * 0.2, 1)
    bevel(o, 0.05, 2); sub(o, 1); disp(o, LUMP, 0.05)
    asset('Stone' + 'ABC'[i], [smooth(setmat(o, STONE))])

# ═══════════ 11. 트리 별 (따로: JS 에서 빛나게·회전) ═══════════
st = bpy.data.curves.new('star', 'CURVE'); st.dimensions = '2D'; st.extrude = 0.08; st.bevel_depth = 0.04; st.bevel_resolution = 3
sp = st.splines.new('POLY'); sp.points.add(9); sp.use_cyclic_u = True
for i in range(10):
    a = i / 10 * math.pi * 2 + math.pi / 2; r = 0.6 if i % 2 == 0 else 0.27
    sp.points[i].co = (math.cos(a) * r, math.sin(a) * r, 0, 1)
so = bpy.data.objects.new('star', st); scn.collection.objects.link(so)
so.rotation_euler = (math.radians(90), 0, 0)
sel(so); bpy.ops.object.convert(target='MESH'); so = bpy.context.object; smooth(setmat(so, mat('starGlow', '#ffd84a', 0.3)))
asset('Star', [so])

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'village.blend'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True)
print('VILLAGE OK', OUT, sum(len(o.data.polygons) for o in scn.objects if o.type == 'MESH'), 'faces')
