# ─────────────────────────────────────────────────────────────
# 매장 대표 상품 3D 모형 — 푸퍼 3종 (마네킹 토르소에 입힌 디스플레이)
#   실행: Blender -b --factory-startup -P blender/build_outfits.py
#   결과: assets/toon/outfits.glb
#   PufferThin   : [씬라이트] 후드 푸퍼 — 얇은 가로 퀼팅, 후드, 슬림
#   PufferPastel : 파스텔 푸퍼 — 두툼한 넓은 퀼팅, 높은 스탠드 칼라, 광택 (크롭)
#   PufferBasic  : 베이직 푸퍼 — 중간 퀼팅, 스탠드 칼라, 무광, 엉덩이 덮는 기장
# 재질 이름: shell(겉감, three.js 에서 색 입힘) · zip · cuff · form · pole · base
# Blender: Z 위, 정면 -Y  →  glTF(+Y 위, +Z 정면)
# ─────────────────────────────────────────────────────────────
import bpy, bmesh, math, os
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'toon', 'outfits.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
MATS = {}
def mat(name, hexcol, rough=0.8):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*lin(hexcol), 1); b.inputs['Roughness'].default_value = rough
    MATS[name] = m; return m
SHELL = mat('shell', '#ffffff'); ZIP = mat('zip', '#d8d8d8', 0.4); CUFF = mat('cuff', '#ececec', 0.95)
FORM = mat('form', '#f3e6d4', 0.9); POLE = mat('pole', '#8a5a39', 0.6); BASE = mat('base', '#c98d58', 0.8)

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
def sub(o, lv=1):
    md = o.modifiers.new('s', 'SUBSURF'); md.levels = lv; md.render_levels = lv; return o

def mesh_obj(name, verts, faces, m):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new(name, me); scn.collection.objects.link(o)
    return smooth(setmat(o, m))

def loft(name, rings, m, cap0=True, cap1=True):
    """같은 개수의 꼭짓점 고리들을 이어 붙인 관 (+ 양끝 막음)"""
    M = len(rings[0]); V = [tuple(v) for r in rings for v in r]; F = []
    for i in range(len(rings) - 1):
        for j in range(M):
            a, b = i * M + j, i * M + (j + 1) % M
            F.append((a, b, b + M, a + M))
    if cap0:
        c = len(V); V.append(tuple(sum((Vector(v) for v in rings[0]), Vector()) / M))
        for j in range(M): F.append((c, (j + 1) % M, j))
    if cap1:
        c = len(V); V.append(tuple(sum((Vector(v) for v in rings[-1]), Vector()) / M)); o = (len(rings) - 1) * M
        for j in range(M): F.append((c, o + j, o + (j + 1) % M))
    return mesh_obj(name, V, F, m)

def quilt(t, ch, puff, sharp=0.55):
    """퀼팅 부풀림: 채널 안에서 가운데 볼록, 박음선에서 쏙 들어감"""
    f = (t / ch) % 1.0
    return 1.0 + puff * (math.sin(math.pi * f) ** sharp) - puff * 0.5

def ease(a, b, f):
    f = max(0, min(1, f)); f = f * f * (3 - 2 * f); return a + (b - a) * f

def jacket(cfg):
    """cfg: h0(밑단) h1(어깨선) ch(퀼팅 간격) puff chunk hood collar glossy"""
    parts = []
    h0, h1, ch, puff, k = cfg['h0'], cfg['h1'], cfg['ch'], cfg['puff'], cfg['chunk']
    M = 40
    # ── 몸판: 높이별 타원 단면 (엉덩이→허리→가슴→어깨) + 가로 퀼팅 ──
    def half(z):
        u = (z - h0) / (h1 - h0)
        rx = ease(0.27, 0.255, u / 0.35) if u < 0.35 else ease(0.255, 0.29, (u - 0.35) / 0.55)
        ry = ease(0.19, 0.175, u / 0.35) if u < 0.35 else ease(0.175, 0.2, (u - 0.35) / 0.55)
        return rx * k, ry * k
    rings = []
    steps = int((h1 - h0) / ch * 8)
    for i in range(steps + 1):
        z = h0 + (h1 - h0) * i / steps
        rx, ry = half(z); q = quilt(z - h0, ch, puff)
        rings.append([Vector((math.cos(a) * rx * q, math.sin(a) * ry * q, z)) for a in (2 * math.pi * j / M for j in range(M))])
    # 어깨 경사 → 목둘레
    rx1, ry1 = half(h1); neck = 0.11 * k
    for i in range(1, 9):
        f = i / 8; z = h1 + 0.13 * k * math.sin(f * math.pi / 2)
        rx = ease(rx1, neck, f); ry = ease(ry1, neck * 0.95, f)
        q = 1.0 + puff * 0.3 * math.sin(f * math.pi)
        rings.append([Vector((math.cos(a) * rx * q, math.sin(a) * ry * q + 0.015 * f, z)) for a in (2 * math.pi * j / M for j in range(M))])
    body = loft('body', rings, SHELL)
    parts.append(body)
    # 밑단 립 (도톰한 띠)
    bpy.ops.mesh.primitive_torus_add(major_radius=1, minor_radius=0.05, major_segments=40, minor_segments=10, location=(0, 0, h0 + 0.01))
    hb = bpy.context.object; rx0, ry0 = half(h0); hb.scale = (rx0 * 1.0, ry0 * 1.0, 0.6 * k)
    parts.append(smooth(setmat(hb, SHELL if cfg.get('hemShell') else CUFF)))

    # ── 소매: 어깨에서 손목까지 살짝 바깥으로 벌어진 관 + 퀼팅 + 시보리 ──
    for s in (-1, 1):
        a = Vector((s * (rx1 - 0.05 * k), 0.01, h1 - 0.01))
        b = Vector((s * (rx1 + 0.12 * k), -0.03, h0 + 0.06))
        ax = (b - a); L = ax.length; d = ax.normalized()
        side = Vector((0, 1, 0)).cross(d).normalized(); up = d.cross(side).normalized()
        sr = []
        n = int(L / ch * 8)
        for i in range(n + 1):
            t = i / n; c = a + ax * t
            r = (0.105 - 0.025 * t) * k * quilt(t * L, ch * 0.9, puff * 0.9)
            sr.append([c + (side * math.cos(q) + up * math.sin(q)) * r for q in (2 * math.pi * j / 24 for j in range(24))])
        parts.append(loft('sleeve', sr, SHELL, cap0=True))
        # 어깨 이음: 둥근 어깨 볼륨
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=0.118 * k, location=a + Vector((-s * 0.01, 0, 0.0)))
        sh = bpy.context.object; sh.scale = (1.0, 0.95, 0.9); parts.append(smooth(setmat(sh, SHELL)))
        # 시보리
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.075 * k, depth=0.07, location=b + d * 0.03)
        cu = bpy.context.object; cu.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
        md = cu.modifiers.new('b', 'BEVEL'); md.width = 0.015; md.segments = 2
        parts.append(smooth(setmat(cu, CUFF)))

    # ── 칼라 / 후드 ──
    ztop = h1 + 0.13 * k
    if cfg.get('collar'):
        H = cfg['collar']
        rings = []
        for i in range(9):
            f = i / 8; z = ztop - 0.03 + H * f
            r = neck * (1.06 + 0.12 * f) * (1 + puff * 0.35 * math.sin(f * math.pi))
            rings.append([Vector((math.cos(a) * r, math.sin(a) * r * 0.95 + 0.015, z)) for a in (2 * math.pi * j / 32 for j in range(32))])
        # 안쪽 면 (두께감)
        inner = [[Vector((v.x * 0.82, (v.y - 0.015) * 0.82 + 0.015, v.z)) for v in r] for r in reversed(rings)]
        parts.append(loft('collar', rings + inner, SHELL, cap0=False, cap1=False))
    if cfg.get('hood'):
        # 벗어서 등 뒤로 넘긴 후드: 둥근 주머니 모양, 앞쪽은 열려 있음
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.2 * k, location=(0, 0.17 * k, ztop - 0.1))
        hd = bpy.context.object; hd.scale = (1.0, 0.72, 0.8); hd.rotation_euler = (math.radians(-10), 0, 0)
        apply_all(hd)
        bm = bmesh.new(); bm.from_mesh(hd.data)
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0.06 * k, 0), plane_no=(0, -1, 0), clear_outer=True)
        bm.to_mesh(hd.data); bm.free()
        md = hd.modifiers.new('so', 'SOLIDIFY'); md.thickness = 0.035; md.offset = 1
        parts.append(smooth(setmat(hd, SHELL)))
        # 후드 둘레 테두리
        bpy.ops.mesh.primitive_torus_add(major_radius=neck * 1.15, minor_radius=0.03 * k, major_segments=32, minor_segments=8, location=(0, 0.02, ztop - 0.01))
        hr = bpy.context.object; hr.scale = (1.05, 0.95, 1)
        parts.append(smooth(setmat(hr, SHELL)))

    # ── 지퍼: 몸판 정면을 따라 내려오는 띠 + 손잡이 ──
    top = ztop + (cfg.get('collar') or 0.0) - 0.02
    pts = []
    n = 60
    for i in range(n + 1):
        z = h0 + 0.02 + (top - h0 - 0.02) * i / n
        if z <= h1:
            rx, ry = half(z); y = -ry * quilt(z - h0, ch, puff) - 0.004
        elif z <= ztop:
            f = math.asin(min(1, (z - h1) / (0.13 * k))) / (math.pi / 2)
            y = -ease(ry1, neck * 0.95, f) * (1.0 + puff * 0.3 * math.sin(f * math.pi)) + 0.015 * f - 0.004
        else:
            f = (z - ztop + 0.03) / max(0.01, cfg.get('collar') or 0.01)
            y = -neck * (1.06 + 0.12 * f) * (1 + puff * 0.35 * math.sin(f * math.pi)) * 0.95 + 0.015 - 0.004
        pts.append((0, y, z))
    cd = bpy.data.curves.new('zip', 'CURVE'); cd.dimensions = '3D'; cd.bevel_depth = 0.008; cd.bevel_resolution = 1
    sp = cd.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for p, c in zip(sp.points, pts): p.co = (*c, 1)
    zo = bpy.data.objects.new('zip', cd); scn.collection.objects.link(zo); setmat(zo, ZIP)
    sel(zo); bpy.ops.object.convert(target='MESH'); zo = bpy.context.object; zo.scale = (1.6, 1, 1); parts.append(smooth(zo))
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, pts[-3][1] - 0.012, pts[-3][2] - 0.04))
    pull = bpy.context.object; pull.scale = (0.022, 0.008, 0.06)
    md = pull.modifiers.new('b', 'BEVEL'); md.width = 0.006; md.segments = 2
    parts.append(smooth(setmat(pull, ZIP)))
    # 주머니 박음선 (사선 슬릿)
    if cfg.get('pockets'):
        for s in (-1, 1):
            z = h0 + (h1 - h0) * 0.28; rx, ry = half(z)
            bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.008, depth=0.14, location=(s * rx * 0.62, -ry * 0.98 - 0.02, z))
            pk = bpy.context.object; pk.rotation_euler = (0, math.radians(s * 18), 0)
            parts.append(smooth(setmat(pk, ZIP)))
    return parts

def stand(h0, top):
    """나무 받침 + 기둥 + 크림색 마네킹 목"""
    P = []
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.42, depth=0.14, location=(0, 0, 0.07))
    b = bpy.context.object; md = b.modifiers.new('b', 'BEVEL'); md.width = 0.04; md.segments = 3
    P.append(smooth(setmat(b, BASE)))
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.035, depth=h0, location=(0, 0, h0 / 2 + 0.1))
    P.append(smooth(setmat(bpy.context.object, POLE)))
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.075, depth=0.14, location=(0, 0.01, top + 0.05))
    n = bpy.context.object; md = n.modifiers.new('b', 'BEVEL'); md.width = 0.03; md.segments = 3
    P.append(smooth(setmat(n, FORM)))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=10, radius=0.05, location=(0, 0.01, top + 0.13))
    k = bpy.context.object; k.scale = (1, 1, 0.5); P.append(smooth(setmat(k, POLE)))
    return P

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

CFG = {
    'PufferThin':   dict(h0=0.8, h1=1.42, ch=0.075, puff=0.07, chunk=1.0, hood=True, pockets=True),
    'PufferPastel': dict(h0=0.92, h1=1.42, ch=0.15, puff=0.2, chunk=1.18, collar=0.17, hemShell=True),
    'PufferBasic':  dict(h0=0.72, h1=1.42, ch=0.115, puff=0.13, chunk=1.08, collar=0.12, pockets=True),
}
for i, (name, cfg) in enumerate(CFG.items()):
    parts = jacket(cfg)
    top = cfg['h1'] + 0.13 * cfg['chunk'] + (cfg.get('collar') or 0)
    parts += stand(cfg['h0'], top)
    r = asset(name, parts)
    r.location.x = (i - 1) * 1.2  # 미리보기용 배치 (three.js 에서 다시 배치)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'outfits.blend'))
for o in scn.objects:
    if o.type == 'EMPTY': o.location = (0, 0, 0)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True)
print('OUTFITS OK', OUT, {o.name: len(o.data.polygons) for o in scn.objects if o.type == 'MESH'})
