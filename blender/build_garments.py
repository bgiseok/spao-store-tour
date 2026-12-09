# ─────────────────────────────────────────────────────────────
# 실사 매장 진열용 옷 모형 — 행거에 걸린 옷 8종 + 개어 놓은 옷 2종 (인스턴싱용, 가벼운 메시)
#   실행: Blender -b --factory-startup -P blender/build_garments.py [-- --render]
#   결과: assets/models/garments.glb  (객체 이름 G_<종류>_cloth / G_<종류>_hanger)
#   행거 옷: 원점 = 행거 봉 중심, 옷 면은 YZ 평면(두께 X) → three.js 에서 두께 x, 폭 z
#   개어 놓은 옷: 원점 = 바닥 가운데, 폭 X · 깊이 Y · 높이 Z
#   cloth 재질은 흰색 — three.js 에서 상품 색을 인스턴스 색으로 입힘
# ─────────────────────────────────────────────────────────────
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector, noise

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'models', 'garments.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene

def mat(name, rgb, rough):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough
    return m
CLOTH = mat('cloth', (1, 1, 1), 0.9)
HANGER = mat('hanger', (0.02, 0.02, 0.022), 0.45)

def sel(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def apply_mods(o):
    sel(o)
    for md in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)
    return o
def smooth(o):
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons)); return o
def setmat(o, m): o.data.materials.clear(); o.data.materials.append(m); return o
def join(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    return bpy.context.object

def closed_catmull(pts, n=10):
    P = [Vector(p) for p in pts]; out = []; L = len(P)
    for i in range(L):
        p0, p1, p2, p3 = P[i - 1], P[i], P[(i + 1) % L], P[(i + 2) % L]
        for k in range(n):
            t = k / n
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    return [(v.x, v.y) for v in out]

def mirror_outline(half):
    """오른쪽 절반 (가운데 위 → 가운데 아래) → 닫힌 윤곽 (y, z)"""
    right = list(half); left = [(-y, z) for y, z in reversed(half[1:-1])]
    return right + left

def outline_dist(Y, Z, poly):
    P = np.array(poly); d = np.full(Y.shape, 1e9)
    for a, b in zip(P, np.roll(P, -1, axis=0)):
        ab = b - a; t = np.clip(((Y - a[0]) * ab[0] + (Z - a[1]) * ab[1]) / max(ab @ ab, 1e-12), 0, 1)
        d = np.minimum(d, np.hypot(Y - a[0] - ab[0] * t, Z - a[1] - ab[1] * t))
    return d

def inside(Y, Z, poly):
    P = np.array(poly); c = np.zeros(Y.shape, bool)
    for a, b in zip(P, np.roll(P, -1, axis=0)):
        cond = ((a[1] > Z) != (b[1] > Z)) & (Y < (b[0] - a[0]) * (Z - a[1]) / (b[1] - a[1] + 1e-12) + a[0])
        c ^= cond
    return c

def slab(poly, T, edge=0.03, res=0.0055, x_of=None):
    """윤곽 poly(y,z) 를 두께 T 의 둥근 베개 모양으로: 닫힌 2D 커브(돌출+모서리 둥글게) → 리메시 → 가장자리 쪽으로 얇아지게 부풀림.
    x_of(y, z, side) 로 표면 굴곡(주름·퀼팅) 추가"""
    poly = closed_catmull(poly, 8)
    cd = bpy.data.curves.new('sl', 'CURVE'); cd.dimensions = '2D'; cd.fill_mode = 'BOTH'
    cd.extrude = T * 0.2; cd.bevel_depth = T * 0.3; cd.bevel_resolution = 2
    sp = cd.splines.new('POLY'); sp.points.add(len(poly) - 1); sp.use_cyclic_u = True
    for pt, (y, z) in zip(sp.points, poly): pt.co = (y, z, 0, 1)
    o = bpy.data.objects.new('sl', cd); scn.collection.objects.link(o)
    sel(o); bpy.ops.object.convert(target='MESH'); o = bpy.context.object
    for v in o.data.vertices:
        x, y, z = v.co; v.co = Vector((z, x, y))          # 커브 평면(XY) → 옷 평면(YZ), 두께는 X
    md = o.modifiers.new('r', 'REMESH'); md.mode = 'VOXEL'; md.voxel_size = res; apply_mods(o)
    P = np.array(poly)
    co = np.array([v.co[:] for v in o.data.vertices])
    D = outline_dist(co[:, 1], co[:, 2], poly) * np.where(inside(co[:, 1], co[:, 2], poly), 1, -1)
    prof = np.sqrt(np.clip(D / edge, 0, 1) * (2 - np.clip(D / edge, 0, 1)))
    for k, v in enumerate(o.data.vertices):
        side = 1 if v.co.x >= 0 else -1
        x = side * max(abs(v.co.x), T / 2 * (0.25 + 0.75 * prof[k]))
        if x_of: x += x_of(v.co.y, v.co.z, side) * prof[k]
        v.co.x = x
    return setmat(o, CLOTH)

def nearest_on(P, y, z):
    best, bp = 1e9, (y, z)
    for a, b in zip(P, np.roll(P, -1, axis=0)):
        ab = b - a; t = max(0, min(1, ((y - a[0]) * ab[0] + (z - a[1]) * ab[1]) / max(ab @ ab, 1e-12)))
        q = a + ab * t; d = math.hypot(y - q[0], z - q[1])
        if d < best: best, bp = d, (q[0], q[1])
    return bp

def tube(pts, r, m=CLOTH, res=3, radii=None):
    cd = bpy.data.curves.new('t', 'CURVE'); cd.dimensions = '3D'; cd.bevel_depth = 1.0 if radii else r; cd.bevel_resolution = res; cd.use_fill_caps = True
    sp = cd.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for k, (p, c) in enumerate(zip(sp.points, pts)):
        p.co = (*c, 1)
        if radii: p.radius = radii[k]
    o = bpy.data.objects.new('t', cd); scn.collection.objects.link(o); setmat(o, m)
    sel(o); bpy.ops.object.convert(target='MESH'); return bpy.context.object

def blob(c, s, m=CLOTH):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=1, location=c)
    o = bpy.context.object; o.scale = s; return setmat(o, m)

def fuse(objs, voxel=0.0055, target=1600, drape=0.004, seed=0.0):
    """여러 조각을 하나로 녹여 붙이고(리메시) 주름을 준 뒤 삼각형 수를 줄임"""
    o = join(objs)
    md = o.modifiers.new('r', 'REMESH'); md.mode = 'VOXEL'; md.voxel_size = voxel; md.use_smooth_shade = True
    apply_mods(o)
    md = o.modifiers.new('s', 'SMOOTH'); md.factor = 0.6; md.iterations = 4; apply_mods(o)
    for v in o.data.vertices:  # 세로로 떨어지는 드레이프 주름 + 잔구김
        p = v.co
        f = noise.noise(Vector((p.x * 3 + seed, p.y * 14, p.z * 2.5))) * drape + noise.noise(Vector((p.x * 30, p.y * 30 + seed, p.z * 30))) * drape * 0.25
        v.co.x += f * (1 if p.x > 0 else -1)
    target = int(target * 0.45)  # 인스턴싱용 경량화
    n = len(o.data.polygons)
    if n > target:
        md = o.modifiers.new('d', 'DECIMATE'); md.ratio = target / n; apply_mods(o)
    sel(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.cube_project(cube_size=0.25); bpy.ops.object.mode_set(mode='OBJECT')
    return smooth(setmat(o, CLOTH))

def hanger(w=0.2, drop=0.045, clip=False):
    parts = [tube([(0, -0.012 * math.sin(a) * 0, 0.024 * math.sin(a) + 0.0) if False else (0, 0.024 * math.cos(a), 0.024 * math.sin(a)) for a in np.linspace(-0.3, math.pi * 1.25, 18)], 0.0028, HANGER, 2)]
    parts.append(tube([(0, -0.024 * math.cos(-0.3) * -1 if False else 0.024 * math.cos(-0.3), 0.024 * math.sin(-0.3)), (0, 0, -0.02), (0, 0, -drop)], 0.003, HANGER, 2))
    if clip:
        parts.append(tube([(0, -w, -drop - 0.01), (0, w, -drop - 0.01)], 0.006, HANGER, 2))
        for s in (-1, 1):
            bpy.ops.mesh.primitive_cube_add(size=1, location=(0, s * w * 0.8, -drop - 0.035)); c = bpy.context.object
            c.scale = (0.022, 0.03, 0.045); md = c.modifiers.new('b', 'BEVEL'); md.width = 0.004; md.segments = 2; setmat(c, HANGER); parts.append(c)
    else:
        for s in (-1, 1):
            parts.append(tube([(0, 0, -drop), (0, s * w * 0.5, -drop - 0.025), (0, s * w, -drop - 0.052)], 0.0065, HANGER, 2))
        parts.append(tube([(0, -w * 0.92, -drop - 0.05), (0, w * 0.92, -drop - 0.05)], 0.0035, HANGER, 2))
    for p in parts: apply_mods(p)
    return smooth(join(parts))

RESULTS = {}
def finish(name, cloth, hang=None):
    cloth.name = f'G_{name}_cloth'; cloth.data.name = cloth.name; RESULTS[cloth.name] = cloth
    if hang: hang.name = f'G_{name}_hanger'; hang.data.name = hang.name; RESULTS[hang.name] = hang
    print('GARMENT', name, len(cloth.data.polygons), len(hang.data.polygons) if hang else 0)

def sleeve_pair(top, bot, r0, r1, fwd=0.012, cuff=True):
    out = []
    for s in (-1, 1):
        pts = [(fwd * 0.4, s * top[0], top[1]), (fwd, s * (top[0] + 0.015), (top[1] + bot[1]) / 2), (fwd * 1.3, s * bot[0], bot[1])]
        out.append(tube(pts, 1, radii=[r0, (r0 + r1) / 2, r1], res=4))
        if cuff:
            out.append(tube([(fwd * 1.3, s * bot[0], bot[1] + 0.035), (fwd * 1.3, s * bot[0], bot[1] - 0.005)], r1 * 1.08, res=4))
    return out

def collar_ring(z, r=0.075, t=0.009, depth=0.0):
    bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=t, major_segments=32, minor_segments=8, location=(depth, 0, z))
    o = bpy.context.object; o.rotation_euler = (math.radians(70), 0, math.radians(90)); o.scale = (1, 1, 0.55)
    return setmat(o, CLOTH)

# ═══════════════ 행거 옷 ═══════════════
# 티셔츠: 반팔이 비스듬히 뻗음
TEE = mirror_outline([(0, -0.078), (0.08, -0.052), (0.2, -0.092), (0.30, -0.165), (0.272, -0.24), (0.215, -0.225), (0.222, -0.5), (0.228, -0.74), (0, -0.748)])
c = fuse([slab(TEE, 0.022, 0.02), collar_ring(-0.075, 0.072, 0.008)], target=1400, drape=0.004)
finish('Tee', c, hanger(0.19))

# 맨투맨: 긴 소매가 몸판 옆으로 늘어짐, 시보리 밑단
SW = mirror_outline([(0, -0.08), (0.085, -0.052), (0.225, -0.1), (0.236, -0.3), (0.236, -0.62), (0.222, -0.66), (0.218, -0.7), (0, -0.705)])
c = fuse([slab(SW, 0.032, 0.025), collar_ring(-0.078, 0.075, 0.011)] + sleeve_pair((0.225, -0.13), (0.238, -0.69), 0.036, 0.029),
         target=1800, drape=0.0045, seed=1.3)
finish('Sweat', c, hanger(0.2))

# 후드티: 맨투맨 + 등 뒤 후드 + 캥거루 주머니
HD = SW
def kangaroo(y, z, side):
    if side < 0: return 0
    return 0.006 * math.exp(-((abs(y) - 0.0) / 0.13) ** 8 - ((z + 0.52) / 0.08) ** 8)
c = fuse([slab(HD, 0.034, 0.025, x_of=kangaroo), blob((-0.012, 0, -0.05), (0.03, 0.13, 0.085))] + sleeve_pair((0.225, -0.13), (0.238, -0.69), 0.038, 0.03)
         + [tube([(0.02, -0.03, -0.06), (0.025, -0.032, -0.2)], 0.003), tube([(0.02, 0.03, -0.06), (0.025, 0.032, -0.2)], 0.003)],
         target=2000, drape=0.0045, seed=2.1)
finish('Hoodie', c, hanger(0.2))

# 니트/가디건: 조금 더 두툼, 굵은 시보리
KN = mirror_outline([(0, -0.085), (0.085, -0.055), (0.225, -0.1), (0.238, -0.3), (0.238, -0.6), (0.226, -0.68), (0, -0.685)])
def knit_rib(y, z, side):
    return 0.0018 * math.sin(y * 420) * (1 if z < -0.62 else 0)
c = fuse([slab(KN, 0.04, 0.028, x_of=knit_rib), collar_ring(-0.082, 0.078, 0.013)] + sleeve_pair((0.225, -0.13), (0.24, -0.67), 0.04, 0.032),
         target=1800, drape=0.004, seed=3.7)
finish('Knit', c, hanger(0.2))

# 셔츠: 얇고 각진 칼라 + 앞섶
SH = mirror_outline([(0, -0.095), (0.07, -0.05), (0.22, -0.1), (0.228, -0.3), (0.226, -0.66), (0.2, -0.76), (0.06, -0.73), (0, -0.735)])
def placket(y, z, side):
    if side < 0: return 0
    return 0.0018 * math.exp(-((y - 0.008) / 0.012) ** 4) * (1 if z < -0.1 else 0)
collar = []
for s in (-1, 1):
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in [(0.012, s * 0.012, -0.1), (0.016, s * 0.075, -0.06), (0.012, s * 0.085, -0.045), (0.018, s * 0.035, -0.135)]]
    bm.faces.new(vs if s > 0 else vs[::-1]); me = bpy.data.meshes.new('c'); bm.to_mesh(me); bm.free()
    co = bpy.data.objects.new('c', me); scn.collection.objects.link(co); md = co.modifiers.new('so', 'SOLIDIFY'); md.thickness = 0.008; apply_mods(co); setmat(co, CLOTH)
    collar.append(co)
buttons = [blob((0.0135, 0.008, z), (0.002, 0.005, 0.005)) for z in np.arange(-0.16, -0.7, -0.09)]
c = fuse([slab(SH, 0.02, 0.016, x_of=placket)] + collar + buttons + sleeve_pair((0.22, -0.13), (0.232, -0.72), 0.03, 0.025),
         voxel=0.005, target=1800, drape=0.004, seed=4.4)
finish('Shirt', c, hanger(0.2))

# 패딩: 두꺼운 가로 퀼팅 + 지퍼 + 스탠드 칼라
PF = mirror_outline([(0, -0.05), (0.095, -0.035), (0.245, -0.1), (0.262, -0.35), (0.258, -0.66), (0, -0.68)])
def quilt(y, z, side):
    g = (((-z) - 0.05) / 0.075) % 1.0
    v = -0.012 * math.exp(-((g - 0.0) / 0.07) ** 2) - 0.012 * math.exp(-((g - 1.0) / 0.07) ** 2)
    if side > 0: v -= 0.004 * math.exp(-(y / 0.006) ** 2)
    return v * side
sl = []
for s in (-1, 1):
    pts = [(0.02, s * 0.245, -0.12), (0.03, s * 0.27, -0.4), (0.04, s * 0.262, -0.67)]
    sl.append(tube(pts, 1, radii=[0.058, 0.055, 0.05], res=5))
c = fuse([slab(PF, 0.08, 0.04, x_of=quilt), tube([(0, -0.085, -0.04), (0, 0.085, -0.04)], 0.03)] + sl, voxel=0.006, target=2200, drape=0.003, seed=5.2)
# 소매 퀼팅 홈 (리메시 뒤 정점 이동)
for v in c.data.vertices:
    if abs(v.co.y) > 0.21:
        g = (((-v.co.z) - 0.05) / 0.075) % 1.0
        k = math.exp(-(g / 0.08) ** 2) + math.exp(-((g - 1) / 0.08) ** 2)
        d = Vector((v.co.x - 0.03, v.co.y - math.copysign(0.262, v.co.y), 0));
        if d.length > 1e-6: v.co -= d.normalized() * 0.008 * k
finish('Puffer', c, hanger(0.21))

# 바지: 집게 행거에 허리를 물려 늘어뜨림
PT = mirror_outline([(0, -0.085), (0.19, -0.085), (0.205, -0.26), (0.175, -0.62), (0.152, -1.05), (0.022, -1.06), (0.012, -0.36), (0, -0.335)])
def crease(y, z, side):
    return 0.0025 * math.exp(-((abs(y) - 0.095) / 0.006) ** 2) * (1 if z < -0.3 else 0) * side - 0.002 * math.exp(-((z + 0.12) / 0.006) ** 2) * side
c = fuse([slab(PT, 0.028, 0.02, x_of=crease)], target=1500, drape=0.005, seed=6.6)
finish('Pants', c, hanger(0.2, drop=0.05, clip=True))

# 원피스/스커트: 좁은 어깨 → 넓은 밑단
DR = mirror_outline([(0, -0.11), (0.07, -0.045), (0.15, -0.1), (0.165, -0.26), (0.15, -0.42), (0.21, -0.75), (0.27, -1.0), (0, -1.01)])
c = fuse([slab(DR, 0.024, 0.02)], target=1500, drape=0.007, seed=7.9)
finish('Dress', c, hanger(0.17))

# ═══════════════ 개어 놓은 옷 ═══════════════
def folded(name, w, d, h, kind='top'):
    """매장식으로 갠 옷 한 장. 잘게 나눈 상자를 '둥근 판' 표면으로 투영한 뒤 천 디테일을 얹음.
       앞(-Y)은 접힌 천이 둥글게 말린 가장자리, 양옆은 덜 둥글고 가운데 높이에 접힘 홈,
       윗면은 살짝 볼록 + 뒤쪽에 목둘레 시보리(상의) 또는 허리밴드·벨트 고리(바지).
       높이는 쌓는 간격보다 10% 크게 해서 위아래 옷이 살짝 눌려 맞닿게 함 (틈 없음)."""
    H = h * 1.1
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object
    md = o.modifiers.new('s', 'SUBSURF'); md.subdivision_type = 'SIMPLE'; md.levels = 5; apply_mods(o)
    def wob(a, b, c): return noise.noise(Vector((a, b, c)))
    for v in o.data.vertices:
        u = Vector((v.co.x * 2, v.co.y * 2, v.co.z * 2))          # -1..1 정육면체
        # 가장자리 둥글기 반경: 앞은 H/2 (완전한 말림), 뒤는 조금 작게, 양옆은 납작
        ry = H * (0.5 if u.y < 0 else 0.42); rx = H * 0.34; rz = H * 0.5
        hx, hy, hz = w / 2 - rx, d / 2 - ry, H / 2 - rz
        p = Vector((u.x * w / 2, u.y * d / 2, u.z * H / 2))
        c = Vector((max(-hx, min(hx, p.x)), max(-hy, min(hy, p.y)), max(-hz, min(hz, p.z))))
        e = p - c; e = Vector((e.x / rx, e.y / ry, e.z / rz))
        if e.length < 1e-6: e = Vector((0, 0, 1 if u.z > 0 else -1))
        e.normalize()
        q = c + Vector((e.x * rx, e.y * ry, e.z * rz))
        x, y, z = q.x, q.y, q.z + H / 2
        tz = max(0.0, (z - H * 0.75) / (H * 0.25))               # 윗면 가중치
        # 윗면 볼록 + 천 굴곡
        z += 0.0035 * (1 - min(1, (2 * x / w) ** 4)) * (1 - min(1, (2 * y / d) ** 4)) * tz
        z += 0.0018 * wob(x * 12, y * 12, 0.4) * tz
        # 바닥은 평평하게 (아래 옷 위에 얹힘)
        if z < H * 0.12: z = H * 0.12 * (z / (H * 0.12)) ** 0.5 if z > 0 else 0.0
        # 가장자리 울퉁불퉁 (천이라 반듯하지 않음)
        edge = 1 - tz
        x += 0.0022 * wob(y * 9, z * 9, 1.7) * edge * (abs(x) > w * 0.38)
        y += 0.0022 * wob(x * 9, z * 9, 3.1) * edge * (abs(y) > d * 0.38)
        # 양옆·뒤 접힘 홈 (가운데 높이에 천이 겹친 선)
        g = math.exp(-((z - H * 0.5) / (H * 0.07)) ** 2) * 0.0022
        if abs(x) > w / 2 - rx * 0.9: x -= g * (1 if x > 0 else -1)
        if y > d / 2 - ry * 0.9: y -= g
        if kind == 'top':
            ex, ey = x / 0.075, (y - d * 0.5) / 0.062
            r = math.hypot(ex, ey)
            if y < d * 0.5:
                z += 0.0045 * math.exp(-((r - 1) / 0.14) ** 2) * tz      # 목둘레 시보리 띠
                z -= 0.006 * max(0.0, 1 - r) ** 0.6 * tz                  # 목 안쪽(뒤판)
            for sx in (-1, 1):                                            # 소매 접어 넣은 선
                z -= 0.0022 * math.exp(-((x - sx * (w / 2 - 0.05)) / 0.006) ** 2) * tz
        else:
            yb = d * 0.5 - 0.028
            z += 0.0035 * math.exp(-((y - yb) / 0.016) ** 4) * tz        # 허리밴드
            for bx in (-0.11, -0.055, 0.055, 0.11):                       # 벨트 고리
                z += 0.0028 * math.exp(-((x - bx) / 0.005) ** 2) * math.exp(-((y - yb) / 0.018) ** 2) * tz
            z -= 0.0025 * math.exp(-((y + 0.01) / 0.005) ** 2) * tz       # 반으로 접은 선
            z -= 0.0016 * math.exp(-((x - 0.03) / 0.003) ** 2) * (y > -0.005) * (y < yb - 0.02) * tz  # 앞여밈 스티치
        v.co = (x, y, z)
    n = len(o.data.polygons)
    md = o.modifiers.new('d', 'DECIMATE'); md.ratio = min(1, 650 / n); apply_mods(o)
    sel(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.cube_project(cube_size=0.25); bpy.ops.object.mode_set(mode='OBJECT')
    finish(name, smooth(setmat(o, CLOTH)))
folded('FoldTop', 0.32, 0.29, 0.042, 'top')
folded('FoldPants', 0.3, 0.23, 0.048, 'pants')

# ═══════════════ 내보내기 ═══════════════
for o in list(scn.objects):
    if o.name not in RESULTS: bpy.data.objects.remove(o, do_unlink=True)
for i, o in enumerate(RESULTS.values()):
    o.location = (0, 0, 0)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'garments.blend'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, use_selection=True,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7)
print('GARMENTS OK', OUT, sum(len(o.data.polygons) for o in RESULTS.values()))

if '--render' in sys.argv:
    # 확인용: 나란히 펼쳐 렌더
    for i, o in enumerate(RESULTS.values()):
        if 'Fold' in o.name: o.location = (0.3 + 0.0, -1.0 + i * 0.0, 0.5 + 0.12 * (i - 16))
    names = [n for n in RESULTS if 'Fold' not in n and 'cloth' in n]
    for i, n in enumerate(names):
        k = n.replace('_cloth', '')
        for suffix in ('_cloth', '_hanger'):
            o = RESULTS.get(k + suffix)
            if o: o.location = (0, (i - len(names) / 2) * 0.62, 1.6)
    folds = [n for n in RESULTS if 'Fold' in n]
    for i, n in enumerate(folds): RESULTS[n].location = (0, -0.4 + i * 0.5, 0.1); RESULTS[n].rotation_euler = (0, 0, 0)
    pal = [(0.08, 0.1, 0.16), (0.75, 0.7, 0.62), (0.4, 0.45, 0.35), (0.85, 0.85, 0.83), (0.6, 0.15, 0.15), (0.2, 0.22, 0.25), (0.9, 0.75, 0.3), (0.55, 0.4, 0.3), (0.3, 0.4, 0.6), (0.9, 0.6, 0.65)]
    for i, (n, o) in enumerate(RESULTS.items()):
        if 'cloth' in n:
            m = CLOTH.copy(); m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*pal[i % len(pal)], 1); o.data.materials[0] = m
    w = bpy.data.worlds.new('w'); scn.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = 0.6
    l = bpy.data.lights.new('a', 'AREA'); l.size = 3; l.energy = 400; lo = bpy.data.objects.new('a', l); scn.collection.objects.link(lo)
    lo.location = (3, -1, 3); lo.rotation_euler = (math.radians(50), 0, math.radians(70))
    scn.render.engine = 'CYCLES'
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices()
        for dv in pr.devices: dv.use = True
        scn.cycles.device = 'GPU'
    except Exception: pass
    scn.cycles.samples = 48; scn.render.film_transparent = True
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scn.collection.objects.link(cam); scn.camera = cam
    cam.location = (5.5, 0, 1.3); cam.rotation_euler = (math.radians(88), 0, math.radians(90)); cam.data.lens = 40
    scn.render.resolution_x, scn.render.resolution_y = 1600, 800
    scn.render.filepath = os.path.join(ROOT, 'blender', 'renders', 'garments.png'); bpy.ops.render.render(write_still=True)
