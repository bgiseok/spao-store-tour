# ─────────────────────────────────────────────────────────────
# 실사 매장 집기 — 행거 랙 / 진열 테이블 / 벽면 집기 1칸
#   실행: Blender -b --factory-startup -P blender/build_fixtures.py [-- --render]
#   결과: assets/models/fixtures.glb  (객체 이름 FX_<Rack|Table|Bay>_<재질>)
#   재질 이름: steel(무광 블랙 스틸) · oak(오크 상판, UV = 1.2 m 타일) · panel(웜화이트 패널) · led(선반 아래 LED)
#   좌표: Blender (x, y, z) = three (x, -z, y). 원점 = 바닥 가운데.
#   main.js 의 옷 슬롯 높이와 맞춤: 랙 봉 1.55 m · 테이블 윗면 0.805 m · 벽 선반 1.95/2.4 m · 벽 행거 봉 1.6 m
# ─────────────────────────────────────────────────────────────
import bpy, bmesh, math, os, sys
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'models', 'fixtures.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene

def mat(name, rgb, rough, metal=0.0, emit=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit: b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = 4
    return m
MAT = {
    'steel': mat('steel', (0.02, 0.02, 0.022), 0.45, 0.6),
    'oak': mat('oak', (0.55, 0.42, 0.3), 0.6),
    'panel': mat('panel', (0.9, 0.89, 0.87), 0.8),
    'led': mat('led', (1, 1, 1), 0.3, emit=(1, 0.95, 0.88)),
}

def sel(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def finish(o, m, bevel=0.0, seg=2):
    if bevel:
        md = o.modifiers.new('bv', 'BEVEL'); md.width = bevel; md.segments = seg; md.limit_method = 'ANGLE'
    sel(o)
    for md in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)
    o.data.materials.clear(); o.data.materials.append(MAT[m]); o['m'] = m
    return o

# three 좌표로 받아서 Blender 로 변환: (x, y, z) three → (x, -z, y)
def T(x, y, z): return (x, -z, y)
def cube(w, h, d, x=0, y=0, z=0, m='steel', bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=T(x, y, z))
    o = bpy.context.object; o.scale = (w, d, h); sel(o); bpy.ops.object.transform_apply(scale=True)
    return finish(o, m, bevel)
def cyl(r, length, x=0, y=0, z=0, axis='y', m='steel', verts=16):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=length, vertices=verts, location=T(x, y, z))
    o = bpy.context.object
    if axis == 'x': o.rotation_euler = (0, math.pi / 2, 0)
    if axis == 'z': o.rotation_euler = (math.pi / 2, 0, 0)
    sel(o); bpy.ops.object.transform_apply(rotation=True)
    return finish(o, m)
def tube_path(pts3, r, m='steel', corner=0.06):
    """three 좌표 꺾은선 → 모서리를 둥글린 파이프"""
    cu = bpy.data.curves.new('p', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 3
    sp = cu.splines.new('POLY')
    P = [Vector(T(*p)) for p in pts3]; out = [P[0]]
    for i in range(1, len(P) - 1):
        a, b, c = P[i - 1], P[i], P[i + 1]
        u, v = (a - b).normalized(), (c - b).normalized()
        for k in range(7):  # 2차 베지어로 모서리 둥글림
            t = k / 6; p0, p2 = b + u * corner, b + v * corner
            out.append((1 - t) ** 2 * p0 + 2 * (1 - t) * t * b + t * t * p2)
    out.append(P[-1])
    sp.points.add(len(out) - 1)
    for p, q in zip(sp.points, out): p.co = (*q, 1)
    o = bpy.data.objects.new('tube', cu); scn.collection.objects.link(o); sel(o)
    bpy.ops.object.convert(target='MESH')
    o = bpy.context.object
    return finish(o, m)

def box_uv(o, tile=1.2):
    """월드 기준 박스 투영 UV (1 UV = tile m)"""
    me = o.data; bm = bmesh.new(); bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal; ax = max(range(3), key=lambda i: abs(n[i]))
        for l in f.loops:
            c = l.vert.co
            a, b = [(c.y, c.z), (c.x, c.z), (c.x, c.y)][ax]
            l[uv].uv = (a / tile, b / tile)
    bm.to_mesh(me); bm.free()

def group(prefix, objs):
    """재질별로 합쳐서 FX_<prefix>_<재질> 로 이름 붙임"""
    by = {}
    for o in objs: by.setdefault(o['m'], []).append(o)
    out = []
    for m, lst in by.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in lst: o.select_set(True)
        bpy.context.view_layer.objects.active = lst[0]
        if len(lst) > 1: bpy.ops.object.join()
        j = bpy.context.object; j.name = j.data.name = f'FX_{prefix}_{m}'
        j.data.polygons.foreach_set('use_smooth', [m == 'steel'] * len(j.data.polygons))
        if m in ('oak', 'panel'): box_uv(j, 1.2 if m == 'oak' else 3.0)
        out.append(j)
    return out

RESULTS = []

# ── 1) 행거 랙: 둥근 파이프 ㄷ자 프레임 + T자 받침 + 수평 조절 발 ──
def rack():
    o = []
    hw, top, r = 0.88, 1.55, 0.0125
    o.append(tube_path([(-hw, 0.04, 0), (-hw, top, 0), (hw, top, 0), (hw, 0.04, 0)], r, corner=0.07))
    for x in (-hw, hw):
        o.append(cube(0.035, 0.028, 0.6, x, 0.032, 0, bevel=0.008))          # T자 받침
        o.append(cube(0.05, 0.012, 0.05, x, 0.052, 0, bevel=0.004))          # 이음 플레이트
        for z in (-0.27, 0.27): o.append(cyl(0.016, 0.018, x, 0.009, z))     # 수평 조절 발
    # 봉 위 끝 마감 캡 대신 프레임 가운데 보강 바 (아래쪽)
    o.append(cyl(0.009, 2 * hw, 0, 0.25, 0, axis='x'))
    return group('Rack', o)

# ── 2) 진열 테이블: 오크 상판 + 블랙 스틸 프레임 + 하단 오크 선반 ──
def table():
    o = []
    W, D, top = 1.8, 1.0, 0.805
    o.append(cube(W, 0.04, D, 0, top - 0.02, 0, m='oak', bevel=0.004))
    lx, lz, s = W / 2 - 0.07, D / 2 - 0.07, 0.035
    for x in (-lx, lx):
        for z in (-lz, lz): o.append(cube(s, top - 0.04, s, x, (top - 0.04) / 2, z, bevel=0.003))
    for z in (-lz, lz): o.append(cube(2 * lx, 0.05, 0.02, 0, top - 0.065, z, bevel=0.002))   # 에이프런
    for x in (-lx, lx): o.append(cube(0.02, 0.05, 2 * lz, x, top - 0.065, 0, bevel=0.002))
    o.append(cube(2 * lx - s, 0.03, 2 * lz - s, 0, 0.16, 0, m='oak', bevel=0.003))            # 하단 선반
    for z in (-lz, lz): o.append(cube(2 * lx, 0.025, 0.02, 0, 0.13, z, bevel=0.002))
    return group('Table', o)

# ── 3) 벽면 집기 1칸 (2 m, +z 를 바라봄) ──
def bay():
    o = []
    o.append(cube(2.0, 2.7, 0.04, 0, 1.35, -0.23, m='panel'))                 # 뒤판
    o.append(cube(2.0, 0.1, 0.46, 0, 0.07, -0.02, m='panel', bevel=0.004))   # 걸레받이 박스
    o.append(cube(1.98, 0.02, 0.44, 0, 0.01, -0.03))                          # 블랙 킥 (그림자 홈)
    for x in (-0.98, 0.98):                                                    # 슬롯 기둥
        o.append(cube(0.026, 2.62, 0.02, x, 1.41, -0.2, bevel=0.002))
    for y in (1.95, 2.4):
        o.append(cube(1.96, 0.03, 0.42, 0, y, -0.02, m='oak', bevel=0.003))   # 선반
        for x in (-0.9, 0.9):                                                  # 삼각 브래킷
            bm = bmesh.new()
            pts = [(-0.21, y - 0.016), (-0.21, y - 0.016 - 0.16), (0.15, y - 0.016)]
            vs = [bm.verts.new(T(x, py, pz)) for pz, py in pts]
            f = bm.faces.new(vs); me = bpy.data.meshes.new('br'); bm.to_mesh(me); bm.free()
            ob = bpy.data.objects.new('br', me); scn.collection.objects.link(ob)
            sd = ob.modifiers.new('s', 'SOLIDIFY'); sd.thickness = 0.006; sd.offset = 0
            o.append(finish(ob, 'steel'))
        o.append(cube(1.8, 0.008, 0.012, 0, y - 0.02, 0.17, m='led'))           # 선반 앞 아래 LED
    # 벽 행거 봉 + 받침 팔
    o.append(cyl(0.015, 1.9, 0, 1.6, -0.05, axis='x'))
    for x in (-0.96, 0.96):
        o.append(cube(0.012, 0.03, 0.17, x, 1.6, -0.125, bevel=0.003))
        o.append(cyl(0.02, 0.01, x, 1.6, -0.05, axis='x'))
    return group('Bay', o)

RESULTS += rack() + table() + bay()

bpy.ops.object.select_all(action='DESELECT')
for o in RESULTS: o.select_set(True)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, use_selection=True,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7)
print('FIXTURES OK', OUT, {o.name: len(o.data.polygons) for o in RESULTS})

if '--render' in sys.argv:
    off = {'Rack': (-2.2, 0), 'Table': (0, 0), 'Bay': (2.3, 0.3)}
    for o in RESULTS:
        k = o.name.split('_')[1]; o.location.x += off[k][0]; o.location.y += off[k][1]
    bpy.ops.mesh.primitive_plane_add(size=20); fl = bpy.context.object
    fm = mat('floor', (0.7, 0.7, 0.68), 0.5); fl.data.materials.append(fm)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scn.collection.objects.link(cam); scn.camera = cam
    cam.location = (0.3, -6.2, 2.2); cam.rotation_euler = (math.radians(78), 0, 0); cam.data.lens = 32
    for loc, e in [((-2, -3, 5), 600), ((3, -2, 4), 400), ((0, 3, 4), 200)]:
        L = bpy.data.objects.new('l', bpy.data.lights.new('l', 'AREA')); L.data.energy = e; L.data.size = 2
        L.location = loc; L.rotation_euler = (Vector((0.3, 0, 1)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        scn.collection.objects.link(L)
    scn.world = bpy.data.worlds.new('w'); scn.world.use_nodes = True
    scn.world.node_tree.nodes['Background'].inputs[0].default_value = (0.8, 0.8, 0.8, 1); scn.world.node_tree.nodes['Background'].inputs[1].default_value = 0.4
    scn.render.engine = 'CYCLES'; scn.cycles.samples = 64; scn.cycles.device = 'GPU'
    scn.render.resolution_x, scn.render.resolution_y = 1400, 800
    scn.render.filepath = os.path.join(ROOT, 'blender', 'renders', 'fixtures.png')
    bpy.ops.render.render(write_still=True)
